import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Award,
  Calendar,
  ChevronRight,
  Clock,
  CloudOff,
  Eye,
  Feather,
  Hash,
  Image as ImageIcon,
  Loader2,
  PenSquare,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Send,
  Star,
  Store,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useTheme } from '../components/ThemeProvider';
import { useToast } from '../components/Toast';
import { useFavorites, type FavoriteDocument } from '../hooks/useFavorites';
import { FilePreviewModal } from '../components/FilePreviewModal';
import { PostCard, type PostEditPayload } from '../components/PostCard';
import { PostPreviewModal } from '../components/PostPreviewModal';
import { cn } from '../lib/utils';
import { PRAYER_SCHEDULE } from '../data/sholatData';
import {
  isAnthologyPostId,
  loadAnthologyState,
  mergeAnthologyWithLocalState,
  saveAnthologyState,
  type AnthologyLocalState,
} from '../data/sastraBerandaData';
import { syncQueue } from '../services/syncQueue';
import { formatDisplayDate } from '../utils/dateUtils';
import { resolveFavoriteOpenRoute } from '../utils/favoriteNavigation';
import { uploadDocumentFile } from '../utils/uploadUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import { safeGetCountFromServer } from '../utils/firestorePagination';
import { isAdminOrDeveloper, isPCOrAbove, isPKOrAbove, isPROrAbove } from '../utils/rbac';
import {
  buildExcerpt,
  CATEGORY_PLACEHOLDERS,
  computeAuthorScholarStats,
  computeTopAuthors,
  extractHashtags,
  filterAndSortScholarPosts,
  getSubGenresForCategory,
  getUpcomingAgendas,
  isPostPublishedNow,
  normalizeAuthorInstitution,
  POST_CATEGORIES,
  toggleUidInArray,
  type InternalPostItem,
  type PostCategory,
  type PostSortMode,
  type QuotedPostSnapshot,
} from '../utils/berandaFeedUtils';

interface AgendaPreviewItem {
  id: string;
  title: string;
  date?: string;
  time?: string;
  location?: string;
  status?: string;
}

const PRIMARY_FEED_TABS = ['Semua', 'Cerpen', 'Puisi', 'Pantun', 'Artikel', 'Esai'] as const;
const SECONDARY_FEED_CATEGORIES = ['Resensi', 'Tanggapan', 'Kegiatan', 'Informasi', 'Tersimpan'] as const;

type SidebarPanelTab = 'penulis' | 'berbintang' | 'aktivitas';

