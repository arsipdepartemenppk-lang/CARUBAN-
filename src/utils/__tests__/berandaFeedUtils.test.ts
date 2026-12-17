import { describe, expect, it } from 'vitest';
import {
  buildExcerpt,
  computeAuthorScholarStats,
  computeTopAuthors,
  extractHashtags,
  filterAndSortScholarPosts,
  filterVisiblePosts,
  getUpcomingAgendas,
  toggleUidInArray,
  type InternalPostItem,
} from '../berandaFeedUtils';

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

  it('filters feed posts by publication schedule, category, saved, search, and sort order', () => {
    const posts: InternalPostItem[] = [
      {
        id: 'p1',
        authorUid: 'u1',
        authorName: 'Ahmad',
        authorInstitution: 'PK MAN 1 Cirebon',
        title: 'Senja di Pesantren',
        content: 'Di beranda sunyi kita menulis cahaya #Sastra',
        category: 'Puisi',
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
    ];

    const memberVisible = filterVisiblePosts(posts, {
      category: 'Semua',
      currentUid: 'member1',
      isAdmin: false,
      nowMs,
    });
    expect(memberVisible.map((p) => p.id)).toEqual(['p1', 'p3']);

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
    expect(mostCited.map((p) => p.id)).toEqual(['p3', 'p1']);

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

  it('computes Google Scholar author metrics and leaderboard', () => {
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
    ];

    const u1Stats = computeAuthorScholarStats(posts, 'u1', nowMs);
    expect(u1Stats.worksCount).toBe(2);
    expect(u1Stats.citationsCount).toBe(4);
    expect(u1Stats.readsCount).toBe(30);
    expect(u1Stats.likesCount).toBe(3);

    const top = computeTopAuthors(posts, 2, nowMs);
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
