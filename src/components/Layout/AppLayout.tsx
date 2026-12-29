import React, { Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation, useOutlet } from 'react-router-dom';
import { 
  Home, Users, FileText, Map as MapIcon, LayoutDashboard, 
  Menu, X, Calendar, Book, 
  GraduationCap, FileCheck, Database, ShieldCheck, LogOut, Settings,
  Compass, Search, Bell, Trophy, BookOpenText, BookOpen,
  ChevronDown, QrCode, FolderKanban, Heart, Store, Share2,
  Building2, IdCard, ClipboardList, Wallet, FileSpreadsheet
} from 'lucide-react';
import { useFirebase } from '../FirebaseProvider';
import { useTheme } from '../ThemeProvider';
import { auth, db } from '../../firebase';
import { collection, query, where, getDocs, writeBatch, Timestamp, orderBy, limit } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils';
import { Notifications } from '../Notifications';
import { GlobalSearch } from '../GlobalSearch';
import { Logo } from '../Logo';
import OnboardingTour from '../OnboardingTour';
import { CORE_RULES_SECTIONS } from '../../constants/coreRules';
import { NetworkSyncStatus } from '../NetworkSyncStatus';
import { GlobalQRScannerModal } from '../GlobalQRScannerModal';
import { PasswordRotationReminder } from '../PasswordRotationReminder';
import { useNotifications } from '../NotificationProvider';
import { isWithinQuietHours } from '../../utils/adminNotificationService';
import { isPermanentAdminDeveloperEmail, NON_USER_ROLES } from '../../utils/rbac';
import { AppHeritageBackdrop } from '../AppHeritageBackdrop';
import { isOfflineGeneralRoute, loadOfflineUserSummary } from '../../utils/offlineAccess';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { WorkspaceSwitcher } from '../workspace/WorkspaceSwitcher';
import { BiometricLockOverlay } from '../auth/BiometricLockOverlay';

interface NavSubItem {
  name: string;
  description?: string;
  icon: React.ElementType;
  path: string;
  color?: string;
  external?: boolean;
  roles?: string[];
}

interface NavItem {
  name: string;
  icon: React.ElementType;
  path: string;
  color?: string;
  roles?: string[];
  external?: boolean;
  subItems?: NavSubItem[];
}

const AnimatedPageOutlet: React.FC = () => {
  const location = useLocation();
  const outlet = useOutlet();
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      key={location.pathname}
      initial={shouldReduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.14,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      <Suspense fallback={null}>{outlet}</Suspense>
    </motion.div>
  );
};