export const Beranda: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { resolvedTheme } = useTheme();
  const { showToast } = useToast();
  const { favorites, removeFavoriteById } = useFavorites();

  const isAdmin = isAdminOrDeveloper(role);
  const isDark = resolvedTheme === 'dark';

  const [previewFavorite, setPreviewFavorite] = useState<FavoriteDocument | null>(null);
  const [detailFavorite, setDetailFavorite] = useState<FavoriteDocument | null>(null);

  const [stats, setStats] = useState({
    members: 0,
    pks: 0,
    visitasis: 0,
    suratMasuk: 0,
    suratKeluar: 0,
  });
  const [agendas, setAgendas] = useState<AgendaPreviewItem[]>([]);
  const [recentActivities, setRecentActivities] = useState<any[]>([]);
  const [posts, setPosts] = useState<InternalPostItem[]>([]);
  const [anthologyLocalState, setAnthologyLocalState] = useState<AnthologyLocalState>(() =>
    loadAnthologyState(null)
  );

  const [nextPrayer, setNextPrayer] = useState({ name: 'Dzuhur', time: '11:52' });
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Collapsible composer state
  const composerRef = useRef<HTMLFormElement>(null);
  const postImageInputRef = useRef<HTMLInputElement>(null);
  const openedReadIdsRef = useRef<Set<string>>(new Set());

  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState('');
  const [postCategory, setPostCategory] = useState<PostCategory>('Cerpen');
  const [postSubGenre, setPostSubGenre] = useState<string>('');
  const [postTagsInput, setPostTagsInput] = useState('');
  const [threadParts, setThreadParts] = useState<string[]>([]);
  const [quotingPost, setQuotingPost] = useState<QuotedPostSnapshot | null>(null);
  const [postMediaFile, setPostMediaFile] = useState<File | null>(null);
  const [postMediaPreview, setPostMediaPreview] = useState<string>('');
  const [showPostSchedule, setShowPostSchedule] = useState(false);
  const [postScheduledAt, setPostScheduledAt] = useState('');
  const [isPublishingPost, setIsPublishingPost] = useState(false);

  // Search, sort, category, sub-genre, and author filter state
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<string>('Semua');
  const [feedSubGenreFilter, setFeedSubGenreFilter] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<PostSortMode>('terbaru');
  const [authorUidFilter, setAuthorUidFilter] = useState<string | null>(null);
  const [previewPostId, setPreviewPostId] = useState<string | null>(null);
  const [showDraftPreview, setShowDraftPreview] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarPanelTab>('penulis');

  useEffect(() => {
    setAnthologyLocalState(loadAnthologyState(user?.uid));
  }, [user?.uid]);

  useEffect(() => {
    const subGenres = getSubGenresForCategory(postCategory);
    if (subGenres.length > 0) {
      setPostSubGenre((prev) => (prev && subGenres.includes(prev) ? prev : subGenres[0]));
    } else {
      setPostSubGenre('');
    }
  }, [postCategory]);

  useEffect(() => {
    setFeedSubGenreFilter('Semua');
  }, [feedCategoryFilter]);

  useEffect(() => {
    if (!user) return;
    let isCancelled = false;

    const loadStatCounts = async () => {
      const [membersCount, pksCount, visitasisCount, suratMasukCount, suratKeluarCount] =
        await Promise.all([
          safeGetCountFromServer(
            isPKOrAbove(role)
              ? query(collection(db, 'members'))
              : query(collection(db, 'members'), where('userId', '==', user.uid))
          ),
          safeGetCountFromServer(query(collection(db, 'master_pk'))),
          isPKOrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'visitasis')))
            : Promise.resolve(null),
          isPROrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'suratMasuk')))
            : Promise.resolve(null),
          isPROrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'suratKeluar')))
            : Promise.resolve(null),
        ]);

      if (isCancelled) return;
      setStats({
        members: membersCount ?? 0,
        pks: pksCount ?? 0,
        visitasis: visitasisCount ?? 0,
        suratMasuk: suratMasukCount ?? 0,
        suratKeluar: suratKeluarCount ?? 0,
      });
    };
    void loadStatCounts();

    const unsubAgendas = onSnapshot(
      query(collection(db, 'agendas'), limit(100)),
      (s) =>
        setAgendas(
          s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgendaPreviewItem, 'id'>) }))
        ),
      (err) => console.warn('Agendas listener error:', err)
    );

    const postBuckets: Record<string, InternalPostItem[]> = {};
    const mergePostBuckets = () => {
      const map = new Map<string, InternalPostItem>();
      Object.values(postBuckets).forEach((list) => {
        list.forEach((item) => map.set(item.id, item));
      });
      const merged = Array.from(map.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      setPosts(merged.slice(0, 80));
    };

    const unsubPostListeners: (() => void)[] = [];
    if (isAdminOrDeveloper(role)) {
      unsubPostListeners.push(
        onSnapshot(
          query(collection(db, 'internal_posts'), orderBy('createdAt', 'desc'), limit(80)),
          (s) =>
            setPosts(
              s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InternalPostItem, 'id'>) }))
            ),
          (err) => console.warn('Posts listener error:', err)
        )
      );
    } else {
      unsubPostListeners.push(
        onSnapshot(
          query(
            collection(db, 'internal_posts'),
            where('status', '==', 'published'),
            orderBy('createdAt', 'desc'),
            limit(80)
          ),
          (s) => {
            postBuckets.published = s.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<InternalPostItem, 'id'>),
            }));
            mergePostBuckets();
          },
          (err) => console.warn('Published posts listener notice:', err)
        )
      );
      unsubPostListeners.push(
        onSnapshot(
          query(
            collection(db, 'internal_posts'),
            where('authorUid', '==', user.uid),
            orderBy('createdAt', 'desc'),
            limit(30)
          ),
          (s) => {
            postBuckets.own = s.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<InternalPostItem, 'id'>),
            }));
            mergePostBuckets();
          },
          (err) => console.warn('Own posts listener notice:', err)
        )
      );
    }

    const qAct = isPCOrAbove(role)
      ? query(collection(db, 'activity_logs'), orderBy('timestamp', 'desc'), limit(5))
      : query(
          collection(db, 'activity_logs'),
          where('userId', '==', user.uid),
          orderBy('timestamp', 'desc'),
          limit(5)
        );
    const unsubAct = onSnapshot(
      qAct,
      (s) => setRecentActivities(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.warn('Activity logs listener notice:', error)
    );

    const now = new Date();
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    const upcomingPrayer =
      PRAYER_SCHEDULE.find((p) => p.time > currentTimeStr) || PRAYER_SCHEDULE[0];
    if (upcomingPrayer) {
      setNextPrayer({ name: upcomingPrayer.name, time: upcomingPrayer.time });
    }

    const checkSync = async () => {
      const q = await syncQueue.getQueue();
      setPendingSyncCount(q.length);
    };
    const syncInterval = window.setInterval(checkSync, 5000);
    checkSync();

    const handleOnlineEvent = () => setIsOnline(true);
    const handleOfflineEvent = () => setIsOnline(false);
    window.addEventListener('online', handleOnlineEvent);
    window.addEventListener('offline', handleOfflineEvent);

    return () => {
      isCancelled = true;
      unsubAgendas();
      unsubPostListeners.forEach((unsub) => unsub());
      unsubAct();
      window.clearInterval(syncInterval);
      window.removeEventListener('online', handleOnlineEvent);
      window.removeEventListener('offline', handleOfflineEvent);
    };
  }, [user, role]);

  useEffect(() => {
    return () => {
      if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
    };
  }, [postMediaPreview]);

  const combinedPosts = useMemo(() => {
    const anthologyPosts = mergeAnthologyWithLocalState(anthologyLocalState);
    const postMap = new Map<string, InternalPostItem>();
    posts.forEach((p) => postMap.set(p.id, p));
    anthologyPosts.forEach((item) => {
      if (!postMap.has(item.id)) {
        postMap.set(item.id, item);
      }
    });
    return Array.from(postMap.values());
  }, [posts, anthologyLocalState]);

  const visiblePosts = useMemo(
    () =>
      filterAndSortScholarPosts(combinedPosts, {
        category: feedCategoryFilter,
        subGenre: feedSubGenreFilter,
        search: searchQuery,
        sort: sortMode,
        authorUidFilter,
        currentUid: user?.uid,
        isAdmin,
      }),
    [
      combinedPosts,
      feedCategoryFilter,
      feedSubGenreFilter,
      searchQuery,
      sortMode,
      authorUidFilter,
      user?.uid,
      isAdmin,
    ]
  );

  const hasScheduledPosts = useMemo(
    () =>
      posts.some(
        (p) =>
          p.status === 'scheduled' &&
          (isAdmin || (Boolean(user?.uid) && p.authorUid === user?.uid))
      ),
    [posts, isAdmin, user?.uid]
  );

  const activeAuthorSummary = useMemo(() => {
    const targetUid = authorUidFilter || user?.uid;
    if (!targetUid) return null;
    const summary = computeAuthorScholarStats(posts, targetUid);
    if (!authorUidFilter && summary.worksCount === 0) {
      return {
        ...summary,
        authorName:
          userData?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Kader Pelajar',
        authorPhoto: userData?.photoURL || user?.photoURL || '',
        authorInstitution: normalizeAuthorInstitution(userData, role),
      };
    }
    return summary;
  }, [posts, authorUidFilter, user, userData, role]);

  const topAuthors = useMemo(() => computeTopAuthors(posts, 5), [posts]);

  const upcomingAgendas = useMemo(() => getUpcomingAgendas(agendas), [agendas]);

  const activePreviewPost = useMemo(
    () => (previewPostId ? combinedPosts.find((p) => p.id === previewPostId) || null : null),
    [combinedPosts, previewPostId]
  );

  const activeSubGenres = getSubGenresForCategory(feedCategoryFilter);
  const composerSubGenres = getSubGenresForCategory(postCategory);

  const openComposerWithCategory = (category: PostCategory) => {
    setPostCategory(category);
    setIsComposerOpen(true);
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const handleManualSync = async () => {
    if (!isOnline || isSyncing) return;
    setIsSyncing(true);
    try {
      const { synced, failed } = await syncQueue.syncAll(db);
      const remaining = await syncQueue.getQueue();
      setPendingSyncCount(remaining.length);

      if (synced > 0 && failed === 0) {
        showToast(`${synced} data antrean offline berhasil disinkronkan.`, 'success');
      } else if (synced > 0 && failed > 0) {
        showToast(`${synced} data tersinkron, ${failed} masih menunggu koneksi/izin.`, 'info');
      } else if (failed > 0) {
        showToast(`${failed} data gagal disinkronkan. Coba lagi saat koneksi stabil.`, 'error');
      } else {
        showToast('Tidak ada data antrean offline yang perlu disinkronkan.', 'info');
      }
    } catch (err) {
      console.error('Sync failed:', err);
      showToast('Gagal melakukan sinkronisasi data offline.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSelectPostPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const mimeLower = String(file.type || '').toLowerCase();
    const isImage =
      mimeLower.startsWith('image/') ||
      /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp)$/i.test(file.name || '');
    if (!isImage) {
      showToast('Pilih file foto (JPG, PNG, WEBP, atau HEIC) untuk lampiran karya.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('Ukuran foto maksimal 15MB.', 'error');
      return;
    }
    if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
    setPostMediaFile(file);
    setPostMediaPreview(URL.createObjectURL(file));
  };

  const clearPostMedia = () => {
    if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
    setPostMediaFile(null);
    setPostMediaPreview('');
  };

  const handleAddThreadPart = () => {
    if (threadParts.length >= 8) {
      showToast('Maksimal 8 bagian lanjutan per utas.', 'info');
      return;
    }
    setThreadParts((prev) => [...prev, '']);
  };

  const handleUpdateThreadPart = (index: number, value: string) => {
    setThreadParts((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const handleRemoveThreadPart = (index: number) => {
    setThreadParts((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleStartQuote = (post: InternalPostItem) => {
    const snapshot: QuotedPostSnapshot = {
      id: post.id,
      ...(post.title ? { title: post.title } : {}),
      authorUid: post.authorUid,
      authorName: post.authorName,
      ...(post.authorInstitution ? { authorInstitution: post.authorInstitution } : {}),
      ...(post.category ? { category: post.category } : {}),
      ...(post.subGenre ? { subGenre: post.subGenre } : {}),
      excerpt: buildExcerpt(post, 180),
    };
    setQuotingPost(snapshot);
    setPostCategory('Tanggapan');
    setIsComposerOpen(true);
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    showToast(`Mengutip karya ${post.authorName}. Tulis tanggapan Anda.`, 'info');
  };

  const handleOpenPostPreview = (postId: string) => {
    const target = combinedPosts.find((p) => p.id === postId);
    if (!target) {
      showToast('Karya yang dirujuk tidak ditemukan di linimasa saat ini.', 'info');
      return;
    }
    setPreviewPostId(postId);
    if (isAnthologyPostId(postId)) {
      if (!openedReadIdsRef.current.has(postId)) {
        openedReadIdsRef.current.add(postId);
        setAnthologyLocalState((prev) => {
          const next: AnthologyLocalState = {
            ...prev,
            readsByPost: {
              ...prev.readsByPost,
              [postId]: (prev.readsByPost[postId] || 0) + 1,
            },
          };
          saveAnthologyState(next, user?.uid);
          return next;
        });
      }
      return;
    }

    if (isPostPublishedNow(target) && !openedReadIdsRef.current.has(postId)) {
      openedReadIdsRef.current.add(postId);
      updateDoc(doc(db, 'internal_posts', postId), {
        readCount: increment(1),
      }).catch((err) => console.warn('Read counter update notice:', err));
    }
  };

  const cleanThreadPartsForSave = threadParts
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const extractedTags = extractHashtags(
    [postContent, ...cleanThreadPartsForSave].join(' '),
    postTagsInput
  );
  const hasComposerPayload = Boolean(
    postTitle.trim() ||
      postContent.trim() ||
      cleanThreadPartsForSave.length > 0 ||
      postMediaFile
  );

  const publishPostDraft = async () => {
    if (!user || isPublishingPost) return;
    const cleanTitle = postTitle.trim();
    const cleanText = postContent.trim();

    if (!cleanText && cleanThreadPartsForSave.length === 0 && !postMediaFile) {
      showToast('Tulis karya, isi utas, atau lampirkan foto sebelum mempublikasikan.', 'error');
      return;
    }

    setIsPublishingPost(true);
    try {
      let mediaUrl = '';
      let mediaType: 'image' | undefined;
      if (postMediaFile) {
        const uploaded = await uploadDocumentFile(postMediaFile, 'posts', user.uid);
        mediaUrl = uploaded.url;
        mediaType = 'image';
      }

      const schedMs =
        isAdmin && showPostSchedule && postScheduledAt ? Date.parse(postScheduledAt) : NaN;
      const isScheduledFuture = Number.isFinite(schedMs) && schedMs > Date.now();
      const authorInstitution = normalizeAuthorInstitution(userData, role);
      const validSubGenre =
        (postCategory === 'Cerpen' || postCategory === 'Puisi') && postSubGenre
          ? postSubGenre
          : undefined;

      await addDoc(collection(db, 'internal_posts'), {
        authorUid: user.uid,
        authorName:
          userData?.displayName || user.displayName || user.email?.split('@')[0] || 'Kader',
        authorPhoto: userData?.photoURL || user.photoURL || '',
        authorRole: role || 'Anggota',
        authorInstitution,
        isVerified: isAdmin || role === 'PC',
        ...(cleanTitle ? { title: cleanTitle } : {}),
        content: cleanText,
        ...(cleanThreadPartsForSave.length > 0 ? { threadParts: cleanThreadPartsForSave } : {}),
        ...(extractedTags.length > 0 ? { tags: extractedTags } : {}),
        ...(quotingPost ? { quotedPost: quotingPost } : {}),
        ...(mediaUrl ? { mediaUrl, mediaType } : {}),
        category: postCategory,
        ...(validSubGenre ? { subGenre: validSubGenre } : {}),
        likes: [],
        favorites: [],
        comments: [],
        citationCount: 0,
        readCount: 0,
        status: isScheduledFuture ? 'scheduled' : 'published',
        ...(isScheduledFuture ? { scheduledAt: new Date(schedMs).toISOString() } : {}),
        createdAt: new Date().toISOString(),
      });

      if (quotingPost?.id && !isScheduledFuture && !isAnthologyPostId(quotingPost.id)) {
        updateDoc(doc(db, 'internal_posts', quotingPost.id), {
          citationCount: increment(1),
        }).catch((err) => console.warn('Citation count increment notice:', err));
      }

      setPostTitle('');
      setPostContent('');
      setPostTagsInput('');
      setThreadParts([]);
      setQuotingPost(null);
      clearPostMedia();
      setShowPostSchedule(false);
      setPostScheduledAt('');
      setIsComposerOpen(false);
      showToast(
        isScheduledFuture
          ? 'Karya dijadwalkan untuk tayang otomatis.'
          : 'Karya berhasil diterbitkan ke Pustaka & Mimbar Pelajar.',
        'success'
      );
    } catch (err: any) {
      console.error('Create post error:', err);
      showToast(err?.message || 'Gagal menerbitkan karya.', 'error');
    } finally {
      setIsPublishingPost(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    await publishPostDraft();
  };

  const handleToggleLike = async (post: InternalPostItem) => {
    if (!user) return;
    if (isAnthologyPostId(post.id)) {
      setAnthologyLocalState((prev) => {
        const next: AnthologyLocalState = {
          ...prev,
          likesByPost: {
            ...prev.likesByPost,
            [post.id]: toggleUidInArray(prev.likesByPost[post.id], user.uid),
          },
        };
        saveAnthologyState(next, user.uid);
        return next;
      });
      return;
    }

    try {
      await updateDoc(doc(db, 'internal_posts', post.id), {
        likes: toggleUidInArray(post.likes, user.uid),
      });
    } catch (err) {
      console.error('Like error:', err);
      showToast('Gagal memperbarui apresiasi karya.', 'error');
    }
  };

  const handleTogglePostFavorite = async (post: InternalPostItem) => {
    if (!user) return;
    if (isAnthologyPostId(post.id)) {
      const nextFavs = toggleUidInArray(anthologyLocalState.favoritesByPost[post.id], user.uid);
      setAnthologyLocalState((prev) => {
        const next: AnthologyLocalState = {
          ...prev,
          favoritesByPost: {
            ...prev.favoritesByPost,
            [post.id]: nextFavs,
          },
        };
        saveAnthologyState(next, user.uid);
        return next;
      });
      showToast(
        nextFavs.includes(user.uid)
          ? 'Karya disimpan ke Pustaka pribadi.'
          : 'Karya dihapus dari Pustaka tersimpan.',
        'info'
      );
      return;
    }

    try {
      const nextFavs = toggleUidInArray(post.favorites, user.uid);
      await updateDoc(doc(db, 'internal_posts', post.id), {
        favorites: nextFavs,
      });
      showToast(
        nextFavs.includes(user.uid)
          ? 'Karya disimpan ke Pustaka pribadi.'
          : 'Karya dihapus dari Pustaka tersimpan.',
        'info'
      );
    } catch (err) {
      console.error('Post favorite error:', err);
      showToast('Gagal memperbarui status simpan karya.', 'error');
    }
  };

  const handleAddComment = async (post: InternalPostItem, text: string) => {
    if (!user || !text.trim()) return;
    const nextComment = {
      userUid: user.uid,
      userName:
        userData?.displayName || user.displayName || user.email?.split('@')[0] || 'Kader',
      userPhoto: userData?.photoURL || user.photoURL || '',
      text: text.trim(),
      createdAt: new Date().toISOString(),
    };

    if (isAnthologyPostId(post.id)) {
      setAnthologyLocalState((prev) => {
        const existing = prev.commentsByPost[post.id] || [];
        const next: AnthologyLocalState = {
          ...prev,
          commentsByPost: {
            ...prev.commentsByPost,
            [post.id]: [...existing, nextComment],
          },
        };
        saveAnthologyState(next, user.uid);
        return next;
      });
      return;
    }

    await updateDoc(doc(db, 'internal_posts', post.id), {
      comments: [...(post.comments || []), nextComment],
    });
  };

  const handleEditPost = async (postId: string, payload: PostEditPayload) => {
    if (!payload.content && !payload.title) return;
    await updateDoc(doc(db, 'internal_posts', postId), {
      title: payload.title,
      content: payload.content,
      tags: payload.tags,
      updatedAt: new Date().toISOString(),
    });
    showToast('Karya berhasil diperbarui.', 'success');
  };

  const handleUpdatePostCategory = async (postId: string, category: string) => {
    await updateDoc(doc(db, 'internal_posts', postId), { category });
    showToast('Kategori karya diperbarui.', 'info');
  };

  const handleDeletePost = async (postId: string) => {
    await deleteDoc(doc(db, 'internal_posts', postId));
    showToast('Karya dihapus dari Pustaka & Mimbar Pelajar.', 'info');
  };

  const getActivityText = (act: any): string => {
    if (!act) return 'Aktivitas sistem';
    const actionMap: Record<string, string> = {
      LOGIN: 'Masuk ke sistem',
      LOGOUT: 'Keluar dari sistem',
      REGISTER: 'Pendaftaran akun baru',
      GUEST_LOGIN: 'Masuk sebagai Tamu',
      BIOMETRIC_LOGIN: 'Masuk dengan Biometrik',
      GOOGLE_LOGIN: 'Masuk dengan Google',
      ADD_MEMBER: 'Menambah anggota',
      UPDATE_MEMBER: 'Memperbarui anggota',
      CREATE_PIMPINAN: 'Menambah pimpinan',
      DELETE_PIMPINAN: 'Menghapus pimpinan',
      CREATE: 'Menambah data CORE',
      UPDATE: 'Memperbarui data CORE',
      DELETE: 'Menghapus data CORE',
      VERIFY: 'Verifikasi data CORE',
      UPDATE_PROFILE: 'Memperbarui profil',
      UPDATE_PROFILE_PHOTO: 'Mengubah foto profil',
      REQUEST_PERMISSION: 'Permintaan hak akses',
      UPDATE_NOTIFICATION_PREFS: 'Memperbarui notifikasi',
    };

    const actionName = actionMap[act.action] || act.action || 'Aktivitas';
    if (!act.details) return actionName;
    if (typeof act.details === 'string') return `${actionName}: ${act.details}`;
    if (typeof act.details === 'object') {
      const name =
        act.details.nama ||
        act.details.namaLengkap ||
        act.details.namaLembaga ||
        act.details.entityName ||
        act.details.namaPK;
      if (name && typeof name === 'string') return `${actionName} (${name})`;
      const vals = Object.values(act.details).filter(
        (v) => typeof v === 'string' || typeof v === 'number'
      );
      if (vals.length > 0) return `${actionName} (${vals[0]})`;
    }
    return actionName;
  };

  const totalLetters = stats.suratMasuk + stats.suratKeluar;

  const summaryMetrics = [
    {
      label: 'Anggota Terdata',
      value: stats.members,
      link: '/anggota',
    },
    {
      label: 'Lembaga Master PK',
      value: stats.pks,
      link: '/master-pk',
    },
    {
      label: 'Agenda Mendatang',
      value: upcomingAgendas.length,
      link: '/agenda',
    },
    isPROrAbove(role)
      ? {
          label: 'Surat Aktif',
          value: totalLetters,
          link: '/surat-masuk',
        }
      : {
          label: 'Visitasi & Zona',
          value: stats.visitasis,
          link: isPKOrAbove(role) ? '/visitasi' : '/maps',
        },
  ];

  const isSecondaryCategorySelected =
    SECONDARY_FEED_CATEGORIES.includes(feedCategoryFilter as any) ||
    feedCategoryFilter === 'Terjadwal';

  return (
    <div className="text-[var(--text-main)] space-y-6">
      {/* Calm Editorial Greeting Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-5">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              PC IPNU · IPPNU Kab. Cirebon
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock size={12} />
              Sholat {nextPrayer.name} · {nextPrayer.time} WIB
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-main)]">
            Selamat Datang,{' '}
            {userData?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Kader'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Pustaka &amp; Mimbar Pelajar — ruang membaca dan berbagi cerpen, puisi, pantun, serta gagasan kader.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openComposerWithCategory('Cerpen')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap self-start md:self-auto"
        >
          <PenSquare size={15} />
          <span>Tulis Karya</span>
        </button>
      </header>

      {/* Offline Sync Queue Banner */}
      {pendingSyncCount > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <CloudOff size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="text-xs">
              <span className="font-bold text-amber-700 dark:text-amber-400">
                Antrean Sinkronisasi Offline:{' '}
              </span>
              <span className="text-[var(--text-muted)] tabular-nums">
                {pendingSyncCount} data siap dikirim ke server
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing || !isOnline}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer',
              isOnline
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-[var(--bg-card)] text-[var(--text-muted)] cursor-not-allowed'
            )}
          >
            <RefreshCw size={13} className={cn(isSyncing && 'animate-spin')} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Sinkronkan'}</span>
          </button>
        </motion.div>
      )}

      {/* Calm Hairline KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[var(--border-main)] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden">
        {summaryMetrics.map((metric) => (
          <Link
            key={metric.label}
            to={metric.link}
            className="px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-app)]/70 transition-colors group"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">
                {metric.label}
              </p>
              <p className="text-xl font-bold tabular-nums text-[var(--text-main)] mt-0.5">
                {metric.value}
              </p>
            </div>
            <ArrowUpRight
              size={15}
              className="text-[var(--text-muted)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors shrink-0"
            />
          </Link>
        ))}
      </div>

      {/* Quick Access Shortcuts */}
      <div className="grid grid-cols-1 gap-2.5">
        <Link
          to="/marketplace"
          className="px-4 py-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 flex items-center justify-between gap-3 transition-colors group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Store size={17} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--text-main)] truncate">
                Marketplace Pimpinan
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Katalog produk, pesanan, komisi kas &amp; dompet unit
              </p>
            </div>
          </div>
          <ChevronRight
            size={15}
            className="text-[var(--text-muted)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 shrink-0"
          />
        </Link>
      </div>

      {/* Main 2-Column Editorial Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left: Calm Composer Trigger + Filter Bar + Literary & Scholar Feed */}
        <div className="lg:col-span-8 space-y-5">
          {/* Collapsible Composer */}
          {!isComposerOpen ? (
            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-3.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsComposerOpen(true)}
                className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                  {userData?.photoURL || user?.photoURL ? (
                    <img
                      src={userData?.photoURL || user?.photoURL || ''}
                      alt="Profil Anda"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    (userData?.displayName || user?.email || 'K').charAt(0).toUpperCase()
                  )}
                </div>
                <span className="text-xs sm:text-sm text-[var(--text-muted)] group-hover:text-[var(--text-main)] transition-colors truncate">
                  Tulis cerpen, berbagai macam puisi, pantun, atau gagasan pelajar...
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openComposerWithCategory('Cerpen')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/45 text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                >
                  <Feather size={13} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Cerpen</span>
                </button>
                <button
                  type="button"
                  onClick={() => openComposerWithCategory('Puisi')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/45 text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                >
                  <PenSquare size={13} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Puisi</span>
                </button>
              </div>
            </div>
          ) : (
            <form
              ref={composerRef}
              onSubmit={handleCreatePost}
              className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[var(--text-main)]">
                    Tulis Karya Baru
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Dari {normalizeAuthorInstitution(userData, role)} untuk Pustaka &amp; Mimbar Pelajar
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={postCategory}
                    onChange={(e) => setPostCategory(e.target.value as PostCategory)}
                    aria-label="Kategori karya tulis"
                    className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-1.5 text-xs font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
                  >
                    {POST_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  {composerSubGenres.length > 0 && (
                    <select
                      value={postSubGenre}
                      onChange={(e) => setPostSubGenre(e.target.value)}
                      aria-label={
                        postCategory === 'Cerpen' ? 'Jenis Cerpen' : 'Macam Puisi'
                      }
                      className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 outline-none focus:border-emerald-600"
                    >
                      {composerSubGenres.map((sg) => (
                        <option key={sg} value={sg}>
                          {sg}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsComposerOpen(false)}
                    aria-label="Tutup form tulis karya"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {quotingPost && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                      <Quote size={12} />
                      Mengutip karya {quotingPost.authorName}
                      {quotingPost.category ? ` · ${quotingPost.category}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuotingPost(null)}
                      aria-label="Batal mengutip karya"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {quotingPost.title && (
                    <p className="text-xs font-bold text-[var(--text-main)] line-clamp-1">
                      {quotingPost.title}
                    </p>
                  )}
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                    {quotingPost.excerpt}
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  maxLength={200}
                  placeholder={`Judul ${postCategory.toLowerCase()} (opsional, dianjurkan untuk arsip Pustaka)...`}
                  className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3.5 py-2 text-sm font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
                <textarea
                  rows={
                    postCategory === 'Cerpen'
                      ? 5
                      : postCategory === 'Puisi' || postCategory === 'Pantun'
                      ? 4
                      : 3
                  }
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  placeholder={CATEGORY_PLACEHOLDERS[postCategory]}
                  className={cn(
                    'w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600 resize-y',
                    (postCategory === 'Cerpen' ||
                      postCategory === 'Puisi' ||
                      postCategory === 'Pantun') &&
                      'font-serif'
                  )}
                />
              </div>

              {threadParts.length > 0 && (
                <div className="space-y-2">
                  {threadParts.map((part, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                          Bagian Utas #{idx + 2}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveThreadPart(idx)}
                          className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          Hapus bagian
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={part}
                        onChange={(e) => handleUpdateThreadPart(idx, e.target.value)}
                        placeholder={`Lanjutkan cerita, bait, atau gagasan ke-${idx + 2}...`}
                        className="w-full rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] p-2.5 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600 resize-y"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <Hash size={14} className="text-[var(--text-muted)] shrink-0" />
                <input
                  type="text"
                  value={postTagsInput}
                  onChange={(e) => setPostTagsInput(e.target.value)}
                  placeholder="Topik / Tagar (misal: #CerpenSantri #PuisiReligi #Aswaja)"
                  className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
              </div>

              {postMediaPreview && (
                <div className="relative rounded-xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-app)] max-h-60 flex justify-center">
                  <img
                    src={postMediaPreview}
                    alt="Pratinjau lampiran"
                    className="max-h-60 w-auto object-contain"
                  />
                  <button
                    type="button"
                    onClick={clearPostMedia}
                    aria-label="Hapus foto lampiran"
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 text-white hover:bg-black cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {isAdmin && showPostSchedule && (
                <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs">
                  <Clock size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="font-semibold text-[var(--text-main)]">Jadwal Tayang:</span>
                  <input
                    type="datetime-local"
                    value={postScheduledAt}
                    min={new Date().toISOString().slice(0, 16)}
                    onChange={(e) => setPostScheduledAt(e.target.value)}
                    className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                  />
                  {postScheduledAt && (
                    <button
                      type="button"
                      onClick={() => {
                        setPostScheduledAt('');
                        setShowPostSchedule(false);
                      }}
                      className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                    >
                      Hapus jadwal
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => postImageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    <ImageIcon size={14} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Ilustrasi</span>
                  </button>
                  <input
                    ref={postImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleSelectPostPhoto}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={handleAddThreadPart}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-sky-500/50 text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    <Plus size={14} className="text-sky-600 dark:text-sky-400" />
                    <span>Tambah Utas</span>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setShowPostSchedule((v) => !v)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                        showPostSchedule || postScheduledAt
                          ? 'bg-amber-500/12 border-amber-500/35 text-amber-700 dark:text-amber-400'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      <Clock size={14} />
                      <span>Jadwalkan</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDraftPreview(true)}
                    disabled={!hasComposerPayload}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/50 disabled:opacity-45 text-[var(--text-main)] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Eye size={14} />
                    <span>Pratinjau</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isPublishingPost || !hasComposerPayload}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isPublishingPost ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Send size={14} />
                    )}
                    <span>{isPublishingPost ? 'Menerbitkan...' : 'Terbitkan'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Clean Search + Underline Navigation Filter */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul cerpen, puisi, penulis, jenis karya, atau #topik..."
                  className="w-full rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] pl-9 pr-8 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as PostSortMode)}
                  aria-label="Urutkan karya"
                  className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] px-3 py-2 text-xs font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
                >
                  <option value="terbaru">Terbaru</option>
                  <option value="paling_dikutip">Paling Banyak Dikutip</option>
                  <option value="populer">Paling Populer</option>
                </select>

                {user?.uid && (
                  <button
                    type="button"
                    onClick={() =>
                      setAuthorUidFilter((prev) => (prev === user.uid ? null : user.uid))
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                      authorUidFilter === user.uid
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/45'
                    )}
                  >
                    <UserCheck size={14} />
                    <span>Karya Saya</span>
                  </button>
                )}
              </div>
            </div>

            {/* Clean Editorial Underline Tabs */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-main)]">
              <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
                {PRIMARY_FEED_TABS.map((tab) => {
                  const isActive = feedCategoryFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFeedCategoryFilter(tab)}
                      className={cn(
                        'py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                        isActive
                          ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {tab}
                    </button>
                  );
                })}
              </div>

              <select
                value={isSecondaryCategorySelected ? feedCategoryFilter : ''}
                onChange={(e) => {
                  if (e.target.value) setFeedCategoryFilter(e.target.value);
                }}
                aria-label="Kategori lainnya"
                className={cn(
                  'py-1.5 px-2.5 rounded-lg bg-transparent text-xs font-semibold outline-none cursor-pointer shrink-0',
                  isSecondaryCategorySelected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <option value="" disabled>
                  Lainnya...
                </option>
                {SECONDARY_FEED_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} className="bg-[var(--bg-card)] text-[var(--text-main)]">
                    {cat}
                  </option>
                ))}
                {hasScheduledPosts && (
                  <option value="Terjadwal" className="bg-[var(--bg-card)] text-[var(--text-main)]">
                    Terjadwal
                  </option>
                )}
              </select>
            </div>

            {/* Contextual Cerpen / Puisi Sub-Genre Filter Row */}
            {activeSubGenres.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className="text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  {feedCategoryFilter === 'Cerpen' ? 'Jenis Cerpen:' : 'Macam Puisi:'}
                </span>
                <button
                  type="button"
                  onClick={() => setFeedSubGenreFilter('Semua')}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    feedSubGenreFilter === 'Semua'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  Semua
                </button>
                {activeSubGenres.map((sg) => (
                  <button
                    key={sg}
                    type="button"
                    onClick={() => setFeedSubGenreFilter(sg)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      feedSubGenreFilter === sg
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    {sg}
                  </button>
                ))}
              </div>
            )}

            {/* Selected Author Banner */}
            {authorUidFilter && activeAuthorSummary && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-bold text-[var(--text-main)]">
                    Portofolio: {activeAuthorSummary.authorName}
                  </span>
                  {activeAuthorSummary.authorInstitution && (
                    <>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                      <span className="text-[var(--text-muted)]">
                        {activeAuthorSummary.authorInstitution}
                      </span>
                    </>
                  )}
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                    {activeAuthorSummary.worksCount} karya · {activeAuthorSummary.citationsCount} sitasi
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthorUidFilter(null)}
                  className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Tampilkan semua penulis
                </button>
              </div>
            )}
          </div>

          {/* Quiet Feed Header & Stream */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--text-main)]">
                {feedCategoryFilter === 'Semua'
                  ? 'Semua Karya Pustaka & Mimbar'
                  : `${feedCategoryFilter}${feedSubGenreFilter !== 'Semua' ? ` · ${feedSubGenreFilter}` : ''}`}
              </span>
              <span className="tabular-nums">{visiblePosts.length} karya</span>
            </div>

            {visiblePosts.length === 0 ? (
              <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-10 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[var(--text-main)]">
                  Belum ada karya yang cocok dengan filter ini
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Tulis cerpen, puisi, pantun, atau gagasan baru lewat tombol Tulis Karya di atas.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {visiblePosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={user}
                    isDark={isDark}
                    isAdmin={isAdmin}
                    onLike={() => handleToggleLike(post)}
                    onFavorite={() => handleTogglePostFavorite(post)}
                    onComment={(text) => handleAddComment(post, text)}
                    onQuote={handleStartQuote}
                    onOpenQuoted={handleOpenPostPreview}
                    onSelectTag={(tag) => setSearchQuery(tag)}
                    onFilterAuthor={(uid) =>
                      setAuthorUidFilter((prev) => (prev === uid ? null : uid))
                    }
                    onEdit={(payload) => handleEditPost(post.id, payload)}
                    onUpdateCategory={(cat) => handleUpdatePostCategory(post.id, cat)}
                    onPreview={() => handleOpenPostPreview(post.id)}
                    onDelete={() => handleDeletePost(post.id)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Sidebar: Calm 2-Panel Layout */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Agenda Mendatang */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
                <Calendar size={15} className="text-emerald-600 dark:text-emerald-400" />
                <span>Agenda Mendatang</span>
              </h2>
              <Link
                to="/agenda"
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
              >
                <span>Semua</span>
                <ArrowUpRight size={12} />
              </Link>
            </div>

            {upcomingAgendas.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Belum ada jadwal agenda mendatang tercatat.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-main)]">
                {upcomingAgendas.slice(0, 3).map((ag) => (
                  <Link
                    key={ag.id}
                    to="/agenda"
                    className="block py-2.5 first:pt-0 last:pb-0 group"
                  >
                    <p className="text-xs font-bold text-[var(--text-main)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 line-clamp-1">
                      {ag.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums truncate">
                      {ag.date || '-'}
                      {ag.time ? ` · ${ag.time}` : ''}
                      {ag.location ? ` · ${ag.location}` : ''}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Consolidated Calm Sidebar Panel: Penulis / Berbintang / Aktivitas */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden">
            <div className="grid grid-cols-3 border-b border-[var(--border-main)] text-xs font-semibold">
              <button
                type="button"
                onClick={() => setSidebarTab('penulis')}
                className={cn(
                  'py-3 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                  sidebarTab === 'penulis'
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Award size={13} />
                <span>Penulis</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('berbintang')}
                className={cn(
                  'py-3 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                  sidebarTab === 'berbintang'
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Star size={13} />
                <span>Simpan ({favorites.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('aktivitas')}
                className={cn(
                  'py-3 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                  sidebarTab === 'aktivitas'
                    ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Activity size={13} />
                <span>Aktivitas</span>
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              {sidebarTab === 'penulis' && (
                <>
                  {activeAuthorSummary && !authorUidFilter && (
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-main)] text-xs">
                      <div>
                        <p className="font-semibold text-[var(--text-main)]">Karya Anda</p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {activeAuthorSummary.worksCount} karya · {activeAuthorSummary.citationsCount} sitasi · {activeAuthorSummary.readsCount} dibaca
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => user?.uid && setAuthorUidFilter(user.uid)}
                        className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                      >
                        Lihat
                      </button>
                    </div>
                  )}

                  {topAuthors.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      Belum ada indeks penulis kader tercatat. Terbitkan cerpen, puisi, atau artikel pertama Anda.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-main)]">
                      {topAuthors.map((author) => (
                        <button
                          key={author.uid}
                          type="button"
                          onClick={() =>
                            setAuthorUidFilter((prev) =>
                              prev === author.uid ? null : author.uid
                            )
                          }
                          className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2.5 text-left group cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center overflow-hidden shrink-0">
                              {author.authorPhoto ? (
                                <img
                                  src={author.authorPhoto}
                                  alt={author.authorName}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                author.authorName.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[var(--text-main)] group-hover:text-emerald-700 dark:group-hover:text-emerald-400 truncate">
                                {author.authorName}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] truncate">
                                {author.authorInstitution || 'Kader Pelajar'}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                              {author.citationsCount} sitasi
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              {author.worksCount} karya
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {sidebarTab === 'berbintang' && (
                <>
                  {favorites.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      Tandai bintang pada Surat Masuk, Surat Keluar, Template Surat, atau Buku Perpustakaan agar mudah diakses dari sini.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-main)]">
                      {favorites.slice(0, 5).map((fav) => {
                        const typeLabel =
                          fav.type === 'surat_masuk'
                            ? 'Surat Masuk'
                            : fav.type === 'surat_keluar'
                            ? 'Surat Keluar'
                            : fav.type === 'template_surat'
                            ? 'Template Surat'
                            : 'Pustaka Digital';
                        return (
                          <div key={fav.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                  {typeLabel}
                                </p>
                                <p className="text-xs font-bold text-[var(--text-main)] line-clamp-1">
                                  {fav.title}
                                </p>
                                {fav.subtitle && (
                                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                                    {fav.subtitle}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeFavoriteById(fav.id)}
                                title="Hapus dari Item Berbintang"
                                aria-label="Hapus dari Item Berbintang"
                                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <Link
                                to={resolveFavoriteOpenRoute(fav)}
                                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                              >
                                <span>Buka Langsung</span>
                                <ChevronRight size={12} />
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  if (fav.fileUrl && fav.type !== 'dokumen_perpustakaan') {
                                    setPreviewFavorite(fav);
                                  } else if (
                                    fav.fileUrl &&
                                    fav.type === 'dokumen_perpustakaan' &&
                                    /\.pdf(\?|$)/i.test(fav.fileUrl)
                                  ) {
                                    setPreviewFavorite(fav);
                                  } else {
                                    setDetailFavorite(fav);
                                  }
                                }}
                                className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye size={12} />
                                <span>Pratinjau</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {sidebarTab === 'aktivitas' && (
                <>
                  {recentActivities.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      Belum ada catatan aktivitas sistem terbaru.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-main)]">
                      {recentActivities.map((act) => (
                        <div key={act.id} className="py-2.5 first:pt-0 last:pb-0">
                          <p className="text-xs font-semibold text-[var(--text-main)] truncate">
                            {getActivityText(act)}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                            {formatDisplayDate(act.timestamp) || 'Baru saja'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Draft Post Preview Modal */}
      <PostPreviewModal
        isOpen={showDraftPreview}
        isDraft
        isPublishingDraft={isPublishingPost}
        post={{
          authorUid: user?.uid,
          authorName:
            userData?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Kader',
          authorPhoto: userData?.photoURL || user?.photoURL || '',
          authorInstitution: normalizeAuthorInstitution(userData, role),
          isVerified: isAdmin || role === 'PC',
          title: postTitle.trim() || undefined,
          content: postContent.trim(),
          threadParts: cleanThreadPartsForSave,
          tags: extractedTags,
          quotedPost: quotingPost,
          mediaUrl: postMediaPreview || undefined,
          mediaType: postMediaPreview ? 'image' : undefined,
          category: postCategory,
          subGenre:
            (postCategory === 'Cerpen' || postCategory === 'Puisi') && postSubGenre
              ? postSubGenre
              : undefined,
          status:
            isAdmin && showPostSchedule && postScheduledAt && Date.parse(postScheduledAt) > Date.now()
              ? 'scheduled'
              : 'published',
          scheduledAt:
            isAdmin && showPostSchedule && postScheduledAt ? postScheduledAt : undefined,
        }}
        currentUid={user?.uid}
        onClose={() => setShowDraftPreview(false)}
        onPublishDraft={publishPostDraft}
      />

      {/* Live Pustaka & Mimbar Pelajar Reader Modal */}
      <PostPreviewModal
        isOpen={Boolean(activePreviewPost)}
        post={activePreviewPost}
        currentUid={user?.uid}
        onClose={() => setPreviewPostId(null)}
        onLike={activePreviewPost ? () => handleToggleLike(activePreviewPost) : undefined}
        onFavorite={
          activePreviewPost ? () => handleTogglePostFavorite(activePreviewPost) : undefined
        }
        onQuote={activePreviewPost ? () => handleStartQuote(activePreviewPost) : undefined}
        onShare={
          activePreviewPost
            ? async () => {
                const ok = await copyToClipboard(
                  `${activePreviewPost.title ? `${activePreviewPost.title} — ` : ''}${activePreviewPost.authorName}: ${activePreviewPost.content}\n${window.location.href}`
                );
                showToast(
                  ok ? 'Teks karya dan tautan disalin.' : 'Gagal menyalin tautan.',
                  ok ? 'info' : 'error'
                );
              }
            : undefined
        }
      />

      {/* Favorite File Preview Modal */}
      {previewFavorite?.fileUrl && (
        <FilePreviewModal
          isOpen={Boolean(previewFavorite)}
          onClose={() => setPreviewFavorite(null)}
          fileUrl={previewFavorite.fileUrl}
          fileName={previewFavorite.fileName}
          fileType={previewFavorite.fileType}
          title={previewFavorite.title}
          subtitle={previewFavorite.subtitle}
        />
      )}

      {/* Favorite Detail Modal */}
      {detailFavorite && (
        <div className="fixed inset-0 z-[840] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 mb-1">
                  <Star size={12} className="fill-amber-500" />
                  <span>Item Berbintang</span>
                </p>
                <h3 className="text-base font-bold text-[var(--text-main)] leading-snug">
                  {detailFavorite.title}
                </h3>
                {detailFavorite.subtitle && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {detailFavorite.subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailFavorite(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                aria-label="Tutup detail favorit"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Klik <strong>Buka di Halaman Asli</strong> untuk membaca, mengedit, atau mengunduh dokumen ini langsung pada menu aslinya.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setDetailFavorite(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Tutup
              </button>
              <Link
                to={resolveFavoriteOpenRoute(detailFavorite)}
                onClick={() => setDetailFavorite(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <span>Buka di Halaman Asli</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Beranda;
