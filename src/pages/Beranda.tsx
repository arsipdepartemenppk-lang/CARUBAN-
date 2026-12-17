import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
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
  Image as ImageIcon,
  Loader2,
  MapPin,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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
import { PostCard } from '../components/PostCard';
import { PostPreviewModal } from '../components/PostPreviewModal';
import StoryEditor from '../components/StoryEditor';
import StoryViewerModal from '../components/StoryViewerModal';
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
  filterActiveStories,
  filterVisiblePosts,
  getUpcomingAgendas,
  POST_CATEGORIES,
  toggleUidInArray,
  type InternalPostItem,
  type PostCategory,
  type StoryItem,
} from '../utils/berandaFeedUtils';

interface AgendaPreviewItem {
  id: string;
  title: string;
  date?: string;
  time?: string;
  location?: string;
  status?: string;
}

const StoryThumbnailCard: React.FC<{ story: StoryItem; onClick: () => void }> = ({
  story,
  onClick,
}) => {
  const [broken, setBroken] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="relative w-20 h-28 rounded-2xl overflow-hidden shrink-0 group cursor-pointer border border-[var(--border-main)] ring-2 ring-emerald-500/70 bg-zinc-900 text-left"
    >
      {broken || !story.mediaUrl ? (
        <div className="w-full h-full bg-gradient-to-br from-emerald-900 via-teal-900 to-zinc-950 flex items-center justify-center text-lg font-bold text-white/80">
          {story.authorName?.charAt(0).toUpperCase() || 'K'}
        </div>
      ) : story.mediaType === 'video' ? (
        <video
          src={`${story.mediaUrl}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          onError={() => setBroken(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
        />
      ) : (
        <img
          src={story.mediaUrl}
          alt={`Story ${story.authorName}`}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/30 pointer-events-none" />
      <div className="absolute top-1.5 left-1.5 w-6 h-6 rounded-lg bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center overflow-hidden border border-white/40">
        {story.authorPhoto ? (
          <img
            src={story.authorPhoto}
            alt={story.authorName}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          story.authorName?.charAt(0).toUpperCase() || 'K'
        )}
      </div>
      {story.status === 'scheduled' && (
        <span
          title="Terjadwal"
          className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-amber-500/90 text-white flex items-center justify-center"
        >
          <Clock size={11} />
        </span>
      )}
      <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-semibold text-white truncate">
        {story.authorName?.split(' ')[0] || 'Kader'}
      </span>
    </button>
  );
};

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
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [posts, setPosts] = useState<InternalPostItem[]>([]);

  const [nextPrayer, setNextPrayer] = useState({ name: 'Dzuhur', time: '11:52' });
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Story upload & viewer state
  const storyInputRef = useRef<HTMLInputElement>(null);
  const [storyDraftFile, setStoryDraftFile] = useState<File | null>(null);
  const [storyDraftType, setStoryDraftType] = useState<'image' | 'video'>('image');
  const [viewerStoryIndex, setViewerStoryIndex] = useState<number | null>(null);

  // Feed composer & filter state
  const postImageInputRef = useRef<HTMLInputElement>(null);
  const [postContent, setPostContent] = useState('');
  const [postCategory, setPostCategory] = useState<PostCategory>('Informasi');
  const [postMediaFile, setPostMediaFile] = useState<File | null>(null);
  const [postMediaPreview, setPostMediaPreview] = useState<string>('');
  const [showPostSchedule, setShowPostSchedule] = useState(false);
  const [postScheduledAt, setPostScheduledAt] = useState('');
  const [isPublishingPost, setIsPublishingPost] = useState(false);
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<string>('Semua');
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

    const unsubStories = onSnapshot(
      query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(40)),
      (s) => setStories(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoryItem, 'id'>) }))),
      (err) => console.warn('Stories listener error:', err)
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
      setPosts(merged.slice(0, 50));
    };

    const unsubPostListeners: (() => void)[] = [];
    if (isAdminOrDeveloper(role)) {
      unsubPostListeners.push(
        onSnapshot(
          query(collection(db, 'internal_posts'), orderBy('createdAt', 'desc'), limit(50)),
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
            limit(50)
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
            limit(20)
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
      unsubStories();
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

  const activeStories = useMemo(
    () => filterActiveStories(stories, user?.uid, isAdmin),
    [stories, user?.uid, isAdmin]
  );

  const visiblePosts = useMemo(
    () =>
      filterVisiblePosts(posts, {
        category: feedCategoryFilter,
        currentUid: user?.uid,
        isAdmin,
      }),
    [posts, feedCategoryFilter, user?.uid, isAdmin]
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

  const handleStoryFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type.startsWith('video/')) {
      setStoryDraftType('video');
      setStoryDraftFile(file);
    } else if (file.type.startsWith('image/')) {
      setStoryDraftType('image');
      setStoryDraftFile(file);
    } else {
      showToast('Gunakan foto (JPG/PNG/WEBP) atau video pendek untuk Story.', 'error');
    }
  };

  const handleShareStory = async (
    file: File,
    type: 'image' | 'video',
    music?: { title: string; artist: string; previewUrl: string },
    scheduledAt?: string
  ) => {
    if (!user) return;
    try {
      const uploaded = await uploadDocumentFile(file, 'stories', user.uid);
      const publishBaseMs =
        scheduledAt && isAdmin && Number.isFinite(Date.parse(scheduledAt))
          ? Date.parse(scheduledAt)
          : Date.now();
      const isScheduledFuture = Boolean(scheduledAt && isAdmin && publishBaseMs > Date.now());

      await addDoc(collection(db, 'stories'), {
        authorUid: user.uid,
        authorName:
          userData?.displayName || user.displayName || user.email?.split('@')[0] || 'Kader',
        authorPhoto: userData?.photoURL || user.photoURL || '',
        authorRole: role || 'Anggota',
        mediaUrl: uploaded.url,
        mediaType: type,
        ...(music ? { music } : {}),
        status: isScheduledFuture ? 'scheduled' : 'published',
        ...(isScheduledFuture ? { scheduledAt: new Date(publishBaseMs).toISOString() } : {}),
        createdAt: new Date().toISOString(),
        expiresAt: new Date(publishBaseMs + 24 * 60 * 60 * 1000).toISOString(),
      });
      showToast(
        isScheduledFuture ? 'Story dijadwalkan untuk tayang otomatis.' : 'Story 24 jam berhasil dibagikan!',
        'success'
      );
    } catch (err: any) {
      console.error('Failed to publish story:', err);
      showToast(err?.message || 'Gagal mengunggah story.', 'error');
      throw err;
    }
  };

  const handleDeleteStory = async (story: StoryItem) => {
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      showToast('Story dihapus.', 'info');
    } catch (err) {
      console.error('Delete story failed:', err);
      showToast('Gagal menghapus story.', 'error');
    }
  };

  const handleSelectPostPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file foto (JPG, PNG, WEBP) untuk lampiran kiriman.', 'error');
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

  const publishPostDraft = async () => {
    if (!user || isPublishingPost) return;
    const cleanText = postContent.trim();
    if (!cleanText && !postMediaFile) {
      showToast('Tulis pesan atau lampirkan foto sebelum mempublikasikan.', 'error');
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

      await addDoc(collection(db, 'internal_posts'), {
        authorUid: user.uid,
        authorName:
          userData?.displayName || user.displayName || user.email?.split('@')[0] || 'Kader',
        authorPhoto: userData?.photoURL || user.photoURL || '',
        isVerified: isAdmin || role === 'PC',
        content: cleanText,
        ...(mediaUrl ? { mediaUrl, mediaType } : {}),
        category: postCategory,
        likes: [],
        favorites: [],
        comments: [],
        status: isScheduledFuture ? 'scheduled' : 'published',
        ...(isScheduledFuture ? { scheduledAt: new Date(schedMs).toISOString() } : {}),
        createdAt: new Date().toISOString(),
      });

      setPostContent('');
      clearPostMedia();
      setShowPostSchedule(false);
      setPostScheduledAt('');
      showToast(
        isScheduledFuture
          ? 'Kiriman dijadwalkan untuk tayang otomatis.'
          : 'Kiriman berhasil dipublikasikan ke linimasa.',
        'success'
      );
    } catch (err: any) {
      console.error('Create post error:', err);
      showToast(err?.message || 'Gagal mempublikasikan kiriman.', 'error');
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
      showToast('Gagal memperbarui suka kiriman.', 'error');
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
        nextFavs.includes(user.uid) ? 'Kiriman ditandai bintang.' : 'Bintang kiriman dilepas.',
        'info'
      );
    } catch (err) {
      console.error('Post favorite error:', err);
      showToast('Gagal memperbarui tanda bintang kiriman.', 'error');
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

  const handleEditPost = async (postId: string, newContent: string) => {
    const clean = newContent.trim();
    if (!clean) return;
    await updateDoc(doc(db, 'internal_posts', postId), {
      content: clean,
      updatedAt: new Date().toISOString(),
    });
    showToast('Kiriman berhasil diperbarui.', 'success');
  };

  const handleUpdatePostCategory = async (postId: string, category: string) => {
    await updateDoc(doc(db, 'internal_posts', postId), { category });
    showToast('Kategori kiriman diperbarui.', 'info');
  };

  const handleDeletePost = async (postId: string) => {
    await deleteDoc(doc(db, 'internal_posts', postId));
    showToast('Kiriman dihapus dari linimasa.', 'info');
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
              Ringkasan organisasi, akses cepat dokumen berbintang, stories 24 jam, dan linimasa kader.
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
        {/* Left: Stories 24h + Composer + Internal Timeline */}
        <div className="lg:col-span-8 space-y-5">
          {/* Stories 24 Jam Strip */}
          <section className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-bold text-[var(--text-main)]">Stories Kader</h2>
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {activeStories.length} aktif 24 jam
                </span>
              </div>
              {activeStories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewerStoryIndex(0)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                >
                  <Play size={12} />
                  <span>Pratinjau</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => storyInputRef.current?.click()}
                className="w-20 h-28 rounded-2xl border-2 border-dashed border-emerald-500/60 bg-emerald-500/5 hover:bg-emerald-500/15 flex flex-col items-center justify-center gap-2 px-2 shrink-0 group cursor-pointer transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <Plus size={18} />
                </div>
                <span className="text-[11px] font-semibold text-[var(--text-main)] text-center leading-tight">
                  Buat Story
                </span>
              </button>
              <input
                ref={storyInputRef}
                type="file"
                accept="image/*,video/*"
                onChange={handleStoryFilePicked}
                className="hidden"
              />

              {activeStories.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] pl-1">
                  Belum ada story aktif dalam 24 jam terakhir. Bagikan foto atau video kegiatan terbaru.
                </p>
              ) : (
                activeStories.map((story, idx) => (
                  <StoryThumbnailCard
                    key={story.id}
                    story={story}
                    onClick={() => setViewerStoryIndex(idx)}
                  />
                ))
              )}
            </div>
          </section>

          {/* Feed Composer */}
          <form
            onSubmit={handleCreatePost}
            className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 space-y-3"
          >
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
              <textarea
                rows={2}
                value={postContent}
                onChange={(e) => setPostContent(e.target.value)}
                placeholder="Bagikan pengumuman, laporan kegiatan, atau diskusi kader..."
                className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600 resize-y"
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => postImageInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                >
                  <ImageIcon size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Foto</span>
                </button>
                <input
                  ref={postImageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectPostPhoto}
                  className="hidden"
                />

                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value as PostCategory)}
                  className="rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
                >
                  {POST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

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
                  disabled={!postContent.trim() && !postMediaFile}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/50 disabled:opacity-45 text-[var(--text-main)] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Eye size={14} />
                  <span>Pratinjau</span>
                </button>
                <button
                  type="submit"
                  disabled={isPublishingPost || (!postContent.trim() && !postMediaFile)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isPublishingPost ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                  <span>{isPublishingPost ? 'Mengirim...' : 'Publikasikan'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Feed Filter + Timeline */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)]">Linimasa Organisasi</h2>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-x-auto">
                {[
                  'Semua',
                  ...POST_CATEGORIES,
                  ...(hasScheduledPosts ? ['Terjadwal'] : []),
                ].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFeedCategoryFilter(cat)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                      feedCategoryFilter === cat
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {visiblePosts.length === 0 ? (
              <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-10 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[var(--text-main)]">
                  Belum ada kiriman di kategori ini
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Gunakan kolom komposer di atas untuk membagikan kabar kegiatan atau pengumuman kader.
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
                    onEdit={(content) => handleEditPost(post.id, content)}
                    onUpdateCategory={(cat) => handleUpdatePostCategory(post.id, cat)}
                    onPreview={() => setPreviewPostId(post.id)}
                    onDelete={() => handleDeletePost(post.id)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Item Berbintang, Agenda Mendatang, Aktivitas Terkini */}
        <aside className="lg:col-span-4 space-y-5">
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

      {/* Story Editor Modal */}
      {storyDraftFile && (
        <StoryEditor
          file={storyDraftFile}
          type={storyDraftType}
          authorName={
            userData?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Kader'
          }
          authorPhoto={userData?.photoURL || user?.photoURL || ''}
          isAdmin={isAdmin}
          onShare={handleShareStory}
          onClose={() => setStoryDraftFile(null)}
        />
      )}

      {/* Story 24h Viewer Modal */}
      {viewerStoryIndex !== null && activeStories.length > 0 && (
        <StoryViewerModal
          stories={activeStories}
          initialIndex={viewerStoryIndex}
          currentUid={user?.uid}
          isAdmin={isAdmin}
          onClose={() => setViewerStoryIndex(null)}
          onDeleteStory={handleDeleteStory}
        />
      )}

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
          isVerified: isAdmin || role === 'PC',
          content: postContent.trim(),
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

      {/* Live Timeline Post Preview Modal */}
      <PostPreviewModal
        isOpen={Boolean(activePreviewPost)}
        post={activePreviewPost}
        currentUid={user?.uid}
        onClose={() => setPreviewPostId(null)}
        onLike={activePreviewPost ? () => handleToggleLike(activePreviewPost) : undefined}
        onFavorite={
          activePreviewPost ? () => handleTogglePostFavorite(activePreviewPost) : undefined
        }
        onShare={
          activePreviewPost
            ? async () => {
                const ok = await copyToClipboard(
                  `${activePreviewPost.authorName}: ${activePreviewPost.content}\n${window.location.href}`
                );
                showToast(
                  ok ? 'Teks dan tautan disalin.' : 'Gagal menyalin tautan.',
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
