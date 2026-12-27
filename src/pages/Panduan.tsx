import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Info,
  LogIn,
  UserCheck,
  LayoutDashboard,
  Edit3,
  Bell,
  AlertTriangle,
  Download,
  Search,
  CheckCircle2,
  ArrowUpRight,
  RefreshCw,
  Send,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useNotifications } from '../components/NotificationProvider';
import { useToast } from '../components/Toast';
import { sendAdminNotification } from '../utils/adminNotificationService';
import {
  PageHeaderToolbar,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import { isAdminOrDeveloper } from '../utils/rbac';
import { formatDisplayDate, toJSDate } from '../utils/dateUtils';
import { Role } from '../types';
import { cn } from '../lib/utils';
import {
  FAQ_ITEMS,
  FORM_GUIDES,
  HANDBOOK_LAST_UPDATED,
  LOGIN_REGISTER_STEPS,
  MENU_GUIDES,
  ROLE_GUIDES,
  mapNotificationToGuideUpdate,
} from '../data/panduanData';
import { getEffectiveMenuGuides, getLiveAppSyncInfo } from '../utils/panduanAutoSync';

type PanduanTab = 'login' | 'roles' | 'menu' | 'forms' | 'updates' | 'faq';

interface LiveGuideNotification {
  id: string;
  title: string;
  message: string;
  category?: string;
  statusTag?: string;
  link?: string;
  createdAt?: any;
  targetRole?: string;
  targetUserId?: string | null;
  userId?: string;
  dismissedBy?: string[];
  source: 'notifications' | 'global_notifications';
}

const ROLE_ACCENT_STYLES: Record<string, string> = {
  red: 'text-rose-600 dark:text-rose-400',
  sky: 'text-sky-600 dark:text-sky-400',
  blue: 'text-blue-600 dark:text-blue-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  cyan: 'text-cyan-600 dark:text-cyan-400',
  amber: 'text-amber-600 dark:text-amber-400',
  zinc: 'text-zinc-600 dark:text-zinc-400',
};

const MENU_ROLE_FILTERS: { id: 'all' | Role; label: string }[] = [
  { id: 'all', label: 'Semua Role' },
  { id: 'admin', label: 'Admin' },
  { id: 'PC', label: 'PC' },
  { id: 'PAC', label: 'PAC' },
  { id: 'PK', label: 'PK' },
  { id: 'PR', label: 'PR' },
  { id: 'Pengurus', label: 'Pengurus' },
  { id: 'Anggota', label: 'Anggota / User' },
];

export default function Panduan() {
  const { user, userData, role } = useFirebase();
  const { relevantNotifications } = useNotifications();
  const { showToast } = useToast();
  const isAdmin = isAdminOrDeveloper(role);

  const [activeTab, setActiveTab] = useState<PanduanTab>('login');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState<'all' | 'utama' | 'ibadah' | 'administrasi' | 'manajemen'>('all');
  const [menuRoleFilter, setMenuRoleFilter] = useState<'all' | Role>('all');
  const [isCompactMenuView, setIsCompactMenuView] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [globalNotifs, setGlobalNotifs] = useState<LiveGuideNotification[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(() => new Date());

  // Admin broadcast guide update state
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastLink, setBroadcastLink] = useState('/panduan');
  const [broadcasting, setBroadcasting] = useState(false);

  const regularNotifs = useMemo<LiveGuideNotification[]>(
    () =>
      relevantNotifications.slice(0, 25).map((item) => ({
        ...item,
        source: 'notifications' as const,
      })),
    [relevantNotifications]
  );

  useEffect(() => {
    if (!user) return;

    const qGlobal = query(
      collection(db, 'global_notifications'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const unsubGlobal = onSnapshot(
      qGlobal,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: `global_${d.id}`,
          ...(d.data() as any),
          source: 'global_notifications' as const,
        }));
        setGlobalNotifs(items);
        setLastSyncedAt(new Date());
      },
      (err) => {
        console.warn('Panduan global_notifications sync notice:', err?.message || err);
      }
    );

    return () => {
      unsubGlobal();
    };
  }, [user]);

  const liveUpdates = useMemo(() => {
    const merged = [...globalNotifs, ...regularNotifs];
    return merged.sort((a, b) => toJSDate(b.createdAt).getTime() - toJSDate(a.createdAt).getTime());
  }, [globalNotifs, regularNotifs]);

  const { latestNotifByCategory, latestNotifByMenuId } = useMemo(() => {
    const catMap = new Map<string, LiveGuideNotification>();
    const menuMap = new Map<string, LiveGuideNotification>();
    for (const n of liveUpdates) {
      const cat = String(n.category || 'INFORMASI').toUpperCase();
      if (!catMap.has(cat)) {
        catMap.set(cat, n);
      }
      const mapped = mapNotificationToGuideUpdate(n);
      if (mapped.menuId && !menuMap.has(mapped.menuId)) {
        menuMap.set(mapped.menuId, n);
      }
    }
    return { latestNotifByCategory: catMap, latestNotifByMenuId: menuMap };
  }, [liveUpdates]);

  const syncInfo = useMemo(() => getLiveAppSyncInfo(MENU_GUIDES), []);
  const effectiveMenus = useMemo(() => getEffectiveMenuGuides(MENU_GUIDES), []);

  const q = searchTerm.trim().toLowerCase();

  const filteredRoles = useMemo(
    () =>
      ROLE_GUIDES.filter(
        (r) =>
          !q ||
          r.title.toLowerCase().includes(q) ||
          r.rolesIncluded.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.menus.some((m) => m.toLowerCase().includes(q)) ||
          r.access.some((a) => a.toLowerCase().includes(q))
      ),
    [q]
  );

  const filteredMenus = useMemo(
    () =>
      effectiveMenus.filter((m) => {
        const catOk = menuCategoryFilter === 'all' || m.category === menuCategoryFilter;
        const roleOk = menuRoleFilter === 'all' || m.allowedRoles.includes(menuRoleFilter);
        if (!catOk || !roleOk) return false;
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          m.route.toLowerCase().includes(q) ||
          m.rolesLabel.toLowerCase().includes(q) ||
          m.summary.toLowerCase().includes(q) ||
          m.overview.toLowerCase().includes(q) ||
          (m.tips || '').toLowerCase().includes(q) ||
          m.steps.some((s) => s.toLowerCase().includes(q)) ||
          m.features.some(
            (f) => f.name.toLowerCase().includes(q) || f.detail.toLowerCase().includes(q)
          ) ||
          (m.sections || []).some(
            (sec) =>
              sec.heading.toLowerCase().includes(q) ||
              sec.points.some((pt) => pt.toLowerCase().includes(q))
          )
        );
      }),
    [effectiveMenus, menuCategoryFilter, menuRoleFilter, q]
  );

  const filteredForms = useMemo(
    () =>
      FORM_GUIDES.filter(
        (f) =>
          !q ||
          f.title.toLowerCase().includes(q) ||
          f.description.toLowerCase().includes(q) ||
          f.fields.some(
            (field) =>
              field.name.toLowerCase().includes(q) || field.instruction.toLowerCase().includes(q)
          )
      ),
    [q]
  );

  const filteredFaq = useMemo(
    () =>
      FAQ_ITEMS.filter(
        (item) => !q || item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q)
      ),
    [q]
  );

  const handleBroadcastGuideUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !user) return;
    const cleanTitle = broadcastTitle.trim();
    const cleanMsg = broadcastMessage.trim();
    if (!cleanTitle || !cleanMsg) {
      showToast('Judul dan isi pembaruan wajib diisi', 'error');
      return;
    }

    setBroadcasting(true);
    try {
      const nowIso = new Date().toISOString();
      await Promise.all([
        addDoc(collection(db, 'global_notifications'), {
          title: cleanTitle,
          message: cleanMsg,
          category: 'KOORDINASI_ORGANISASI',
          statusTag: 'INFORMASI',
          link: broadcastLink || '/panduan',
          createdBy: user.uid,
          senderName: userData?.displayName || user.displayName || 'Administrator',
          createdAt: nowIso,
          timestamp: serverTimestamp(),
        }),
        sendAdminNotification({
          title: cleanTitle,
          message: cleanMsg,
          category: 'KOORDINASI_ORGANISASI',
          statusTag: 'INFORMASI',
          targetRole: 'all',
          senderName: userData?.displayName || user.displayName || 'Administrator',
          senderRole: role || 'admin',
          createdBy: user.uid,
          link: broadcastLink || '/panduan',
        }),
      ]);
      setBroadcastTitle('');
      setBroadcastMessage('');
      showToast('Pembaruan berhasil disiarkan & panduan otomatis tersinkron!', 'success');
    } catch (err: any) {
      console.error('Broadcast guide update failed:', err);
      showToast(err?.message || 'Gagal menyiarkan pembaruan', 'error');
    } finally {
      setBroadcasting(false);
    }
  };

  const downloadManualBook = () => {
    try {
      showToast('Menyiapkan PDF Manual Book terbaru...', 'info');
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const maxWidth = pageWidth - 28;
      let y = 20;

      const sanitizePdfText = (input: string) =>
        input
          .replace(/\u2192/g, '->')
          .replace(/\u2194/g, '<->')
          .replace(/\u2013|\u2014/g, '-')
          .replace(/\u2265/g, '>=')
          .replace(/\u2264/g, '<=')
          .replace(/\u00d7/g, 'x')
          .replace(/\u201c|\u201d/g, '"')
          .replace(/\u2018|\u2019/g, "'");

      const ensureSpace = (needed = 12) => {
        if (y + needed > pageHeight - 20) {
          doc.addPage();
          y = 20;
        }
      };

      const writeWrapped = (text: string, x: number, fontSize = 9.5, isBold = false) => {
        doc.setFont('helvetica', isBold ? 'bold' : 'normal');
        doc.setFontSize(fontSize);
        const safeText = sanitizePdfText(text);
        const lines = doc.splitTextToSize(safeText, maxWidth - (x - 14));
        lines.forEach((line: string) => {
          ensureSpace(6);
          doc.text(line, x, y);
          y += fontSize * 0.48 + 1;
        });
      };

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.text('MANUAL BOOK - CARUBAN CORE', pageWidth / 2, y, { align: 'center' });
      y += 7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(
        sanitizePdfText(
          `PC IPNU & IPPNU Kabupaten Cirebon · Edisi ${syncInfo.editionLabel} (${syncInfo.buildSignature})`
        ),
        pageWidth / 2,
        y,
        { align: 'center' }
      );
      y += 12;

      writeWrapped('I. Alur Login & Pendaftaran Akun', 14, 12, true);
      y += 2;
      LOGIN_REGISTER_STEPS.forEach((s) => {
        writeWrapped(`${s.step}. ${s.title}`, 14, 10, true);
        writeWrapped(s.description, 18, 9, false);
        y += 2;
      });

      y += 4;
      writeWrapped('II. Hak Akses Lengkap Berdasarkan Role', 14, 12, true);
      y += 2;
      ROLE_GUIDES.forEach((r) => {
        writeWrapped(`${r.title} (${r.rolesIncluded})`, 14, 10, true);
        writeWrapped(r.description, 18, 9, false);
        r.access.forEach((a) => writeWrapped(`- ${a}`, 18, 8.8, false));
        y += 2;
      });

      y += 4;
      writeWrapped(`III. Panduan Lengkap Seluruh Menu Aplikasi (${effectiveMenus.length} Modul)`, 14, 12, true);
      y += 2;
      effectiveMenus.forEach((m, idx) => {
        writeWrapped(`${idx + 1}. ${m.title} (${m.route}) — ${m.rolesLabel}`, 14, 10.2, true);
        writeWrapped(m.summary, 18, 9, false);
        if (m.overview) {
          writeWrapped(m.overview, 18, 8.8, false);
        }
        writeWrapped('Alur Penggunaan:', 18, 9, true);
        m.steps.forEach((st, stIdx) => writeWrapped(`${stIdx + 1}. ${st}`, 20, 8.6, false));
        if (m.features && m.features.length > 0) {
          writeWrapped('Fungsi Tiap Fitur:', 18, 9, true);
          m.features.forEach((feat) => writeWrapped(`- ${feat.name}: ${feat.detail}`, 20, 8.6, false));
        }
        if (m.sections && m.sections.length > 0) {
          m.sections.forEach((sec) => {
            writeWrapped(`${sec.heading}:`, 18, 9, true);
            sec.points.forEach((pt) => writeWrapped(`- ${pt}`, 20, 8.6, false));
          });
        }
        if (m.tips) {
          writeWrapped(`Catatan: ${m.tips}`, 18, 8.5, false);
        }
        const related =
          latestNotifByMenuId.get(m.id) ||
          (m.relatedCategories || []).map((cat) => latestNotifByCategory.get(cat)).find(Boolean);
        if (related) {
          writeWrapped(`[Info Terbaru]: ${related.title}`, 18, 8.5, false);
        }
        y += 3;
      });

      y += 4;
      writeWrapped(`IV. Panduan Pengisian Formulir Utama (${FORM_GUIDES.length} Formulir)`, 14, 12, true);
      y += 2;
      FORM_GUIDES.forEach((fg, fIdx) => {
        writeWrapped(`${fIdx + 1}. ${fg.title} (${fg.route})`, 14, 10, true);
        writeWrapped(fg.description, 18, 8.8, false);
        fg.fields.forEach((field) =>
          writeWrapped(`- ${field.name}: ${field.instruction}`, 20, 8.6, false)
        );
        y += 2;
      });

      y += 4;
      writeWrapped(`V. Bantuan & Pertanyaan Umum (FAQ)`, 14, 12, true);
      y += 2;
      FAQ_ITEMS.forEach((item, qIdx) => {
        writeWrapped(`${qIdx + 1}. ${item.q}`, 14, 9.5, true);
        writeWrapped(item.a, 18, 8.8, false);
        y += 2;
      });

      if (liveUpdates.length > 0 || syncInfo.activeRoutes.length > 0) {
        y += 4;
        writeWrapped('VI. Status Auto-Sync Sistem & Pemberitahuan Terbaru', 14, 12, true);
        y += 2;
        writeWrapped(
          `- Build Sistem: ${syncInfo.buildSignature} (${syncInfo.activeRoutes.length || effectiveMenus.length} rute terpantau, ${effectiveMenus.length} modul panduan)`,
          16,
          8.8,
          false
        );
        liveUpdates.slice(0, 10).forEach((u) => {
          writeWrapped(`- ${u.title}: ${u.message}`, 16, 8.8, false);
        });
      }

      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          sanitizePdfText(
            `Caruban Core · Manual Book (Edisi ${HANDBOOK_LAST_UPDATED} · ${syncInfo.buildSignature}) | Halaman ${i} dari ${totalPages}`
          ),
          pageWidth / 2,
          pageHeight - 9,
          { align: 'center' }
        );
      }

      doc.save('Manual_Book_Caruban_Core_Terbaru.pdf');
      showToast('Manual book terbaru berhasil diunduh', 'success');
    } catch (e) {
      console.error(e);
      showToast('Gagal mengunduh manual book', 'error');
    }
  };

  const scrollToMenuGuide = (menuId: string) => {
    setIsCompactMenuView(false);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`guide-${menuId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const tabs: { id: PanduanTab; label: string; icon: React.ElementType; count?: number }[] = [
    { id: 'login', label: 'Login & Daftar', icon: LogIn },
    { id: 'roles', label: 'Role & Hak Akses', icon: UserCheck, count: ROLE_GUIDES.length },
    { id: 'menu', label: 'Semua Menu', icon: LayoutDashboard, count: effectiveMenus.length },
    { id: 'forms', label: 'Panduan Form', icon: Edit3, count: FORM_GUIDES.length },
    { id: 'updates', label: 'Pembaruan Otomatis', icon: Bell, count: liveUpdates.length },
    { id: 'faq', label: 'Bantuan (FAQ)', icon: AlertTriangle, count: FAQ_ITEMS.length },
  ];

  const myEffectiveRole = role && role !== 'developer' ? role : role === 'developer' ? 'admin' : null;

  return (
    <div className="text-[var(--text-main)] max-w-6xl mx-auto">
      <div className="mb-5 flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight uppercase">Panduan Penggunaan</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] mt-1.5">
            <span>Manual Book Lengkap Caruban Core</span>
            <span aria-hidden="true">·</span>
            <span>Edisi {syncInfo.editionLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-[var(--text-main)]">{syncInfo.buildSignature}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <RefreshCw size={12} /> Auto-Sync Sistem &amp; Notifikasi ({effectiveMenus.length} modul · {formatDisplayDate(lastSyncedAt)})
            </span>
          </div>
        </div>

        <PageHeaderToolbar label="Aksi Panduan">
          <HeaderIconButton
            icon={<Download size={18} />}
            label="Unduh PDF Manual Book"
            tone="primary-emerald"
            onClick={downloadManualBook}
          />
        </PageHeaderToolbar>
      </div>

      {/* Live Notification Auto-Sync Strip */}
      {liveUpdates.length > 0 && (
        <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <Bell size={14} className="text-emerald-500 shrink-0" />
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                Pembaruan Otomatis dari Pemberitahuan
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{liveUpdates.length} pemberitahuan tersinkron</span>
            </div>
            <p className="text-sm font-semibold text-[var(--text-main)] truncate mt-1">
              {liveUpdates[0].title}
              {liveUpdates[0].message ? ` — ${liveUpdates[0].message}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('updates')}
            className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
          >
            Lihat Semua Pembaruan
          </button>
        </div>
      )}

      {/* Search & Tab Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-1 mb-6">
        <div className="flex overflow-x-auto no-scrollbar gap-5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'pb-2.5 inline-flex items-center gap-1.5 font-bold text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0 border-b-2 -mb-[5px]',
                  active
                    ? 'border-emerald-500 text-[var(--text-main)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="text-[11px] opacity-75 tabular-nums">({tab.count})</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72 pb-2 lg:pb-1 shrink-0">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari panduan menu atau role..."
            className="w-full h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Main Content Panel */}
      <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] p-6 md:p-8">
        {activeTab === 'login' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-black flex items-center gap-2.5">
                <LogIn size={20} className="text-emerald-500" />
                <span>Panduan Login & Pendaftaran Akun Baru</span>
              </h2>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Alur lengkap mulai dari halaman masuk, pemilihan Banom IPNU/IPPNU & tingkatan PC/PAC/PK/PR, hingga penautan NIA.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {LOGIN_REGISTER_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2"
                >
                  <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    {item.step}. {item.title}
                  </div>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-[var(--border-main)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
              <span>Setelah masuk, cek atau perbarui Banom & Tingkatan PC/PAC/PK/PR kapan saja di menu Profil Pengguna.</span>
              <Link to="/profile" className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1">
                Buka Profil Pengguna <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
        )}

        {activeTab === 'roles' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-black flex items-center gap-2.5">
                <UserCheck size={20} className="text-emerald-500" />
                <span>Hak Akses Lengkap Berdasarkan Role Masuk</span>
              </h2>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Setiap akun memiliki cakupan menu dan wewenang aksi sesuai tingkatan yang ditetapkan pada sistem RBAC.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredRoles.map((item) => (
                <div
                  key={item.id}
                  className="p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-4"
                >
                  <div>
                    <div className={cn('text-xs font-mono font-bold', ROLE_ACCENT_STYLES[item.accent] || '')}>
                      {item.rolesIncluded}
                    </div>
                    <h3 className="text-lg font-bold text-[var(--text-main)] mt-0.5">{item.title}</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">{item.description}</p>
                  </div>

                  <div className="space-y-1.5 pt-3 border-t border-[var(--border-main)]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Menu yang Dapat Diakses
                    </div>
                    {item.menus.map((m, idx) => (
                      <div key={idx} className="text-xs text-[var(--text-main)] flex items-start gap-2">
                        <span className="text-emerald-500 font-bold">·</span>
                        <span>{m}</span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-3 border-t border-[var(--border-main)]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Wewenang Utama
                    </div>
                    {item.access.map((acc, idx) => (
                      <div key={idx} className="text-xs text-[var(--text-muted)] flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                        <span>{acc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'menu' && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-black flex items-center gap-2.5">
                  <LayoutDashboard size={20} className="text-emerald-500" />
                  <span>Panduan Terperinci Seluruh Menu Aplikasi</span>
                </h2>
                <p className="text-sm text-[var(--text-muted)] mt-1">
                  Alur penggunaan langkah demi langkah, rincian fungsi tiap fitur &amp; tombol, serta hak akses untuk seluruh {effectiveMenus.length} modul Caruban Core ({filteredMenus.length} ditampilkan).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] overflow-x-auto">
                  {[
                    { id: 'all', label: 'Semua' },
                    { id: 'utama', label: 'Utama & Peta' },
                    { id: 'ibadah', label: 'Layanan & Ibadah' },
                    { id: 'administrasi', label: 'Administrasi' },
                    { id: 'manajemen', label: 'Manajemen & Akun' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setMenuCategoryFilter(cat.id as any)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer',
                        menuCategoryFilter === cat.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setIsCompactMenuView((v) => !v)}
                  className="px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold text-[var(--text-main)] hover:border-emerald-500/50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isCompactMenuView ? 'Tampilkan Detail Penuh' : 'Mode Ringkas'}
                </button>
              </div>
            </div>

            {/* Role Filter Strip */}
            <div className="flex flex-wrap items-center gap-1.5 pb-1">
              <span className="text-[11px] font-bold text-[var(--text-muted)] mr-1">Filter Role Masuk:</span>
              {MENU_ROLE_FILTERS.map((rf) => {
                const isMine = myEffectiveRole && rf.id === myEffectiveRole;
                return (
                  <button
                    key={rf.id}
                    type="button"
                    onClick={() => setMenuRoleFilter(rf.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                      menuRoleFilter === rf.id
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]'
                    )}
                  >
                    {rf.label}
                    {isMine ? ' (Role Saya)' : ''}
                  </button>
                );
              })}
            </div>

            {/* Quick-Jump Directory for Filtered Menus */}
            {filteredMenus.length > 3 && (
              <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Daftar Isi Cepat Menu ({filteredMenus.length})</span>
                  <span className="font-normal normal-case">Klik nama menu untuk langsung melompat ke panduannya</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {filteredMenus.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => scrollToMenuGuide(m.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/60 hover:text-emerald-600 dark:hover:text-emerald-400 text-[11px] font-semibold text-[var(--text-main)] transition-colors cursor-pointer text-left"
                    >
                      <span className="font-mono text-[10px] text-[var(--text-muted)] mr-1 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {m.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredMenus.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-center space-y-2">
                <Info size={24} className="mx-auto text-[var(--text-muted)]" />
                <p className="text-sm font-bold text-[var(--text-main)]">Tidak ada menu yang cocok dengan pencarian/filter</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Coba reset kata kunci pencarian atau pilih kategori "Semua" dan role "Semua Role".
                </p>
              </div>
            ) : isCompactMenuView ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMenus.map((guide, index) => (
                  <div
                    key={guide.id}
                    className="p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] flex-wrap">
                            <span className="font-mono font-semibold tabular-nums">{String(index + 1).padStart(2, '0')}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{guide.route}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {guide.rolesLabel}
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-[var(--text-main)] mt-1">{guide.title}</h3>
                        </div>
                        <Link
                          to={guide.route}
                          className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          Buka <ArrowUpRight size={13} />
                        </Link>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">{guide.summary}</p>
                    </div>
                    <div className="pt-2.5 border-t border-[var(--border-main)] text-[11px] text-[var(--text-muted)] flex items-center justify-between gap-2">
                      <span className="tabular-nums">
                        {guide.steps.length} langkah · {guide.features.length} fitur
                        {guide.sections?.length ? ` · ${guide.sections.length} rincian teknis` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => scrollToMenuGuide(guide.id)}
                        className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Lihat Detail
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-5">
                {filteredMenus.map((guide, index) => {
                  const relatedUpdate =
                    latestNotifByMenuId.get(guide.id) ||
                    (guide.relatedCategories || [])
                      .map((cat) => latestNotifByCategory.get(cat))
                      .find(Boolean);

                  return (
                    <article
                      key={guide.id}
                      id={`guide-${guide.id}`}
                      className="scroll-mt-20 p-5 sm:p-6 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-5"
                    >
                      {/* Module Header & Overview */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] flex-wrap">
                            <span className="font-mono font-bold text-[var(--text-main)]">
                              #{String(index + 1).padStart(2, '0')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{guide.route}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              Akses: {guide.rolesLabel}
                            </span>
                          </div>
                          <h3 className="text-lg font-black text-[var(--text-main)] tracking-tight">
                            {guide.title}
                          </h3>
                          <p className="text-xs sm:text-[13px] font-medium text-[var(--text-main)] leading-relaxed">
                            {guide.summary}
                          </p>
                          {guide.overview && (
                            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                              {guide.overview}
                            </p>
                          )}
                        </div>

                        <Link
                          to={guide.route}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500 text-xs font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0 self-start transition-colors"
                        >
                          <span>Buka Menu</span>
                          <ArrowUpRight size={14} />
                        </Link>
                      </div>

                      {/* Two-Column Detailed Workflow & Feature Functions */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-4 border-t border-[var(--border-main)]">
                        {/* Alur Penggunaan Langkah demi Langkah */}
                        <div className="lg:col-span-6 space-y-3">
                          <div className="text-[11px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            Alur Penggunaan Langkah Demi Langkah
                          </div>
                          <ol className="space-y-2.5">
                            {guide.steps.map((step, i) => (
                              <li key={i} className="text-xs text-[var(--text-main)] flex items-start gap-2.5 leading-relaxed">
                                <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 tabular-nums">
                                  {String(i + 1).padStart(2, '0')}.
                                </span>
                                <span>{step}</span>
                              </li>
                            ))}
                          </ol>
                        </div>

                        {/* Fungsi Tiap Fitur & Kontrol */}
                        <div className="lg:col-span-6 space-y-3 lg:border-l lg:border-[var(--border-main)] lg:pl-5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                            Fungsi Tiap Fitur &amp; Kontrol Utama
                          </div>
                          <div className="divide-y divide-[var(--border-main)]">
                            {guide.features.map((feat, fIdx) => (
                              <div key={fIdx} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                                <div className="text-xs font-bold text-[var(--text-main)]">
                                  {feat.name}
                                </div>
                                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                                  {feat.detail}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Detailed Technical Rules & Inter-Module Sections */}
                      {guide.sections && guide.sections.length > 0 && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-[var(--border-main)]">
                          {guide.sections.map((sec, sIdx) => (
                            <div key={sIdx} className="space-y-2">
                              <div className="text-[11px] font-black uppercase tracking-wider text-[var(--text-main)]">
                                {sec.heading}
                              </div>
                              <ul className="space-y-1.5">
                                {sec.points.map((pt, pIdx) => (
                                  <li
                                    key={pIdx}
                                    className="text-xs text-[var(--text-muted)] flex items-start gap-2 leading-relaxed"
                                  >
                                    <span className="text-emerald-500 font-bold shrink-0">·</span>
                                    <span>{pt}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Practical Tips & Auto-Sync Latest Notice */}
                      {(guide.tips || relatedUpdate) && (
                        <div className="pt-3 border-t border-[var(--border-main)] space-y-2">
                          {guide.tips && (
                            <p className="text-[11.5px] text-[var(--text-muted)] leading-relaxed">
                              <span className="font-bold text-[var(--text-main)]">Catatan Praktis:</span>{' '}
                              {guide.tips}
                            </p>
                          )}
                          {relatedUpdate && (
                            <div className="text-[11px] text-[var(--text-muted)] flex items-center justify-between gap-2">
                              <span className="truncate">
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">Pembaruan Terbaru:</span>{' '}
                                {relatedUpdate.title}
                              </span>
                              <span className="shrink-0 tabular-nums opacity-80">
                                {formatDisplayDate(relatedUpdate.createdAt)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'forms' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-black flex items-center gap-2.5">
                <Edit3 size={20} className="text-emerald-500" />
                <span>Panduan Pengisian Formulir Utama</span>
              </h2>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Standar pengisian data akun, identitas PC/PAC/PK/PR, persuratan, dan agenda kegiatan.
              </p>
            </div>

            <div className="space-y-5">
              {filteredForms.map((form, idx) => (
                <div
                  key={idx}
                  className="p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-base text-[var(--text-main)]">{form.title}</h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">{form.description}</p>
                    </div>
                    <Link
                      to={form.route}
                      className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                    >
                      Buka <ArrowUpRight size={13} />
                    </Link>
                  </div>

                  <div className="divide-y divide-[var(--border-main)]">
                    {form.fields.map((field, fIdx) => (
                      <div key={fIdx} className="py-3 first:pt-0 last:pb-0 grid grid-cols-1 md:grid-cols-3 gap-2">
                        <div className="text-xs font-bold text-[var(--text-main)]">{field.name}</div>
                        <div className="md:col-span-2 text-xs text-[var(--text-muted)] leading-relaxed">
                          {field.instruction}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'updates' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-black flex items-center gap-2.5">
                  <Bell size={20} className="text-emerald-500" />
                  <span>Pembaruan Otomatis dari Pemberitahuan</span>
                </h2>
                <p className="text-sm text-[var(--text-muted)] mt-1">
                  Setiap pemberitahuan sistem atau agenda baru langsung tercatat di sini agar panduan penggunaan selalu mengikuti kondisi aplikasi terkini.
                </p>
              </div>
              <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                Sinkron: {formatDisplayDate(lastSyncedAt)}
              </span>
            </div>

            {isAdmin && (
              <form
                onSubmit={handleBroadcastGuideUpdate}
                className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    Siarkan Pembaruan Sistem & Panduan (Khusus Admin)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    placeholder="Judul pembaruan (cth: Update Template Surat)"
                    className="sm:col-span-2 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={broadcastLink}
                    onChange={(e) => setBroadcastLink(e.target.value)}
                    className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  >
                    <option value="/panduan">Menu: Panduan Penggunaan (Auto-Sync)</option>
                    {effectiveMenus
                      .filter((m) => m.route !== '/panduan')
                      .map((m) => (
                        <option key={m.id} value={m.route}>
                          Menu: {m.title} ({m.route})
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={broadcastMessage}
                    onChange={(e) => setBroadcastMessage(e.target.value)}
                    placeholder="Ringkasan perubahan atau instruksi untuk pengguna..."
                    className="flex-1 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={broadcasting}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Send size={13} />
                    <span>{broadcasting ? 'Menyiarkan...' : 'Siarkan & Sinkron'}</span>
                  </button>
                </div>
              </form>
            )}

            {liveUpdates.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-center space-y-2">
                <Info size={24} className="mx-auto text-[var(--text-muted)]" />
                <p className="text-sm font-bold text-[var(--text-main)]">Belum ada pemberitahuan terbaru</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Saat ada notifikasi agenda baru, review surat, atau pengumuman admin, daftar pembaruan panduan ini akan terisi otomatis.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {liveUpdates.map((item) => {
                  const mapped = mapNotificationToGuideUpdate(item);
                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {item.category || 'INFORMASI'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.statusTag || 'UPDATE'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDisplayDate(item.createdAt)}</span>
                        </div>
                        <p className="text-sm font-bold text-[var(--text-main)]">{item.title}</p>
                        {item.message && (
                          <p className="text-xs text-[var(--text-muted)] leading-relaxed">{item.message}</p>
                        )}
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          Menu terkait: {mapped.menuTitle} — {mapped.note}
                        </p>
                      </div>

                      <Link
                        to={mapped.route}
                        className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500 text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1 whitespace-nowrap shrink-0 self-start sm:self-center"
                      >
                        <span>Buka Menu</span>
                        <ArrowUpRight size={13} />
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'faq' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-black flex items-center gap-2.5">
                <AlertTriangle size={20} className="text-amber-500" />
                <span>Bantuan & Pertanyaan Umum (FAQ)</span>
              </h2>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Solusi cepat untuk kendala login, aktivasi role PC/PAC/PK/PR, notifikasi, dan peta zona.
              </p>
            </div>

            <div className="space-y-4">
              {filteredFaq.map((item, idx) => (
                <div
                  key={idx}
                  className="p-5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2"
                >
                  <h3 className="text-sm font-bold text-[var(--text-main)]">{item.q}</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-[var(--border-main)] text-xs text-[var(--text-muted)]">
              Kontak dukungan sekretariat: <strong className="text-[var(--text-main)]">arsipdepartemenppk@gmail.com</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
