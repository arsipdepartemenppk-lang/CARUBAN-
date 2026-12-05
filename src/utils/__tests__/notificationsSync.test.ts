import { describe, expect, it } from 'vitest';
import {
  normalizeWhatsAppNumber,
  isValidWhatsAppNumber,
  formatWhatsAppDisplay,
  buildWhatsAppLink,
  buildSuratReviewWhatsAppMessage,
} from '../whatsappUtils';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isWithinQuietHours,
  isNotificationRelevantToUser,
  filterRelevantNotifications,
  batchNotifications,
} from '../adminNotificationService';

describe('whatsappUtils', () => {
  it('normalizes Indonesian phone formats to 628xxx', () => {
    expect(normalizeWhatsAppNumber('0812-3456-7890')).toBe('6281234567890');
    expect(normalizeWhatsAppNumber('+62 812 3456 7890')).toBe('6281234567890');
    expect(normalizeWhatsAppNumber('62081234567890')).toBe('6281234567890');
    expect(normalizeWhatsAppNumber('81234567890')).toBe('6281234567890');
    expect(normalizeWhatsAppNumber('123')).toBe('');
  });

  it('validates and formats WhatsApp numbers properly', () => {
    expect(isValidWhatsAppNumber('08561234567')).toBe(true);
    expect(isValidWhatsAppNumber('abc')).toBe(false);
    expect(formatWhatsAppDisplay('081234567890')).toContain('+62 812-3456-7890');
  });

  it('builds safe wa.me link with encoded template text', () => {
    const msg = buildSuratReviewWhatsAppMessage({
      status: 'Diterima',
      nomorSurat: '012/PC/A/2026',
      perihal: 'Permohonan SK',
      namaPengirim: 'Rekan Ahmad',
      alasan: 'Lengkap sesuai PD/PRT',
    });
    const url = buildWhatsAppLink('081234567890', msg);
    expect(url.startsWith('https://wa.me/6281234567890?text=')).toBe(true);
    expect(decodeURIComponent(url.split('?text=')[1])).toContain('DISETUJUI / DITERIMA');
  });
});

describe('adminNotificationService filtering, quiet hours, and batching', () => {
  it('evaluates same-day and overnight quiet hours accurately', () => {
    const overnightPrefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      quietHours: true,
      quietStart: '22:00',
      quietEnd: '07:00',
    };
    expect(isWithinQuietHours(overnightPrefs, new Date('2026-06-01T23:30:00'))).toBe(true);
    expect(isWithinQuietHours(overnightPrefs, new Date('2026-06-01T05:15:00'))).toBe(true);
    expect(isWithinQuietHours(overnightPrefs, new Date('2026-06-01T14:00:00'))).toBe(false);

    const daytimePrefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      quietHours: true,
      quietStart: '12:00',
      quietEnd: '13:30',
    };
    expect(isWithinQuietHours(daytimePrefs, new Date('2026-06-01T12:45:00'))).toBe(true);
    expect(isWithinQuietHours(daytimePrefs, new Date('2026-06-01T15:00:00'))).toBe(false);
  });

  it('isolates private targetEmail/targetUserId notifications from other users', () => {
    const privateNotif = {
      id: 'n1',
      title: 'Surat Diterima',
      message: 'Permohonan Anda diterima',
      category: 'PERSURATAN',
      statusTag: 'DISETUJUI',
      targetRole: 'user',
      targetUserId: 'uid-a',
      targetEmail: 'rekan.a@example.com',
    };

    expect(
      isNotificationRelevantToUser(privateNotif, {
        uid: 'uid-a',
        role: 'PK',
        email: 'rekan.a@example.com',
      })
    ).toBe(true);

    expect(
      isNotificationRelevantToUser(privateNotif, {
        uid: 'uid-b',
        role: 'admin',
        email: 'admin@example.com',
      })
    ).toBe(false);
  });

  it('filters by banom, role/tier, category preferences, and dismissedBy', () => {
    const ipnuNotif = {
      id: 'n2',
      title: 'Agenda IPNU',
      message: 'Rapat Pimpinan IPNU',
      category: 'AGENDA',
      statusTag: 'AGENDA_BARU',
      targetRole: 'all',
      targetBanom: 'IPNU',
      readBy: ['u1'],
      dismissedBy: [],
    };
    const visitasiNotif = {
      id: 'n3',
      title: 'Visitasi PK',
      message: 'Visitasi terjadwal',
      category: 'VISITASI',
      statusTag: 'VISITASI_BARU',
      targetRole: 'pengurus',
      targetRoles: ['admin', 'PC', 'PAC', 'PK'],
      dismissedBy: ['u2'],
    };

    const resU1 = filterRelevantNotifications([ipnuNotif, visitasiNotif], {
      uid: 'u1',
      role: 'PK',
      banom: 'IPPNU',
      prefs: DEFAULT_NOTIFICATION_PREFERENCES,
    });
    // u1 is IPPNU so IPNU-only agenda is hidden; visitasiNotif targets PK so visible and unread
    expect(resU1.map((n) => n.id)).toEqual(['n3']);
    expect(resU1[0].read).toBe(false);

    const resU2 = filterRelevantNotifications([ipnuNotif, visitasiNotif], {
      uid: 'u2',
      role: 'PC',
      banom: 'IPNU',
      prefs: { ...DEFAULT_NOTIFICATION_PREFERENCES, enableAgenda: false },
    });
    // Agenda disabled in prefs, visitasiNotif dismissed by u2
    expect(resU2).toEqual([]);
  });

  it('batches repeated notifications on the same day into digest groups preserving per-user read state', () => {
    const day = '2026-06-10T08:00:00.000Z';
    const items = Array.from({ length: 6 }, (_, idx) => ({
      id: `d${idx}`,
      title: 'Agenda Baru: Rapat Zona',
      message: `Detail ${idx}`,
      createdAt: day,
      readBy: idx < 4 ? ['u1'] : [],
    }));

    const batched = batchNotifications(items, 'u1');
    expect(batched).toHaveLength(1);
    expect(batched[0].isDigest).toBe(true);
    expect(batched[0].originalIds).toHaveLength(6);
    expect(batched[0].read).toBe(false);
    expect(batched[0].message).toContain('2 belum dibaca');
  });
});
