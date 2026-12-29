import type { MenuGuideItem } from '../data/panduanData';
import { ALL_AUTHENTICATED_ROLES } from './rbac';

export const ALIAS_OR_STANDALONE_ROUTES = new Set<string>([
  '/login',
  '/verify',
  '/verify/:id',
  '/event-summary/:agendaId',
  '/event-summary/:agendaId/:attendanceId',
  '/presensi/public/:agendaId',
  '/beasiswa/daftar',
  '/beasiswa/daftar/:beasiswaId',
  '/members',
  '/pk',
  '/data-visitasi',
  '/peta',
  '/pelaporan',
  '/donasi',
  '/attendance',
  '/template-surat',
  '/settings',
  '/admin/roles',
  '/admin/hak-akses',
  '/admin/pk',
  '/bagikan',
  '/share',
]);

export const ROUTE_ALIASES_BY_PRIMARY: Record<string, string[]> = {
  '/anggota': ['/members'],
  '/master-pk': ['/pk'],
  '/pk-management': ['/admin/pk'],
  '/visitasi': ['/data-visitasi'],
  '/maps': ['/peta'],
  '/laporan': ['/pelaporan'],
  '/marketplace': ['/donasi'],
  '/presensi': ['/attendance', '/presensi/public/:agendaId', '/event-summary/:agendaId'],
  '/templates': ['/template-surat'],
  '/surat-keluar': ['/verify', '/verify/:id'],
  '/beasiswa': ['/beasiswa/daftar', '/beasiswa/daftar/:beasiswaId'],
  '/pengaturan': ['/settings'],
  '/admin/users': ['/admin/roles', '/admin/hak-akses'],
};

export interface LiveAppSyncInfo {
  editionLabel: string;
  buildIso: string;
  buildSignature: string;
  activeRoutes: string[];
  documentedRoutesCount: number;
  autoDetectedRoutes: string[];
  isFullySynced: boolean;
}

export function getInjectedBuildInfo(): {
  editionLabel: string;
  buildIso: string;
  buildSignature: string;
  activeRoutes: string[];
} {
  const editionLabel =
    typeof __APP_BUILD_EDITION__ !== 'undefined' && __APP_BUILD_EDITION__
      ? __APP_BUILD_EDITION__
      : '27 Desember 2026';

  const buildIso =
    typeof __APP_BUILD_ISO__ !== 'undefined' && __APP_BUILD_ISO__
      ? __APP_BUILD_ISO__
      : '2026-12-27T05:00:00.000Z';

  const buildSignature =
    typeof __APP_BUILD_SIGNATURE__ !== 'undefined' && __APP_BUILD_SIGNATURE__
      ? __APP_BUILD_SIGNATURE__
      : 'Sistem Aktif';

  const activeRoutes =
    typeof __APP_ACTIVE_ROUTES__ !== 'undefined' && Array.isArray(__APP_ACTIVE_ROUTES__)
      ? __APP_ACTIVE_ROUTES__
      : [];

  return {
    editionLabel,
    buildIso,
    buildSignature,
    activeRoutes,
  };
}

