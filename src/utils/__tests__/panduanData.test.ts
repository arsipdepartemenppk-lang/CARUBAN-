import fs from 'fs';
import path from 'path';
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
import {
  ALIAS_OR_STANDALONE_ROUTES,
  getEffectiveMenuGuides,
  getLiveAppSyncInfo,
} from '../panduanAutoSync';

describe('panduanData completeness, auto-sync & integrity', () => {
  it('provides complete metadata, login steps, roles, form guides, and FAQs', () => {
    expect(HANDBOOK_LAST_UPDATED.trim().length).toBeGreaterThan(4);
    expect(LOGIN_REGISTER_STEPS.length).toBeGreaterThanOrEqual(4);
    expect(ROLE_GUIDES.length).toBeGreaterThanOrEqual(7);
    expect(FORM_GUIDES.length).toBeGreaterThanOrEqual(11);
    expect(FAQ_ITEMS.length).toBeGreaterThanOrEqual(17);
  });

  it('matches all active authenticated routes in src/App.tsx and covers every module cleanly', () => {
    const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const routeRe = /<Route\s+path=["']([^"']+)["']/g;
    const appRoutes = new Set<string>();
    let match: RegExpExecArray | null;
    while ((match = routeRe.exec(appTsx)) !== null) {
      if (match[1] && match[1] !== '*') {
        appRoutes.add(match[1]);
      }
    }

    const coveredRoutes = new Set(MENU_GUIDES.map((m) => m.route));
    for (const route of appRoutes) {
      if (!ALIAS_OR_STANDALONE_ROUTES.has(route)) {
        expect(coveredRoutes.has(route)).toBe(true);
      }
    }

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

  it('reflects the live Beranda Pustaka & Mimbar Pelajar (no stale Stories feature) and recent modules', () => {
    const berandaGuide = MENU_GUIDES.find((m) => m.id === 'beranda');
    expect(berandaGuide).toBeDefined();
    const berandaText = JSON.stringify(berandaGuide).toLowerCase();

    expect(berandaText).not.toContain('stories 24 jam');
    expect(berandaText).not.toContain('lingkaran stories');
    expect(berandaText).not.toContain('unggah foto story');

    expect(berandaText).toContain('pustaka & mimbar pelajar');
    expect(berandaText).toContain('tulis karya');
    expect(berandaText).toContain('cerpen');
    expect(berandaText).toContain('puisi');
    expect(berandaText).toContain('pantun');
    expect(berandaText).toContain('kutip');
    expect(berandaText).toContain('penulis');
    expect(berandaText).toContain('simpan');
    expect(berandaText).toContain('marketplace pimpinan');

    const serialized = JSON.stringify({
      LOGIN_REGISTER_STEPS,
      ROLE_GUIDES,
      MENU_GUIDES,
      FORM_GUIDES,
      FAQ_ITEMS,
    }).toLowerCase();

    expect(serialized).toContain('notulensi');
    expect(serialized).toContain('lampiran tambahan');
    expect(serialized).toContain('sertifikat pengkaderan');
    expect(serialized).toContain('master pk');
    expect(serialized).toContain('ruang kerja');
    expect(serialized).toContain('berbintang');
    expect(serialized).toContain('7354');
    expect(serialized).toContain('7455');

    expect(serialized).toContain('linktree kaderisasi');
    expect(serialized).toContain('tarik isi linktree');
    expect(serialized).toContain('terbitkan ke linktree');
    expect(serialized).toContain('tarik diklat');
    expect(serialized).toContain('qr hub');
    expect(serialized).toContain('qris');
    expect(serialized).toContain('e-wallet');
    expect(serialized).toContain('nota digital siap lpj');
    expect(serialized).toContain('shopee');
    expect(serialized).toContain('tokopedia');
    expect(serialized).toContain('tiktok shop');
    expect(serialized).toContain('pratinjau sp');
    expect(serialized).toContain('konsideran');
    expect(serialized).toContain('unduh pdf tata aturan');
    expect(serialized).toContain('smtp');
    expect(serialized).toContain('1 email');
  });

  it('auto-detects new APK routes via panduanAutoSync', () => {
    const syncWithoutExtra = getLiveAppSyncInfo(MENU_GUIDES, ['/', '/anggota', '/panduan']);
    expect(syncWithoutExtra.isFullySynced).toBe(true);
    expect(syncWithoutExtra.autoDetectedRoutes).toEqual([]);

    const expanded = getEffectiveMenuGuides(MENU_GUIDES, ['/', '/forum-pelajar']);
    expect(expanded.length).toBe(MENU_GUIDES.length + 1);
    const autoModule = expanded.find((m) => m.route === '/forum-pelajar');
    expect(autoModule).toBeDefined();
    expect(autoModule?.title).toContain('Forum Pelajar');

    const syncWithExtra = getLiveAppSyncInfo(MENU_GUIDES, ['/', '/forum-pelajar']);
    expect(syncWithExtra.autoDetectedRoutes).toEqual(['/forum-pelajar']);
  });

  it('maps notification events to the correct guide module including Beranda & Pengaturan', () => {
    expect(mapNotificationToGuideUpdate({ link: '/', title: 'Cerpen Baru Kader' }).menuId).toBe(
      'beranda'
    );
    expect(mapNotificationToGuideUpdate({ link: '/pengaturan', title: 'Mode Gelap' }).menuId).toBe(
      'pengaturan-notifikasi'
    );
    expect(mapNotificationToGuideUpdate({ link: '/ruang-kerja', title: 'Notulensi Rapat' }).menuId).toBe(
      'ruang-kerja'
    );
    expect(mapNotificationToGuideUpdate({ link: '/templates', title: 'Lampiran Baru' }).menuId).toBe(
      'templates'
    );
    expect(mapNotificationToGuideUpdate({ category: 'AGENDA', title: 'Raker' }).menuId).toBe('agenda');
    expect(mapNotificationToGuideUpdate({ link: '/master-pk', title: 'Pratinjau SP PK' }).menuId).toBe(
      'master-pk'
    );
    expect(mapNotificationToGuideUpdate({ category: 'DATABASE', title: 'Sertifikat Anggota Baru' }).menuId).toBe(
      'anggota'
    );
    expect(mapNotificationToGuideUpdate({ title: 'Kurikulum Makesta' }).menuId).toBe('kaderisasi');
    expect(mapNotificationToGuideUpdate({ title: 'Tautan Linktree Baru' }).menuId).toBe('kaderisasi');
    expect(mapNotificationToGuideUpdate({ title: 'Pembayaran QRIS Marketplace' }).menuId).toBe('marketplace');
    expect(mapNotificationToGuideUpdate({ title: 'PDF Tata Aturan CORE' }).menuId).toBe('core-rules');
    expect(mapNotificationToGuideUpdate({ title: 'Konfigurasi SMTP Email' }).menuId).toBe('admin-users');
  });
});
