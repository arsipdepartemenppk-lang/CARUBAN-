import { describe, expect, it } from 'vitest';
import {
  buildExcerpt,
  CERPEN_TYPES,
  computeAuthorScholarStats,
  computeTopAuthors,
  extractHashtags,
  filterAndSortScholarPosts,
  filterVisiblePosts,
  getSubGenresForCategory,
  getUpcomingAgendas,
  isLiteraryCategory,
  PUISI_TYPES,
  toggleUidInArray,
  type InternalPostItem,
} from '../berandaFeedUtils';
import { ANTOLOGI_SASTRA_BERANDA, isAnthologyPostId } from '../../data/sastraBerandaData';

describe('berandaFeedUtils', () => {
  const nowMs = Date.parse('2026-12-14T10:00:00.000Z');

  it('extracts hashtags from text and extra input without duplicates', () => {
    expect(
      extractHashtags('Puisi pelajar #Aswaja dan #Kaderisasi #aswaja', 'SastraPelajar, Opini')
    ).toEqual(['#Aswaja', '#Kaderisasi', '#SastraPelajar', '#Opini']);
  });

  it('builds a concise single-line excerpt', () => {
    const excerpt = buildExcerpt({
      title: 'Refleksi Pelajar',
      content: 'Bait pertama\ndari puisi panjang yang ditulis untuk kader IPNU IPPNU Cirebon.',
    });
    expect(excerpt).toBe(
      'Bait pertama dari puisi panjang yang ditulis untuk kader IPNU IPPNU Cirebon.'
    );
  });

  it('filters feed posts by publication schedule, category, subGenre, saved, search, and sort order', () => {
    const posts: InternalPostItem[] = [
      {
        id: 'p1',
        authorUid: 'u1',
        authorName: 'Ahmad',
        authorInstitution: 'PK MAN 1 Cirebon',
        title: 'Senja di Pesantren',
        content: 'Di beranda sunyi kita menulis cahaya #Sastra',
        category: 'Puisi',
        subGenre: 'Puisi Religi & Sufistik',
        citationCount: 2,
        readCount: 15,
        likes: ['u2'],
        favorites: ['member1'],
        status: 'published',
        createdAt: '2026-12-14T08:00:00.000Z',
      },
      {
        id: 'p2',
        authorUid: 'admin1',
        authorName: 'Admin',
        content: 'Pengumuman Besok',
        category: 'Informasi',
        status: 'scheduled',
        scheduledAt: '2026-12-15T08:00:00.000Z',
        createdAt: '2026-12-14T09:30:00.000Z',
      },
      {
        id: 'p3',
        authorUid: 'u2',
        authorName: 'Siti',
        authorInstitution: 'PAC Weru',
        title: 'Literasi Pelajar Digital',
        content: 'Esai kritis tentang budaya membaca kader',
        category: 'Esai',
        citationCount: 5,
        readCount: 40,
        likes: ['u1', 'u3'],
        status: 'published',
        createdAt: '2026-12-14T07:00:00.000Z',
      },
      {
        id: 'p4',
        authorUid: 'u3',
        authorName: 'Zaid',
        authorInstitution: 'PP Kempek',
        title: 'Sepeda Onthel Menuju Makesta',
        content: 'Kisah persahabatan pelajar Cirebon di tengah hujan',
        category: 'Cerpen',
        subGenre: 'Persahabatan Pelajar',
        citationCount: 1,
        readCount: 12,
        status: 'published',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
    ];

    const memberVisible = filterVisiblePosts(posts, {
      category: 'Semua',
      currentUid: 'member1',
      isAdmin: false,
      nowMs,
    });
    expect(memberVisible.map((p) => p.id)).toEqual(['p1', 'p3', 'p4']);

    const cerpenSubFiltered = filterAndSortScholarPosts(posts, {
      category: 'Cerpen',
      subGenre: 'Persahabatan Pelajar',
      currentUid: 'member1',
      nowMs,
    });
    expect(cerpenSubFiltered.map((p) => p.id)).toEqual(['p4']);

    const puisiMismatch = filterAndSortScholarPosts(posts, {
      category: 'Puisi',
      subGenre: 'Haiku Pelajar',
      currentUid: 'member1',
      nowMs,
    });
    expect(puisiMismatch).toEqual([]);

    const adminScheduled = filterVisiblePosts(posts, {
      category: 'Terjadwal',
      currentUid: 'admin1',
      isAdmin: true,
      nowMs,
    });
    expect(adminScheduled.map((p) => p.id)).toEqual(['p2']);

    const mostCited = filterAndSortScholarPosts(posts, {
      sort: 'paling_dikutip',
      currentUid: 'member1',
      isAdmin: false,
      nowMs,
    });
    expect(mostCited.map((p) => p.id)).toEqual(['p3', 'p1', 'p4']);

    const savedOnly = filterAndSortScholarPosts(posts, {
      category: 'Tersimpan',
      currentUid: 'member1',
      nowMs,
    });
    expect(savedOnly.map((p) => p.id)).toEqual(['p1']);

    const searched = filterAndSortScholarPosts(posts, {
      search: 'Weru',
      currentUid: 'member1',
      nowMs,
    });
    expect(searched.map((p) => p.id)).toEqual(['p3']);
  });

  it('recognizes Cerpen, Puisi, and Pantun as literary genres and provides sub-genres', () => {
    expect(isLiteraryCategory('Cerpen')).toBe(true);
    expect(isLiteraryCategory('Puisi')).toBe(true);
    expect(isLiteraryCategory('Pantun')).toBe(true);
    expect(isLiteraryCategory('Artikel')).toBe(false);
    expect(getSubGenresForCategory('Cerpen')).toEqual(CERPEN_TYPES);
    expect(getSubGenresForCategory('Puisi')).toEqual(PUISI_TYPES);
    expect(getSubGenresForCategory('Artikel')).toEqual([]);
  });

  it('includes curated anthology works covering all Cerpen and Puisi types', () => {
    const cerpenSubGenres = new Set(
      ANTOLOGI_SASTRA_BERANDA.filter((p) => p.category === 'Cerpen').map((p) => p.subGenre)
    );
    const puisiSubGenres = new Set(
      ANTOLOGI_SASTRA_BERANDA.filter((p) => p.category === 'Puisi').map((p) => p.subGenre)
    );

    CERPEN_TYPES.forEach((sg) => expect(cerpenSubGenres.has(sg)).toBe(true));
    PUISI_TYPES.forEach((sg) => expect(puisiSubGenres.has(sg)).toBe(true));
    ANTOLOGI_SASTRA_BERANDA.forEach((item) => {
      expect(isAnthologyPostId(item.id)).toBe(true);
      expect(item.isAnthology).toBe(true);
    });
  });

  it('computes Google Scholar author metrics and excludes anthology works from kader leaderboard', () => {
    const posts: InternalPostItem[] = [
      {
        id: 'a',
        authorUid: 'u1',
        authorName: 'Ahmad',
        content: 'Karya 1',
        citationCount: 3,
        readCount: 20,
        likes: ['x', 'y'],
        status: 'published',
        createdAt: '2026-12-14T08:00:00.000Z',
      },
      {
        id: 'b',
        authorUid: 'u1',
        authorName: 'Ahmad',
        content: 'Karya 2',
        citationCount: 1,
        readCount: 10,
        likes: ['x'],
        status: 'published',
        createdAt: '2026-12-14T09:00:00.000Z',
      },
      {
        id: 'c',
        authorUid: 'u2',
        authorName: 'Siti',
        content: 'Karya 3',
        citationCount: 6,
        readCount: 50,
        status: 'published',
        createdAt: '2026-12-14T07:00:00.000Z',
      },
      {
        id: 'antologi-puisi-sample',
        authorUid: 'redaksi',
        authorName: 'Redaksi Pustaka Pelajar',
        isAnthology: true,
        content: 'Contoh Antologi',
        citationCount: 99,
        readCount: 500,
        status: 'published',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
    ];

    const u1Stats = computeAuthorScholarStats(posts, 'u1', nowMs);
    expect(u1Stats.worksCount).toBe(2);
    expect(u1Stats.citationsCount).toBe(4);
    expect(u1Stats.readsCount).toBe(30);
    expect(u1Stats.likesCount).toBe(3);

    const top = computeTopAuthors(posts, 5, nowMs);
    expect(top.map((t) => t.uid)).toEqual(['u2', 'u1']);
  });

  it('toggles UIDs immutably for likes and favorites', () => {
    expect(toggleUidInArray(['u1'], 'u2')).toEqual(['u1', 'u2']);
    expect(toggleUidInArray(['u1', 'u2'], 'u1')).toEqual(['u2']);
  });

  it('counts and sorts upcoming agendas excluding completed ones', () => {
    const agendas = [
      { id: 'a1', date: '2026-12-10', status: 'Selesai', title: 'Raker Lalu' },
      { id: 'a2', date: '2026-12-20', status: 'Akan Datang', title: 'Makesta Raya' },
      { id: 'a3', date: '2026-12-15', status: 'Akan Datang', title: 'Rapat Koordinasi' },
      { id: 'a4', date: '2026-12-14', status: 'Berlangsung', title: 'Rapat Harian' },
    ];
    const upcoming = getUpcomingAgendas(agendas, nowMs);
    expect(upcoming.map((a) => a.id)).toEqual(['a4', 'a3', 'a2']);
  });
});
