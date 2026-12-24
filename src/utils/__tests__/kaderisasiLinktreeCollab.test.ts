import { describe, it, expect } from 'vitest';
import {
  DEFAULT_LINKTREE_CONFIG,
  buildFirestoreLinktreePayload,
  buildKaderisasiWhatsappShareText,
  buildLinktreeItemFromDiklat,
  getLinksForDiklat,
  getLinksForJenjang,
  inferJenjangFromLink,
  isSafeExternalUrl,
  normalizeLinktreeConfig,
  syncInternalDiklatsAndAgendas,
  upsertLinkInConfig,
  CollaboratedDiklatSummary,
} from '../kaderisasiLinktreeCollab';

const sampleDiklat: CollaboratedDiklatSummary = {
  id: 'dk_makesta_1',
  namaDiklat: 'MAKESTA PAC Palimanan Angkatan IV',
  jenjang: 'MAKESTA',
  penyelenggara: 'PAC IPNU IPPNU Palimanan',
  tanggal: '2026-12-28',
  waktu: '08:00 WIB',
  lokasi: 'Gedung MWC NU Palimanan',
  status: 'Akan Datang',
  linkedAgendaId: 'ag_123',
};

describe('kaderisasiLinktreeCollab', () => {
  it('validates safe external URLs properly', () => {
    expect(isSafeExternalUrl('https://linktr.ee/kaderisasicirebon')).toBe(true);
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    expect(isSafeExternalUrl('mailto:arsip@example.com')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('/relative/path')).toBe(false);
  });

  it('infers jenjang from label, description, or url when not explicitly set', () => {
    expect(
      inferJenjangFromLink({
        label: 'Formulir Pendaftaran LAKMUD Cabang',
        description: '',
        url: 'https://forms.gle/abc',
      })
    ).toBe('LAKMUD');

    expect(
      inferJenjangFromLink({
        label: 'Panduan Umum Kaderisasi',
        description: 'Semua jenjang formal',
        url: 'https://drive.google.com/abc',
        jenjang: 'Semua',
      })
    ).toBe('Semua');

    expect(
      inferJenjangFromLink({
        label: 'Juknis Peserta',
        description: 'Persiapan MAKESTA 2026',
        url: 'https://linktr.ee/a',
        jenjang: 'MAKESTA',
      })
    ).toBe('MAKESTA');
  });

  it('filters links by jenjang while preserving general ("Semua") links afterwards', () => {
    const config = normalizeLinktreeConfig({
      ...DEFAULT_LINKTREE_CONFIG,
      links: [
        {
          id: '1',
          label: 'Modul Umum',
          url: 'https://example.com/umum',
          category: 'Dokumen & Modul',
          enabled: true,
          jenjang: 'Semua',
        },
        {
          id: '2',
          label: 'Daftar LAKMUD',
          url: 'https://example.com/lakmud',
          category: 'Pendaftaran',
          enabled: true,
          jenjang: 'LAKMUD',
        },
        {
          id: '3',
          label: 'Daftar MAKESTA',
          url: 'https://example.com/makesta',
          category: 'Pendaftaran',
          enabled: true,
          jenjang: 'MAKESTA',
        },
        {
          id: '4',
          label: 'Hidden Link',
          url: 'https://example.com/hidden',
          category: 'Lainnya',
          enabled: false,
          jenjang: 'LAKMUD',
        },
      ],
    });

    const lakmudLinks = getLinksForJenjang(config.links, 'LAKMUD');
    expect(lakmudLinks.map((l) => l.id)).toEqual(['2', '1']);

    const makestaLinks = getLinksForJenjang(config.links, 'MAKESTA');
    expect(makestaLinks.map((l) => l.id)).toEqual(['3', '1']);
  });

  it('matches links directly linked to a Diklat first, then by title and jenjang', () => {
    const links = normalizeLinktreeConfig({
      ...DEFAULT_LINKTREE_CONFIG,
      links: [
        {
          id: 'gen_makesta',
          label: 'Panduan MAKESTA',
          url: 'https://example.com/panduan-makesta',
          category: 'Dokumen & Modul',
          enabled: true,
          jenjang: 'MAKESTA',
        },
        {
          id: 'title_match',
          label: 'Grup Peserta Palimanan',
          url: 'https://chat.whatsapp.com/abc',
          category: 'Kontak',
          enabled: true,
          jenjang: 'Semua',
        },
        {
          id: 'direct_match',
          label: 'Pendaftaran Resmi',
          url: 'https://forms.gle/palimanan',
          category: 'Pendaftaran',
          enabled: true,
          jenjang: 'MAKESTA',
          linkedDiklatId: 'dk_makesta_1',
        },
      ],
    }).links;

    const matched = getLinksForDiklat(links, sampleDiklat);
    expect(matched.map((l) => l.id)).toEqual(['direct_match', 'title_match', 'gen_makesta']);
  });

  it('builds a Diklat Linktree item, upserts cleanly, and builds valid Firestore payload', () => {
    const item = buildLinktreeItemFromDiklat({
      diklat: sampleDiklat,
      url: 'https://forms.gle/makesta-palimanan',
      category: 'Pendaftaran',
    });

    expect(item.linkedDiklatId).toBe('dk_makesta_1');
    expect(item.jenjang).toBe('MAKESTA');

    const { nextConfig, mode } = upsertLinkInConfig(DEFAULT_LINKTREE_CONFIG, item);
    expect(mode).toBe('added');
    expect(nextConfig.links[0].linkedDiklatId).toBe('dk_makesta_1');

    const updatedItem = { ...item, label: 'Daftar MAKESTA Palimanan (Update)' };
    const second = upsertLinkInConfig(nextConfig, updatedItem);
    expect(second.mode).toBe('updated');
    expect(second.nextConfig.links.filter((l) => l.linkedDiklatId === 'dk_makesta_1')).toHaveLength(1);

    const payload = buildFirestoreLinktreePayload(second.nextConfig, 'uid_admin_1');
    expect(Object.keys(payload).sort()).toEqual(
      ['avatarUrl', 'bio', 'buttonStyle', 'handle', 'links', 'sourceUrl', 'theme', 'title', 'updatedAt', 'updatedBy'].sort()
    );
    expect(payload.updatedBy).toBe('uid_admin_1');
  });

  it('syncs internal upcoming Diklats and Kaderisasi agendas without duplicates', () => {
    const res1 = syncInternalDiklatsAndAgendas({
      config: DEFAULT_LINKTREE_CONFIG,
      diklats: [
        sampleDiklat,
        {
          ...sampleDiklat,
          id: 'dk_done',
          namaDiklat: 'MAKESTA Lama',
          status: 'Selesai',
          linkedAgendaId: 'ag_done',
        },
      ],
      agendas: [
        {
          id: 'ag_999',
          title: 'Follow Up & RTL Lakmud',
          date: '2026-12-30',
          time: '13:00',
          location: 'PC IPNU Kab. Cirebon',
        },
      ],
      origin: 'https://caruban.app',
    });

    expect(res1.addedCount).toBe(2);
    expect(res1.nextConfig.links.some((l) => l.url === 'https://caruban.app/presensi/public/ag_123')).toBe(true);
    expect(res1.nextConfig.links.some((l) => l.url === 'https://caruban.app/presensi/public/ag_999')).toBe(true);
    expect(res1.nextConfig.links.some((l) => l.linkedDiklatId === 'dk_done')).toBe(false);

    // Re-sync should skip existing URLs
    const res2 = syncInternalDiklatsAndAgendas({
      config: res1.nextConfig,
      diklats: [sampleDiklat],
      agendas: [{ id: 'ag_999', title: 'Follow Up & RTL Lakmud' }],
      origin: 'https://caruban.app',
    });
    expect(res2.addedCount).toBe(0);
    expect(res2.skippedCount).toBe(2);
  });

  it('formats clean WhatsApp share text combining Diklat and Linktree links', () => {
    const item = buildLinktreeItemFromDiklat({
      diklat: sampleDiklat,
      url: 'https://forms.gle/makesta-palimanan',
      category: 'Pendaftaran',
    });
    const { nextConfig } = upsertLinkInConfig(DEFAULT_LINKTREE_CONFIG, item);
    const msg = buildKaderisasiWhatsappShareText({
      config: { ...nextConfig, sourceUrl: 'https://linktr.ee/kaderisasikabcirebon' },
      hubUrl: 'https://caruban.app/kaderisasi?tab=linktree',
      diklat: sampleDiklat,
    });

    expect(msg).toContain('MAKESTA PAC Palimanan Angkatan IV');
    expect(msg).toContain('https://forms.gle/makesta-palimanan');
    expect(msg).toContain('https://linktr.ee/kaderisasikabcirebon');
  });
});