function formatRouteTitle(routePath: string): string {
  const slug = routePath
    .replace(/^\/+/, '')
    .replace(/\/:[^/]+/g, '')
    .split('/')
    .filter(Boolean)
    .join(' ');
  if (!slug) return 'Beranda';
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function guessCategoryFromRoute(routePath: string): MenuGuideItem['category'] {
  if (routePath.includes('admin') || routePath.includes('core') || routePath.includes('ruang-kerja')) {
    return 'manajemen';
  }
  if (
    routePath.includes('surat') ||
    routePath.includes('template') ||
    routePath.includes('agenda') ||
    routePath.includes('presensi')
  ) {
    return 'administrasi';
  }
  if (
    routePath.includes('alquran') ||
    routePath.includes('amaliah') ||
    routePath.includes('perpustakaan') ||
    routePath.includes('kaderisasi') ||
    routePath.includes('beasiswa') ||
    routePath.includes('marketplace')
  ) {
    return 'ibadah';
  }
  return 'utama';
}

export function getEffectiveMenuGuides(
  baseGuides: MenuGuideItem[],
  injectedRoutes?: string[]
): MenuGuideItem[] {
  const buildInfo = getInjectedBuildInfo();
  const activeRoutes = injectedRoutes ?? buildInfo.activeRoutes;

  if (!activeRoutes || activeRoutes.length === 0) {
    return baseGuides;
  }

  const coveredRoutes = new Set(baseGuides.map((m) => m.route));
  Object.entries(ROUTE_ALIASES_BY_PRIMARY).forEach(([primary, aliases]) => {
    if (coveredRoutes.has(primary)) {
      aliases.forEach((alias) => coveredRoutes.add(alias));
    }
  });

  const autoAddedGuides: MenuGuideItem[] = [];
  for (const route of activeRoutes) {
    if (!route || route === '*') continue;
    if (ALIAS_OR_STANDALONE_ROUTES.has(route) || coveredRoutes.has(route)) {
      continue;
    }
    coveredRoutes.add(route);
    const title = formatRouteTitle(route);
    const safeId = `auto-${route.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}`;
    autoAddedGuides.push({
      id: safeId || 'auto-module',
      title: `${title} (Modul Terbaru)`,
      route,
      category: guessCategoryFromRoute(route),
      rolesLabel: 'Terdeteksi Otomatis dari Sistem APK',
      allowedRoles: ALL_AUTHENTICATED_ROLES,
      summary: `Modul terbaru aplikasi (${route}) yang otomatis terdeteksi oleh sistem Auto-Sync Panduan Penggunaan pada pembaruan ${buildInfo.editionLabel}.`,
      overview: `Menu ${title} terdaftar aktif di rute sistem ${route}. Panduan ringkas ini dihasilkan otomatis agar pengguna dan administrator langsung memiliki tautan navigasi resmi begitu fitur baru ditambahkan ke aplikasi.`,
      steps: [
        `Buka menu ${title} melalui navigasi aplikasi atau tombol "Buka Menu" (${route}).`,
        'Periksa opsi, filter, atau formulir yang tampil sesuai hak akses akun Anda.',
        'Lihat tab "Pembaruan Otomatis" apabila Admin menyiarkan instruksi operasional khusus untuk modul terbaru ini.',
      ],
      features: [
        {
          name: 'Sinkronisasi Rute Sistem Otomatis',
          detail: `Terdaftar langsung pada router aktif aplikasi (${route}) dan otomatis masuk ke daftar menu Panduan & PDF Manual Book.`,
        },
        {
          name: 'Tautan Akses Langsung & Pembaruan Live',
          detail:
            'Memudahkan kader maupun pengurus langsung membuka modul terbaru tanpa menunggu penyusunan dokumentasi terpisah.',
        },
      ],
      tips: 'Jika ada pengumuman khusus dari Admin mengenai modul baru ini, detailnya otomatis muncul di panel Pembaruan Terbaru.',
    });
  }

  return [...baseGuides, ...autoAddedGuides];
}

export function getLiveAppSyncInfo(
  baseGuides: MenuGuideItem[],
  injectedRoutes?: string[]
): LiveAppSyncInfo {
  const buildInfo = getInjectedBuildInfo();
  const activeRoutes = injectedRoutes ?? buildInfo.activeRoutes;
  const effective = getEffectiveMenuGuides(baseGuides, activeRoutes);
  const autoDetectedRoutes = effective
    .filter((item) => item.id.startsWith('auto-'))
    .map((item) => item.route);

  return {
    editionLabel: buildInfo.editionLabel,
    buildIso: buildInfo.buildIso,
    buildSignature: buildInfo.buildSignature,
    activeRoutes,
    documentedRoutesCount: effective.length,
    autoDetectedRoutes,
    isFullySynced: autoDetectedRoutes.length === 0,
  };
}