export default function AppLayout() {
  const { user, userData, loading, authReady, role } = useFirebase();
  const { setTheme, resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isGlobalQRScannerOpen, setIsGlobalQRScannerOpen] = useState(false);
  const { unreadCount, quietActive, preferences } = useNotifications();
  const [expandedMenus, setExpandedMenus] = useState<string[]>([]);
  const [isFooterMenuOpen, setIsFooterMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const {
    capability: workspaceCapability,
    availableWorkspaces: workspaceAvailableWorkspaces,
    canPublishSk,
  } = useWorkspace();

  useEffect(() => {
    let cancelled = false;
    let syncQueueModule: typeof import('../../services/syncQueue')['syncQueue'] | null = null;
    const checkSync = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        if (!syncQueueModule) {
          const mod = await import('../../services/syncQueue');
          syncQueueModule = mod.syncQueue;
        }
        const q = await syncQueueModule.getQueue();
        if (!cancelled) setPendingSyncCount(q.length);
      } catch (err) {
        console.warn('Sync check failed:', err);
      }
    };
    const interval = setInterval(checkSync, 20000);
    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        void checkSync();
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    void checkSync();
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const canAccessWithoutAuth = isOfflineGeneralRoute(location.pathname);
  const offlineSummary = React.useMemo(() => (!user ? loadOfflineUserSummary() : null), [user]);
  const effectiveRole = role || offlineSummary?.role || null;
  const effectiveUserData = userData || offlineSummary;

  useEffect(() => {
    if (authReady && !loading && !user && isOnline && !canAccessWithoutAuth) {
      navigate('/login');
    }
  }, [authReady, user, loading, navigate, isOnline, canAccessWithoutAuth]);

  useEffect(() => {
    const handleNotifNavigate = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail?.link && typeof detail.link === 'string' && detail.link.startsWith('/')) {
        setIsNotificationsOpen(false);
        navigate(detail.link);
      }
    };
    window.addEventListener('app-navigate-notification', handleNotifNavigate);
    return () => window.removeEventListener('app-navigate-notification', handleNotifNavigate);
  }, [navigate]);

  // Scheduled Content Worker (Client-Side for Admins & Developers)
  const currentUserUid = user?.uid ?? null;
  useEffect(() => {
    if (currentUserUid && (role === 'admin' || role === 'developer')) {
      const interval = setInterval(async () => {
        if (document.visibilityState === 'hidden' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return;
        }
        try {
          const firestoreNow = Timestamp.now();
          
          // 2. Scheduled Posts (bounded with composite index status + scheduledAt)
          const postsRef = collection(db, 'internal_posts');
          const postQ = query(
            postsRef,
            where('status', '==', 'scheduled'),
            orderBy('scheduledAt', 'asc'),
            limit(50)
          );
          const postSnapshot = await getDocs(postQ);
          const nowMs = firestoreNow.toMillis();
          const dueDocs = postSnapshot.docs.filter((d) => {
            const sched = d.data()?.scheduledAt;
            if (!sched) return false;
            const ms =
              typeof sched?.toMillis === 'function'
                ? sched.toMillis()
                : typeof sched?.seconds === 'number'
                  ? sched.seconds * 1000
                  : new Date(sched).getTime();
            return Number.isFinite(ms) && ms <= nowMs;
          });
          if (dueDocs.length > 0) {
            console.log(`Processing ${dueDocs.length} scheduled posts...`);
            const batch = writeBatch(db);
            dueDocs.forEach(doc => {
              batch.update(doc.ref, {
                status: 'published',
                createdAt: firestoreNow,
                scheduledAt: null
              });
            });
            await batch.commit();
          }
        } catch (error) {
          console.warn('Scheduled Content Worker notice:', error);
        }
      }, 60000);
      return () => clearInterval(interval);
    }
  }, [currentUserUid, role]);

  // Local Notification Scheduler Checker (respects Waktu Tenang)
  const preferencesRef = React.useRef(preferences);
  preferencesRef.current = preferences;
  const hasScheduledReminders = (preferences.scheduledReminders?.length ?? 0) > 0;

  useEffect(() => {
    if (currentUserUid && hasScheduledReminders) {
      const triggeredIds = new Set<string>();
      const interval = setInterval(() => {
        if (document.visibilityState === 'hidden') return;
        const currentPrefs = preferencesRef.current;
        if (isWithinQuietHours(currentPrefs)) return;
        const now = new Date();
        (currentPrefs.scheduledReminders || []).forEach((reminder) => {
          if (triggeredIds.has(reminder.id)) return;
          const reminderDate = new Date(reminder.date);
          const diff = reminderDate.getTime() - now.getTime();

          if (diff > 0 && diff < 60000) {
            triggeredIds.add(reminder.id);
            window.dispatchEvent(
              new CustomEvent('global-toast', {
                detail: {
                  message: `Pengingat: ${reminder.title}`,
                  type: 'info',
                },
              })
            );
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                const n = new Notification(`PENGINGAT: ${reminder.title}`, {
                  body: `Agenda ${reminder.type === 'deadline' ? 'Deadline Administrasi' : 'Visitasi'} sudah tiba!`,
                  icon: '/pwa-192x192.png',
                });
                n.onclick = () => {
                  window.focus();
                  n.close();
                  navigate(reminder.type === 'visit' ? '/visitasi' : '/settings');
                };
              } catch {
                // Ignore browser restrictions
              }
            }
          }
        });
      }, 30000);
      return () => clearInterval(interval);
    }
  }, [currentUserUid, hasScheduledReminders, navigate]);

  const currentTabParam = new URLSearchParams(location.search).get('tab');

  const isActive = (path: string) => {
    if (!path.includes('?')) {
      return location.pathname === path;
    }
    const [targetPath, queryStr] = path.split('?');
    if (location.pathname !== targetPath) return false;
    const targetTab = new URLSearchParams(queryStr).get('tab');
    if (targetTab) {
      return (currentTabParam || 'profil') === targetTab;
    }
    return `${location.pathname}${location.search}` === path;
  };

  const toggleMenu = (name: string) => {
    setExpandedMenus(prev => prev.includes(name) ? prev.filter(m => m !== name) : [...prev, name]);
  };

  const isParentActive = (item: NavItem) => {
    if (isActive(item.path)) return true;
    return item.subItems?.some(sub => isActive(sub.path));
  };

  const isCoreRules = location.pathname === '/core-rules';

  const ALL_ROLES = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR', 'Pengurus', 'Anggota', 'user'];
  const MANAGEMENT_ROLES = ['admin', 'developer', 'PC', 'PAC', 'PK'];
  const ADMINISTRATION_ROLES = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'];
  const PIMPINAN_ROLES = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR', 'Pengurus'];
  const ADMIN_ROLES = ['admin', 'developer'];

  const canSeeRuangKerja =
    ADMIN_ROLES.includes(effectiveRole || '') ||
    canPublishSk ||
    workspaceAvailableWorkspaces.length > 0;

  const canViewKoorzonCockpitInNav =
    ADMIN_ROLES.includes(effectiveRole || '') ||
    workspaceCapability.canAccessKoorzonCockpit ||
    workspaceCapability.isKoorzon ||
    workspaceAvailableWorkspaces.some((opt) => Boolean(opt.membership?.is_koorzon));

  const sideNavItems: NavItem[] = [
    { 
      name: 'Layanan & Ibadah', 
      icon: Book, 
      path: '/layanan', 
      roles: ALL_ROLES,
      subItems: [
        { name: 'Al-Quran', icon: BookOpen, path: '/alquran' },
        { name: 'Amaliah', icon: Book, path: '/amaliah' },
        { name: 'Perpustakaan Digital', icon: Search, path: '/perpustakaan' },
        { name: 'Kaderisasi', icon: GraduationCap, path: '/kaderisasi', roles: NON_USER_ROLES },
        { name: 'Beasiswa', icon: FileCheck, path: '/beasiswa' },
        { name: 'Marketplace Pimpinan', icon: Store, path: '/marketplace' }
      ] as NavSubItem[]
    },
    { 
      name: 'Administrasi', 
      icon: FileText, 
      path: '/administrasi', 
      roles: ALL_ROLES,
      subItems: [
        { name: 'Agenda', icon: Calendar, path: '/agenda', roles: ALL_ROLES },
        { name: 'Presensi QR', icon: QrCode, path: '/presensi', roles: ALL_ROLES },
        { name: 'Template Surat', icon: FileText, path: '/templates', roles: ADMINISTRATION_ROLES },
        { name: 'Surat Masuk', icon: FileText, path: '/surat-masuk', roles: ADMINISTRATION_ROLES },
        { name: 'Surat Keluar', icon: FileText, path: '/surat-keluar', roles: ADMINISTRATION_ROLES },
      ] as NavSubItem[]
    },
    { 
      name: 'Manajemen & Core', 
      icon: LayoutDashboard, 
      path: '/manajemen', 
      roles: PIMPINAN_ROLES,
      subItems: [
        { name: 'Modul CORE', icon: LayoutDashboard, path: '/core', roles: MANAGEMENT_ROLES },
        { name: 'Tata Aturan CORE', icon: BookOpenText, path: '/core-rules', roles: ALL_ROLES },
        { name: 'Leaderboard CORE', icon: Trophy, path: '/leaderboard', roles: ALL_ROLES },
        { name: 'Database Pimpinan', icon: BookOpen, path: '/database-pimpinan', roles: PIMPINAN_ROLES },
        { name: 'Admin & Hak Akses', icon: ShieldCheck, path: '/admin/users', roles: ADMIN_ROLES },
      ] as NavSubItem[]
    },
    {
      name: 'Ruang Kerja Kepengurusan',
      icon: FolderKanban,
      path: '/ruang-kerja',
      roles: ALL_ROLES,
      subItems: [
        {
          name: '1. Profil & Legalitas',
          description: 'Identitas lembaga, pedoman PP, QR & masa berlaku SP',
          icon: Building2,
          path: '/ruang-kerja?tab=profil',
          roles: ALL_ROLES,
        },
        {
          name: '2. Struktur & Reshuffle',
          description: 'Susunan pengurus baku, tupoksi & riwayat SP',
          icon: Users,
          path: '/ruang-kerja?tab=struktur',
          roles: ALL_ROLES,
        },
        {
          name: '3. Data Kepengurusan & Anggota',
          description: 'Data pengurus SP, anggota & kartu identitas lengkap',
          icon: IdCard,
          path: '/ruang-kerja?tab=kepengurusan_anggota',
          roles: ALL_ROLES,
        },
        {
          name: '4. Log Kebijakan Pimpinan',
          description: 'Ketetapan forum rapat resmi & keputusan organisasi',
          icon: FileText,
          path: '/ruang-kerja?tab=kebijakan',
          roles: ALL_ROLES,
        },
        {
          name: '5. Program Kerja',
          description: 'Rencana kerja per bidang, realisasi & dokumentasi',
          icon: ClipboardList,
          path: '/ruang-kerja?tab=program',
          roles: ALL_ROLES,
        },
        {
          name: '6. Kokpit Koorzon & Wilayah',
          description: 'Khusus Koorzon, Admin & Developer — radar zona & visitasi',
          icon: Compass,
          path: '/ruang-kerja?tab=core',
          roles: ALL_ROLES,
        },
        {
          name: '7. Kesekretariatan (Sekretaris)',
          description: 'Persuratan terkunci, agenda, notulensi rapat & arsip resmi',
          icon: BookOpen,
          path: '/ruang-kerja?tab=kesekretariatan',
          roles: ALL_ROLES,
        },
        {
          name: '8. Kebendaharaan & Kas (Bendahara)',
          description: 'Buku kas umum, donasi & realisasi anggaran',
          icon: Wallet,
          path: '/ruang-kerja?tab=keuangan',
          roles: ALL_ROLES,
        },
        {
          name: '9. Kompilasi LPJ Otomatis',
          description: 'Rekapitulasi pertanggungjawaban akhir masa khidmat',
          icon: FileSpreadsheet,
          path: '/ruang-kerja?tab=lpj',
          roles: ALL_ROLES,
        },
      ] as NavSubItem[]
    },
  ].filter(item => {
    if (item.path === '/ruang-kerja') {
      return canSeeRuangKerja;
    }
    if (item.path === '/manajemen' && workspaceCapability.isWorkspaceMode) {
      return true;
    }
    return !item.roles || item.roles.includes(effectiveRole || 'user');
  })
   .map(item => ({
     ...item,
     subItems: item.subItems?.filter(sub => {
       if (sub.path === '/ruang-kerja?tab=core') {
         return canViewKoorzonCockpitInNav;
       }
       if (workspaceCapability.isWorkspaceMode) {
         if (sub.path === '/templates' && workspaceCapability.canManageLettersLockedTier) return true;
         if ((sub.path === '/surat-masuk' || sub.path === '/surat-keluar') && workspaceCapability.isWorkspaceMode) return true;
         if (sub.path === '/core' && workspaceCapability.canInputVisitasiOrCore) return true;
         if (sub.path === '/database-pimpinan') return true;
       }
       return !sub.roles || sub.roles.includes(effectiveRole || 'user');
     })
   }))
   .filter(item => !item.subItems || item.subItems.length > 0);

  const bottomNavItems: NavItem[] = [
    { name: 'Beranda', icon: Home, path: '/', roles: ALL_ROLES },
    { name: 'Anggota', icon: Users, path: '/anggota', roles: ALL_ROLES },
    { name: 'Master PK', icon: Database, path: '/master-pk', roles: ALL_ROLES },
    { name: 'Visitasi', icon: Compass, path: '/visitasi', roles: MANAGEMENT_ROLES },
    { name: 'Peta', icon: MapIcon, path: '/maps', roles: ALL_ROLES },
    { name: 'Laporan', icon: LayoutDashboard, path: '/laporan', roles: MANAGEMENT_ROLES },
  ].filter(item => {
    if (workspaceCapability.isWorkspaceMode && item.path === '/visitasi' && workspaceCapability.canInputVisitasiOrCore) {
      return true;
    }
    return !item.roles || item.roles.includes(effectiveRole || 'user');
  });

  useEffect(() => {
    const mainContent = document.getElementById('main-content');
    if (mainContent) {
      mainContent.scrollTo({ top: 0 });
    }
    const matchingParent = sideNavItems.find(
      item =>
        item.path === location.pathname ||
        item.subItems?.some(sub => sub.path.split('?')[0] === location.pathname)
    );
    if (matchingParent) {
      setExpandedMenus(prev => prev.includes(matchingParent.name) ? prev : [...prev, matchingParent.name]);
    }
  }, [location.pathname, location.search]);

  if (loading) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-app)] text-[var(--text-main)]">
      <div className="w-8 h-8 border-2 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-medium text-[var(--text-muted)]">Menyiapkan sesi Caruban Core...</p>
    </div>
  );

  if (!user && !canAccessWithoutAuth) {
    if (!isOnline) {
      return (
        <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-main)] flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-6 space-y-4 shadow-xl">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-500">Mode Offline</p>
              <h1 className="text-xl font-bold">Menu Umum Tetap Dapat Diakses Offline</h1>
              <p className="text-xs text-[var(--text-muted)]">
                Perangkat sedang tidak terhubung ke internet sehingga halaman login dan sinkronisasi akun belum tersedia. Anda tetap dapat membuka menu umum berikut secara offline:
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Al-Qur\'an Digital', to: '/alquran' },
                { label: 'Amaliah & Tahlil', to: '/amaliah' },
                { label: 'Perpustakaan', to: '/perpustakaan' },
                { label: 'Tata Aturan CORE', to: '/core-rules' },
                { label: 'Panduan Aplikasi', to: '/panduan' },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="px-3.5 py-2.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] transition-colors"
                >
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="pt-2 flex items-center justify-between gap-3">
              <Link
                to="/login"
                className="text-xs font-semibold text-emerald-500 hover:underline"
              >
                Coba Masuk Akun
              </Link>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                Muat Ulang
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const getBreadcrumbs = () => {
    const paths = location.pathname.split('/').filter(Boolean);
    const breadcrumbs: { name: string; path: string; icon: any }[] = [{ name: 'Home', path: '/', icon: Home }];
    
    let currentPath = '';
    paths.forEach((path) => {
      currentPath += `/${path}`;
      let name = (path || '').charAt(0).toUpperCase() + (path || '').slice(1).replace(/-/g, ' ');
      
      if (path === 'core-rules') name = 'Tata Aturan CORE';
      if (path === 'database-pimpinan') name = 'Database Pimpinan';
      if (path === 'ruang-kerja') name = 'Ruang Kerja Kepengurusan';
      if (path === 'admin') name = 'Admin';
      if (path === 'pk') name = 'Master PK';
      if (path === 'pk-management') name = 'Manajemen PK';
      if (path === 'layanan') name = 'Layanan';
      if (path === 'administrasi') name = 'Administrasi';
      if (path === 'manajemen') name = 'Manajemen';
      
      breadcrumbs.push({ name, path: currentPath, icon: null });
    });
    
    return breadcrumbs;
  };

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    const mainContent = document.getElementById('main-content');
    if (element && mainContent) {
      mainContent.scrollTo({
        top: element.offsetTop - 100,
        behavior: 'smooth'
      });
      setIsSideNavOpen(false);
    }
  };

  const roleLabel = !user
    ? (effectiveRole ? `${effectiveRole} (Offline)` : 'Akses Umum Offline')
    : isPermanentAdminDeveloperEmail(user?.email) ? 'Admin & Developer Tetap' :
      effectiveRole === 'admin' ? 'Admin' :
      effectiveRole === 'developer' ? 'Developer' :
      effectiveRole === 'PC' ? 'Pimpinan Cabang' :
      effectiveRole === 'PAC' ? 'Pimpinan Anak Cabang' :
      effectiveRole === 'PK' ? 'Pimpinan Komisariat' :
      effectiveRole === 'PR' ? 'Pimpinan Ranting' :
      effectiveRole === 'Pengurus' ? 'Pengurus' :
      effectiveRole === 'Anggota' ? 'Anggota' :
      'User';

  const renderSidebarNavigation = (isMobile = false) => (
    <>
      <div className="px-3 pt-3 pb-2 space-y-2">
        <button
          onClick={() => {
            if (isMobile) setIsSideNavOpen(false);
            setIsGlobalQRScannerOpen(true);
          }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-[13px] font-medium text-[var(--text-main)] transition-colors cursor-pointer"
          title="Pindai QR Absensi & Akses Cepat Fitur"
        >
          <span className="flex items-center gap-2.5">
            <QrCode size={16} className="text-[var(--accent-primary)] shrink-0" />
            <span>Pindai QR</span>
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">Cepat</span>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-5 custom-scrollbar" id={!isMobile ? "tour-sidebar" : undefined}>
        {isCoreRules && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]">Daftar Isi</p>
            <div className="space-y-0.5">
              {CORE_RULES_SECTIONS.map((section) => (
                <button
                  key={`${isMobile ? 'mobile' : 'desktop'}-toc-${section.id}`}
                  onClick={() => scrollToSection(section.id)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors text-left"
                >
                  <section.icon size={15} className="shrink-0 opacity-75" />
                  <span className="truncate">{section.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]">Menu Utama</p>
          <div className="space-y-0.5">
            {bottomNavItems.map((item) => {
              const active = isParentActive(item);
              return (
                <button
                  key={`${isMobile ? 'mobile' : 'desktop'}-${item.name}`}
                  id={!isMobile ? `tour-nav-${item.path.replace(/\//g, '-').replace(/^-/, '') || 'home'}` : undefined}
                  onClick={() => {
                    if (isMobile) setIsSideNavOpen(false);
                    navigate(item.path);
                  }}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer",
                    active
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-app)] hover:text-[var(--text-main)] font-medium"
                  )}
                >
                  <item.icon
                    size={16}
                    className={cn(
                      "shrink-0",
                      active ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text-muted)]"
                    )}
                  />
                  <span className="truncate">{item.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]">Menu Lainnya</p>
          <div className="space-y-0.5">
            {sideNavItems.map((item) => {
              const hasSubItems = item.subItems && item.subItems.length > 0;
              const isExpanded = expandedMenus.includes(item.name);
              const active = isParentActive(item);

              return (
                <div key={`${isMobile ? 'mobile' : 'desktop'}-${item.name}`}>
                  <button
                    id={!isMobile ? `tour-nav-${item.path.replace(/\//g, '-').replace(/^-/, '') || 'home'}` : undefined}
                    onClick={() => {
                      if (hasSubItems) {
                        toggleMenu(item.name);
                      } else {
                        if (isMobile) setIsSideNavOpen(false);
                        navigate(item.path);
                      }
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer",
                      active
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-app)] hover:text-[var(--text-main)] font-medium"
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <item.icon
                        size={16}
                        className={cn(
                          "shrink-0",
                          active ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text-muted)]"
                        )}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                    {hasSubItems && (
                      <ChevronDown
                        size={14}
                        className={cn("shrink-0 text-[var(--text-muted)] transition-transform duration-200", isExpanded && "rotate-180")}
                      />
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {isExpanded && hasSubItems && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="ml-4 pl-2.5 mt-0.5 mb-1 border-l border-[var(--border-main)] space-y-0.5">
                          {item.subItems?.map((subItem) => {
                            const subActive = isActive(subItem.path);
                            return subItem.external ? (
                              <a
                                key={`${isMobile ? 'mobile' : 'desktop'}-sub-${subItem.name}`}
                                href={subItem.path}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors"
                              >
                                <subItem.icon size={14} className="shrink-0 opacity-75" />
                                <span className="truncate">{subItem.name}</span>
                              </a>
                            ) : (
                              <Link
                                key={`${isMobile ? 'mobile' : 'desktop'}-sub-${subItem.name}`}
                                to={subItem.path}
                                title={subItem.description ? `${subItem.name} — ${subItem.description}` : subItem.name}
                                onClick={() => {
                                  if (isMobile) setIsSideNavOpen(false);
                                }}
                                className={cn(
                                  "flex gap-2 px-2.5 py-1.5 rounded-md text-[12.5px] transition-colors",
                                  subItem.description ? "items-start" : "items-center",
                                  subActive
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] font-medium"
                                )}
                              >
                                <subItem.icon
                                  size={14}
                                  className={cn(
                                    "shrink-0",
                                    subItem.description && "mt-0.5",
                                    subActive ? "text-emerald-600 dark:text-emerald-400" : "opacity-75"
                                  )}
                                />
                                <div className="min-w-0 flex-1">
                                  <span className={cn("block leading-snug", subItem.description ? "line-clamp-2" : "truncate")}>
                                    {subItem.name}
                                  </span>
                                  {subItem.description && (
                                    <span className="block text-[10.5px] font-normal text-[var(--text-muted)] leading-snug mt-0.5 line-clamp-2">
                                      {subItem.description}
                                    </span>
                                  )}
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="p-2.5 border-t border-[var(--border-main)] shrink-0">
        <button
          type="button"
          onClick={() => setIsFooterMenuOpen((prev) => !prev)}
          aria-expanded={isFooterMenuOpen}
          className={cn(
            "w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-xs gap-2 text-left transition-colors cursor-pointer",
            isFooterMenuOpen || isActive('/panduan') || isActive('/pengaturan') || isActive('/settings')
              ? "bg-[var(--bg-app)]"
              : "hover:bg-[var(--bg-app)]"
          )}
          title={isFooterMenuOpen ? 'Lipat menu akun' : 'Buka Panduan, Pengaturan & Keluar'}
        >
          <div className="min-w-0">
            <span className="font-medium text-[var(--text-main)] truncate block">{roleLabel}</span>
            {(effectiveUserData?.banom || effectiveUserData?.tingkatanPimpinan) && (
              <span className="text-[11px] text-[var(--text-muted)] truncate block">
                {[effectiveUserData.banom, effectiveUserData.tingkatanPimpinan].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              {effectiveUserData?.poinSkill || 0} Poin
            </span>
            <ChevronDown
              size={14}
              className={cn(
                "text-[var(--text-muted)] transition-transform duration-200",
                isFooterMenuOpen && "rotate-180"
              )}
            />
          </div>
        </button>

        <AnimatePresence initial={false}>
          {isFooterMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="pt-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setIsSideNavOpen(false);
                    navigate('/bagikan');
                  }}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer",
                    isActive('/bagikan')
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-app)] hover:text-[var(--text-main)]"
                  )}
                >
                  <Share2 size={16} className="shrink-0" />
                  <span>Bagikan Aplikasi</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setIsSideNavOpen(false);
                    navigate('/panduan');
                  }}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer",
                    isActive('/panduan')
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-app)] hover:text-[var(--text-main)]"
                  )}
                >
                  <BookOpenText size={16} className="shrink-0" />
                  <span>Panduan</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setIsSideNavOpen(false);
                    navigate('/pengaturan');
                  }}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer",
                    isActive('/pengaturan') || isActive('/settings')
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-app)] hover:text-[var(--text-main)]"
                  )}
                >
                  <Settings size={16} className="shrink-0" />
                  <span>Pengaturan</span>
                </button>

                {user ? (
                  <button
                    type="button"
                    onClick={() => auth.signOut()}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <LogOut size={16} className="shrink-0" />
                    <span>Keluar</span>
                  </button>
                ) : (
                  <Link
                    to="/login"
                    onClick={() => { if (isMobile) setIsSideNavOpen(false); }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors"
                  >
                    <ShieldCheck size={16} className="shrink-0" />
                    <span>Masuk Akun</span>
                  </Link>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );

  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh w-full flex overflow-hidden relative bg-[var(--bg-app)] text-[var(--text-main)]">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 h-full shrink-0 border-r bg-[var(--bg-sidebar)] border-[var(--border-main)] z-30">
        <div className="px-4 py-3.5 border-b border-[var(--border-main)] flex items-center gap-3 shrink-0" id="tour-logo">
          <Logo size={38} variant="mark" className="shrink-0" />
          <div className="min-w-0">
            <h1 className={cn(
              "text-sm font-bold tracking-tight leading-tight",
              resolvedTheme === 'dark' ? "text-white" : "text-[var(--bg-primary)]"
            )}>CARUBAN</h1>
            <p className="text-[11px] text-[var(--text-muted)] truncate">PC IPNU & IPPNU Cirebon</p>
          </div>
        </div>

        {renderSidebarNavigation(false)}
      </aside>

      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative bg-transparent">
        <AppHeritageBackdrop />
        <OnboardingTour />
        
        {/* Header */}
        <header className="relative z-30 shrink-0 pt-safe border-b px-4 py-3 flex justify-between items-center bg-[var(--bg-header)] backdrop-blur-md border-[var(--border-main)] shadow-sm shadow-slate-900/5">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsSideNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)]"
            >
              <Menu size={18} />
            </button>

            <div className="hidden sm:flex items-center gap-2.5 lg:hidden">
              <Logo size={32} variant="mark" className="shrink-0" />
              <div>
                <h1 className={cn(
                  "text-sm font-bold tracking-tight leading-none",
                  resolvedTheme === 'dark' ? "text-white" : "text-[var(--bg-primary)]"
                )}>CARUBAN</h1>
                <span className="text-[10px] text-[var(--text-muted)]">PC IPNU & IPPNU Kab. Cirebon</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden md:block">
              <WorkspaceSwitcher />
            </div>
            <GlobalSearch />

            <button
              onClick={() => setIsGlobalQRScannerOpen(true)}
              className="px-2.5 py-2 rounded-lg border transition-colors bg-[var(--bg-app)] text-[var(--text-main)] hover:bg-[var(--bg-card)] border-[var(--border-main)] flex items-center gap-1.5"
              title="Pindai QR Code Absensi & Akses Cepat"
            >
              <QrCode size={16} className="text-emerald-500" />
              <span className="text-xs font-medium hidden xl:inline">Scan QR</span>
            </button>

            <button 
              id="tour-notifications"
              onClick={() => setIsNotificationsOpen(true)}
              title={quietActive ? 'Notifikasi (Waktu Tenang Aktif)' : 'Pusat Notifikasi'}
              className="px-2.5 py-2 rounded-lg relative border transition-colors flex items-center gap-1.5 bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border-[var(--border-main)]"
            >
              <Bell size={16} className={quietActive ? 'text-amber-500' : undefined} />
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 bg-[var(--bg-primary)] text-white text-[10px] font-semibold rounded-md">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {user ? (
              <Link to="/profile" id="tour-profile" className="rounded-lg overflow-hidden border border-[var(--border-main)]">
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="User" className="w-8 h-8 object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <div className="w-8 h-8 bg-[var(--bg-card)] flex items-center justify-center text-xs font-semibold text-[var(--text-main)]">
                    {user?.email?.charAt(0).toUpperCase() || '?'}
                  </div>
                )}
              </Link>
            ) : (
              <Link
                to="/login"
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Masuk
              </Link>
            )}
          </div>
        </header>

        {/* Notifications Modal */}
        <Notifications isOpen={isNotificationsOpen} onClose={() => setIsNotificationsOpen(false)} />

        {/* Mobile Navigation Drawer */}
        <AnimatePresence>
          {isSideNavOpen && (
            <>
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsSideNavOpen(false)}
                className="fixed inset-0 bg-black/60 z-[900] lg:hidden"
              />
              
              <motion.div 
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="fixed inset-y-0 left-0 w-72 max-w-[82vw] border-r z-[910] flex flex-col lg:hidden bg-[var(--bg-sidebar)] border-[var(--border-main)]"
              >
                <div className="px-4 py-3.5 border-b border-[var(--border-main)] flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Logo size={34} variant="mark" className="shrink-0" />
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold tracking-tight text-[var(--text-main)]">CARUBAN</h2>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">PC IPNU & IPPNU Cirebon</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setIsSideNavOpen(false)}
                    className="p-1.5 rounded-lg border bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)]"
                  >
                    <X size={18} />
                  </button>
                </div>

                {renderSidebarNavigation(true)}
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <main id="main-content" className="flex-1 overflow-y-auto scroll-smooth min-w-0 relative">
          <div className={cn(
            "mx-auto w-full p-3 sm:p-4 lg:p-5 pb-6 lg:pb-8 min-w-0",
            isCoreRules ? "max-w-6xl" : "max-w-[1440px]"
          )}>
            <nav className="mb-3 flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 px-1">
              {getBreadcrumbs().map((crumb, index) => (
                <React.Fragment key={crumb.path}>
                  {index > 0 && (
                    <span className="text-[var(--text-muted)] text-[11px]">/</span>
                  )}
                  <Link 
                    to={crumb.path}
                    className={cn(
                      "flex items-center gap-1.5 whitespace-nowrap transition-colors text-xs",
                      index === getBreadcrumbs().length - 1 
                        ? "text-[var(--text-main)] font-semibold" 
                        : "text-[var(--text-muted)] hover:text-[var(--text-main)] font-medium"
                    )}
                  >
                    {crumb.icon && <crumb.icon size={12} />}
                    {crumb.name}
                  </Link>
                </React.Fragment>
              ))}
            </nav>
            
            <PasswordRotationReminder />

            <AnimatedPageOutlet />
          </div>
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="lg:hidden relative z-30 shrink-0 border-t flex justify-around items-center px-1 py-1.5 pb-safe bg-[var(--bg-header)] backdrop-blur-md border-[var(--border-main)]">
          {bottomNavItems.map((item) => {
            const active = isActive(item.path);
            return (
              <button 
                key={`mobile-bottom-${item.path}`}
                onClick={() => navigate(item.path)}
                className={cn(
                  "flex-1 flex flex-col items-center gap-0.5 py-1 px-1 rounded-lg min-w-0 transition-colors",
                  active ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text-muted)]"
                )}
              >
                <item.icon size={18} strokeWidth={active ? 2.25 : 1.75} />
                <span className={cn(
                  "text-[10px] truncate max-w-full",
                  active ? "font-semibold" : "font-medium"
                )}>
                  {item.name}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Global Quick QR Scanner Modal */}
      <GlobalQRScannerModal
        isOpen={isGlobalQRScannerOpen}
        onClose={() => setIsGlobalQRScannerOpen(false)}
      />

      {/* Biometric & Face Recognition Lock Overlay + Post-Registration Setup Prompt */}
      <BiometricLockOverlay />
    </div>
  );
}
