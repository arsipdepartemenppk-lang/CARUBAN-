import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle,
  ChevronRight,
  Clock,
  CloudOff,
  Compass,
  Eye,
  FileText,
  Hash,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Moon,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Send,
  Star,
  Trash2,
  UserCheck,
  Users,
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

  const [nextPrayer, setNextPrayer] = useState({ name: 'Dzuhur', time: '11:52' });
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Pustaka & Mimbar Pelajar composer state
  const composerRef = useRef<HTMLFormElement>(null);
  const postImageInputRef = useRef<HTMLInputElement>(null);
  const openedReadIdsRef = useRef<Set<string>>(new Set());

  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState('');
  const [postCategory, setPostCategory] = useState<PostCategory>('Artikel');
  const [postTagsInput, setPostTagsInput] = useState('');
  const [threadParts, setThreadParts] = useState<string[]>([]);
  const [quotingPost, setQuotingPost] = useState<QuotedPostSnapshot | null>(null);
  const [postMediaFile, setPostMediaFile] = useState<File | null>(null);
  const [postMediaPreview, setPostMediaPreview] = useState<string>('');
  const [showPostSchedule, setShowPostSchedule] = useState(false);
  const [postScheduledAt, setPostScheduledAt] = useState('');
  const [isPublishingPost, setIsPublishingPost] = useState(false);

  // Search, sort, category, and author filter state
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<PostSortMode>('terbaru');
  const [authorUidFilter, setAuthorUidFilter] = useState<string | null>(null);
  const [previewPostId, setPreviewPostId] = useState<string | null>(null);
  const [showDraftPreview, setShowDraftPreview] = useState(false);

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

  const visiblePosts = useMemo(
    () =>
      filterAndSortScholarPosts(posts, {
        category: feedCategoryFilter,
        search: searchQuery,
        sort: sortMode,
        authorUidFilter,
        currentUid: user?.uid,
        isAdmin,
      }),
    [posts, feedCategoryFilter, searchQuery, sortMode, authorUidFilter, user?.uid, isAdmin]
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
    () => (previewPostId ? posts.find((p) => p.id === previewPostId) || null : null),
    [posts, previewPostId]
  );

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
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file foto (JPG, PNG, WEBP) untuk lampiran karya.', 'error');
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
      excerpt: buildExcerpt(post, 180),
    };
    setQuotingPost(snapshot);
    setPostCategory('Tanggapan');
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(`Mengutip karya ${post.authorName}. Tulis tanggapan Anda.`, 'info');
  };

  const handleOpenPostPreview = (postId: string) => {
    const target = posts.find((p) => p.id === postId);
    if (!target) {
      showToast('Karya yang dirujuk tidak ditemukan di linimasa saat ini.', 'info');
      return;
    }
    setPreviewPostId(postId);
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
        likes: [],
        favorites: [],
        comments: [],
        citationCount: 0,
        readCount: 0,
        status: isScheduledFuture ? 'scheduled' : 'published',
        ...(isScheduledFuture ? { scheduledAt: new Date(schedMs).toISOString() } : {}),
        createdAt: new Date().toISOString(),
      });

      if (quotingPost?.id && !isScheduledFuture) {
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

  const statCards = [
    {
      title: 'Anggota Terdata',
      count: stats.members,
      subtitle: 'Database kader terenkripsi',
      icon: Users,
      accent: 'text-emerald-700 dark:text-emerald-400',
      link: '/anggota',
      visible: true,
    },
    {
      title: 'Lembaga Master PK',
      count: stats.pks,
      subtitle: 'Sekolah & pesantren',
      icon: Building2,
      accent: 'text-teal-700 dark:text-teal-400',
      link: '/master-pk',
      visible: true,
    },
    {
      title: 'Agenda Mendatang',
      count: upcomingAgendas.length,
      subtitle: upcomingAgendas[0]?.title || 'Jadwal organisasi',
      icon: Calendar,
      accent: 'text-sky-700 dark:text-sky-400',
      link: '/agenda',
      visible: true,
    },
    isPROrAbove(role)
      ? {
          title: 'Surat Aktif',
          count: totalLetters,
          subtitle: `${stats.suratMasuk} masuk · ${stats.suratKeluar} keluar`,
          icon: FileText,
          accent: 'text-amber-700 dark:text-amber-400',
          link: '/surat-masuk',
          visible: true,
        }
      : {
          title: 'Visitasi & Zona',
          count: stats.visitasis,
          subtitle: 'Peta & presensi wilayah',
          icon: Compass,
          accent: 'text-amber-700 dark:text-amber-400',
          link: isPKOrAbove(role) ? '/visitasi' : '/maps',
          visible: true,
        },
  ].filter((c) => c.visible);

  const quickActions = [
    { label: 'Presensi QR', icon: CheckCircle, path: '/presensi', visible: true },
    { label: 'Agenda', icon: Calendar, path: '/agenda', visible: true },
    { label: 'Peta Zona', icon: MapPin, path: '/maps', visible: true },
    { label: 'Template Surat', icon: FileText, path: '/templates', visible: isPROrAbove(role) },
    { label: 'Data Visitasi', icon: Compass, path: '/visitasi', visible: isPKOrAbove(role) },
    { label: "Al-Qur'an", icon: BookOpen, path: '/alquran', visible: true },
    { label: 'Amaliah NU', icon: Moon, path: '/amaliah', visible: true },
    { label: 'Perpustakaan AI', icon: BookOpen, path: '/perpustakaan', visible: true },
    {
      label: isAdmin ? 'Registrasi Anggota' : 'Data Anggota',
      icon: Users,
      path: '/anggota',
      visible: true,
    },
  ].filter((a) => a.visible);

  const filterCategories = [
    'Semua',
    ...POST_CATEGORIES,
    'Tersimpan',
    ...(hasScheduledPosts ? ['Terjadwal'] : []),
  ];

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Compact Hero Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-950 via-teal-950 to-slate-950 border border-emerald-500/20 p-5 md:p-6 text-white">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-xs font-semibold text-emerald-300">
              PC IPNU · IPPNU Kabupaten Cirebon
            </p>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
              Selamat Datang,{' '}
              {userData?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Kader'}
            </h1>
            <p className="text-xs text-white/75">
              Pustaka &amp; Mimbar Pelajar — ruang literasi puisi, pantun, artikel, esai, tanggapan, dan utas kader Cirebon.
            </p>
          </div>

          <div className="bg-white/5 backdrop-blur-md border border-white/10 px-4 py-3 rounded-xl md:w-60 shrink-0 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                <Clock size={13} /> Sholat Berikutnya
              </span>
              <span className="text-white/75">Cirebon</span>
            </div>
            <p className="text-xl font-bold tabular-nums text-white">{nextPrayer.time} WIB</p>
            <p className="text-xs text-white/70">Waktu {nextPrayer.name}</p>
          </div>
        </div>
      </div>

      {/* Offline Sync Queue Banner */}
      {pendingSyncCount > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <CloudOff size={18} />
            </div>
            <div>
              <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                Antrean Sinkronisasi Offline
              </p>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {pendingSyncCount} perubahan lokal siap dikirim ke server
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing || !isOnline}
            className={cn(
              'px-4 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer',
              isOnline
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-[var(--bg-card)] text-[var(--text-muted)] cursor-not-allowed'
            )}
          >
            <RefreshCw size={14} className={cn(isSyncing && 'animate-spin')} />
            <span>{isSyncing ? 'Menyinkronkan...' : 'Sinkronkan'}</span>
          </button>
        </motion.div>
      )}

      {/* Live Summary Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.title}
              to={card.link}
              className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/50 transition-colors group flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-muted)]">{card.title}</span>
                <Icon size={16} className={card.accent} />
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums text-[var(--text-main)]">
                  {card.count}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                  {card.subtitle}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Unified Quick Actions Strip */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold text-[var(--text-muted)] px-0.5">Akses Cepat</h2>
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.path + action.label}
                to={action.path}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] transition-colors whitespace-nowrap shrink-0"
              >
                <Icon size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{action.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Pustaka & Mimbar Pelajar Composer + Search + Feed */}
        <div className="lg:col-span-8 space-y-5">
          {/* Pustaka & Mimbar Pelajar Composer */}
          <form
            ref={composerRef}
            onSubmit={handleCreatePost}
            className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-main)]">
                  Tulis di Mimbar Pelajar
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Puisi, pantun, artikel, esai, resensi, atau tanggapan berutas dari {normalizeAuthorInstitution(userData, role)}.
                </p>
              </div>
              <select
                value={postCategory}
                onChange={(e) => setPostCategory(e.target.value as PostCategory)}
                aria-label="Jenis karya tulis"
                className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-1.5 text-xs font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
              >
                {POST_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Active Quote Banner */}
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

            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0">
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
              <div className="flex-1 space-y-2.5 min-w-0">
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  maxLength={200}
                  placeholder={`Judul ${postCategory.toLowerCase()} (opsional, dianjurkan untuk arsip Pustaka)...`}
                  className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3.5 py-2 text-sm font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
                <textarea
                  rows={postCategory === 'Puisi' || postCategory === 'Pantun' ? 4 : 3}
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  placeholder={CATEGORY_PLACEHOLDERS[postCategory]}
                  className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600 resize-y"
                />
              </div>
            </div>

            {/* Thread Continuation Parts */}
            {threadParts.length > 0 && (
              <div className="space-y-2 pl-0 sm:pl-13">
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
                      placeholder={`Lanjutkan gagasan atau bait ke-${idx + 2}...`}
                      className="w-full rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] p-2.5 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600 resize-y"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Topics / Tags Input */}
            <div className="flex items-center gap-2 pl-0 sm:pl-13">
              <Hash size={14} className="text-[var(--text-muted)] shrink-0" />
              <input
                type="text"
                value={postTagsInput}
                onChange={(e) => setPostTagsInput(e.target.value)}
                placeholder="Topik / Tagar (pisahkan spasi atau koma, misal: #Aswaja #SastraPelajar #Makesta)"
                className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-1.5 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
              />
            </div>

            {postMediaPreview && (
              <div className="relative rounded-xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-app)] max-h-64 flex justify-center">
                <img
                  src={postMediaPreview}
                  alt="Pratinjau lampiran"
                  className="max-h-64 w-auto object-contain"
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

          {/* Indeks & Pencarian Pustaka Pelajar (Google Scholar Bar) */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul karya, puisi, penulis, komisariat, atau #topik..."
                  className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] pl-9 pr-8 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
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
                  className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-2 text-xs font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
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
                        : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/45'
                    )}
                  >
                    <UserCheck size={14} />
                    <span>Karya Saya</span>
                  </button>
                )}
              </div>
            </div>

            {/* Category Tabs */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] overflow-x-auto">
              {filterCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFeedCategoryFilter(cat)}
                  className={cn(
                    'px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer shrink-0',
                    feedCategoryFilter === cat
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Selected Author Filter Banner */}
            {authorUidFilter && activeAuthorSummary && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)] text-xs">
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
                    {activeAuthorSummary.worksCount} karya · {activeAuthorSummary.citationsCount} sitasi · {activeAuthorSummary.readsCount} dibaca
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
          </section>

          {/* Feed Stream */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h2 className="text-sm font-bold text-[var(--text-main)]">
                Pustaka &amp; Mimbar Pelajar
              </h2>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {visiblePosts.length} karya ditampilkan
              </span>
            </div>

            {visiblePosts.length === 0 ? (
              <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-10 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[var(--text-main)]">
                  Belum ada karya yang cocok dengan filter ini
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Tulis puisi, pantun, esai, atau tanggapan baru lewat mimbar di atas, atau ubah kata kunci pencarian.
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

        {/* Right: Indeks Penulis Scholar, Item Berbintang, Agenda Mendatang, Aktivitas Terkini */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Indeks Penulis & Karya Pelajar (Google Scholar Summary) */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
                <Award size={15} className="text-emerald-600 dark:text-emerald-400" />
                <span>Indeks Penulis Kader</span>
              </h2>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                Top {topAuthors.length}
              </span>
            </div>

            {activeAuthorSummary && !authorUidFilter && (
              <div className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-main)] truncate">
                    Portofolio Anda
                  </span>
                  <button
                    type="button"
                    onClick={() => user?.uid && setAuthorUidFilter(user.uid)}
                    className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                  >
                    Filter karya
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div>
                    <p className="text-sm font-bold tabular-nums text-[var(--text-main)]">
                      {activeAuthorSummary.worksCount}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Karya</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold tabular-nums text-[var(--text-main)]">
                      {activeAuthorSummary.citationsCount}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Sitasi</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold tabular-nums text-[var(--text-main)]">
                      {activeAuthorSummary.readsCount}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Dibaca</p>
                  </div>
                </div>
              </div>
            )}

            {topAuthors.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Belum ada indeks penulis tercatat. Terbitkan karya pertama untuk masuk daftar indeks pustaka.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-main)]">
                {topAuthors.map((author) => (
                  <button
                    key={author.uid}
                    type="button"
                    onClick={() =>
                      setAuthorUidFilter((prev) => (prev === author.uid ? null : author.uid))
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
          </section>

          {/* Panel Item Berbintang (Akses Langsung) */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
                <Star size={15} className="text-amber-500 fill-amber-500" />
                <span>Item Berbintang</span>
              </h2>
              <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                {favorites.length}
              </span>
            </div>

            {favorites.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Tandai bintang pada Surat Masuk, Surat Keluar, Template Surat, atau Buku Perpustakaan agar langsung terbuka dari sini.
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
          </section>

          {/* Agenda Mendatang */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
                <Calendar size={15} className="text-sky-600 dark:text-sky-400" />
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

          {/* Aktivitas Terkini */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <h2 className="text-sm font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
              <Activity size={15} className="text-emerald-600 dark:text-emerald-400" />
              <span>Aktivitas Terkini</span>
            </h2>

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
