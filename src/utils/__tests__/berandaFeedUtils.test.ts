import { describe, expect, it } from 'vitest';
import {
  filterActiveStories,
  filterVisiblePosts,
  getUpcomingAgendas,
  toggleUidInArray,
  type InternalPostItem,
  type StoryItem,
} from '../berandaFeedUtils';

describe('berandaFeedUtils', () => {
  const nowMs = Date.parse('2026-12-14T10:00:00.000Z');

  it('filters out expired 24h stories and protects future scheduled stories except for owner/admin', () => {
    const stories: StoryItem[] = [
      {
        id: 's-expired',
        authorUid: 'u1',
        authorName: 'Kader A',
        mediaUrl: '/api/media/1',
        mediaType: 'image',
        createdAt: '2026-12-12T08:00:00.000Z',
        expiresAt: '2026-12-13T08:00:00.000Z',
      },
      {
        id: 's-active',
        authorUid: 'u2',
        authorName: 'Kader B',
        mediaUrl: '/api/media/2',
        mediaType: 'image',
        createdAt: '2026-12-14T07:00:00.000Z',
        expiresAt: '2026-12-15T07:00:00.000Z',
      },
      {
        id: 's-sched',
        authorUid: 'u3',
        authorName: 'Admin',
        mediaUrl: '/api/media/3',
        mediaType: 'image',
        status: 'scheduled',
        scheduledAt: '2026-12-14T15:00:00.000Z',
        createdAt: '2026-12-14T09:00:00.000Z',
        expiresAt: '2026-12-15T15:00:00.000Z',
      },
    ];

    expect(filterActiveStories(stories, 'u99', false, nowMs).map((s) => s.id)).toEqual([
      's-active',
    ]);
    expect(filterActiveStories(stories, 'u3', false, nowMs).map((s) => s.id)).toEqual([
      's-sched',
      's-active',
    ]);
    expect(filterActiveStories(stories, 'u99', true, nowMs).map((s) => s.id)).toEqual([
      's-sched',
      's-active',
    ]);
  });

  it('filters feed posts by publication schedule and category', () => {
    const posts: InternalPostItem[] = [
      {
        id: 'p1',
        authorUid: 'u1',
        authorName: 'Sekretaris',
        content: 'Rapat Pleno PC',
        category: 'Kegiatan',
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
        authorUid: 'admin1',
        authorName: 'Admin',
        content: 'Jadwal Sudah Lewat',
        category: 'Informasi',
        status: 'scheduled',
        scheduledAt: '2026-12-14T09:00:00.000Z',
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

    const kegiatanOnly = filterVisiblePosts(posts, {
      category: 'Kegiatan',
      currentUid: 'member1',
      isAdmin: false,
      nowMs,
    });
    expect(kegiatanOnly.map((p) => p.id)).toEqual(['p1']);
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
