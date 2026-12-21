import { describe, expect, it } from 'vitest';
import {
  FAQ_ITEMS,
  FORM_GUIDES,
  HANDBOOK_LAST_UPDATED,
  LOGIN_REGISTER_STEPS,
  MENU_GUIDES,
  ROLE_GUIDES,
  mapNotificationToGuideUpdate,
} from '../../data/panduanData';

describe('panduanData completeness & integrity', () => {
  it('provides complete metadata, login steps, roles, form guides, and FAQs', () => {
    expect(HANDBOOK_LAST_UPDATED.length).toBeGreaterThan(4);
    expect(LOGIN_REGISTER_STEPS.length).toBeGreaterThanOrEqual(4);
    expect(ROLE_GUIDES.length).toBeGreaterThanOrEqual(7);
    expect(FORM_GUIDES.length).toBeGreaterThanOrEqual(8);
    expect(FAQ_ITEMS.length).toBeGreaterThanOrEqual(10);
  });

  it('covers all application menu modules with detailed steps and feature descriptions', () => {
    const expectedRoutes = [
      '/',
      '/anggota',
      '/master-pk',
      '/pk-management',
      '/maps',
      '/visitasi',
      '/laporan',
      '/alquran',
      '/amaliah',
      '/perpustakaan',
      '/kaderisasi',
      '/beasiswa',
      '/marketplace',
      '/agenda',
      '/presensi',
      '/templates',
      '/surat-masuk',
      '/surat-keluar',
      '/core',
      '/core-rules',
      '/leaderboard',
      '/ruang-kerja',
      '/database-pimpinan',
      '/profile',
      '/pengaturan',
      '/panduan',
      '/admin/users',
    ];

    const coveredRoutes = new Set(MENU_GUIDES.map((m) => m.route));
    expectedRoutes.forEach((route) => {
      expect(coveredRoutes.has(route)).toBe(true);
    });

    const ids = new Set<string>();
    MENU_GUIDES.forEach((guide) => {
      expect(ids.has(guide.id)).toBe(false);
      ids.add(guide.id);

      expect(guide.title.trim().length).toBeGreaterThan(2);
      expect(guide.route.startsWith('/')).toBe(true);
      expect(guide.summary.trim().length).toBeGreaterThan(25);
      expect(guide.overview.trim().length).toBeGreaterThan(25);
      expect(guide.allowedRoles.length).toBeGreaterThan(0);
      expect(guide.steps.length).toBeGreaterThanOrEqual(3);
      expect(guide.features.length).toBeGreaterThanOrEqual(2);
      guide.features.forEach((f) => {
        expect(f.name.trim().length).toBeGreaterThan(2);
        expect(f.detail.trim().length).toBeGreaterThan(10);
      });
    });
  });

  it('documents recent features across modules (Template Surat, Notulensi, Sertifikat, Sinkron PK, Favorit)', () => {
    const serialized = JSON.stringify({ MENU_GUIDES, FORM_GUIDES, FAQ_ITEMS }).toLowerCase();
    expect(serialized).toContain('notulensi');
    expect(serialized).toContain('lampiran tambahan');
    expect(serialized).toContain('sertifikat pengkaderan');
    expect(serialized).toContain('master pk');
    expect(serialized).toContain('ruang kerja');
    expect(serialized).toContain('berbintang');
    expect(serialized).toContain('7354');
    expect(serialized).toContain('7455');
  });

  it('maps notification events to the correct guide module', () => {
    expect(mapNotificationToGuideUpdate({ link: '/ruang-kerja', title: 'Notulensi Rapat' }).menuId).toBe(
      'ruang-kerja'
    );
    expect(mapNotificationToGuideUpdate({ link: '/templates', title: 'Lampiran Baru' }).menuId).toBe(
      'templates'
    );
    expect(mapNotificationToGuideUpdate({ category: 'AGENDA', title: 'Raker' }).menuId).toBe('agenda');
    expect(mapNotificationToGuideUpdate({ link: '/master-pk', title: 'Sinkron PK' }).menuId).toBe(
      'master-pk'
    );
    expect(mapNotificationToGuideUpdate({ category: 'DATABASE', title: 'Sertifikat Anggota Baru' }).menuId).toBe(
      'anggota'
    );
    expect(mapNotificationToGuideUpdate({ title: 'Kurikulum Makesta' }).menuId).toBe('kaderisasi');
  });
});
