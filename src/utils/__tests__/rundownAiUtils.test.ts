import { describe, expect, it } from 'vitest';
import {
  ALLOWED_AGENDA_CATEGORIES,
  ensureValidTimeRange,
  normalizeAgendaCategory,
  normalizeAgendaTime,
  normalizeAiRundownPayload,
} from '../rundownAiUtils';

describe('rundownAiUtils', () => {
  it('normalizes time strings across dot/colon/WIB/hour-only formats', () => {
    expect(normalizeAgendaTime('08.30 WIB')).toBe('08:30');
    expect(normalizeAgendaTime('9:5')).toBe('08:00');
    expect(normalizeAgendaTime('9:05')).toBe('09:05');
    expect(normalizeAgendaTime('14')).toBe('14:00');
    expect(normalizeAgendaTime('25:99')).toBe('23:59');
    expect(normalizeAgendaTime('', '10:00')).toBe('10:00');
  });

  it('prevents inverted start/end time ranges', () => {
    expect(ensureValidTimeRange('14:00', '11:30', 90)).toEqual({
      startTime: '14:00',
      endTime: '15:30',
    });
    expect(ensureValidTimeRange('08:00', '08:00', 60)).toEqual({
      startTime: '08:00',
      endTime: '09:00',
    });
    expect(ensureValidTimeRange('23:40', '00:00', 90)).toEqual({
      startTime: '23:40',
      endTime: '23:59',
    });
  });

  it('maps Indonesian activity keywords into allowed agenda categories', () => {
    expect(ALLOWED_AGENDA_CATEGORIES).toContain(normalizeAgendaCategory('Raker Pengurus'));
    expect(normalizeAgendaCategory('Sidang Pleno Komisi')).toBe('Rapat');
    expect(normalizeAgendaCategory('Peringatan Harlah & Sholawat')).toBe('PHBI');
    expect(normalizeAgendaCategory('Konferancab IV')).toBe('Konferensi');
    expect(normalizeAgendaCategory('ISHOMA & Registrasi')).toBe('Umum');
    expect(normalizeAgendaCategory('Materi Ke-Aswaja-an')).toBe('Kaderisasi');
  });

  it('normalizes alias keys, combined time ranges, clamps days, and sorts chronologically', () => {
    expect(normalizeAiRundownPayload(null, {
      maxDays: 2,
      defaultTitle: 'Test',
      defaultLocation: 'Aula',
      defaultOrganizer: 'PAC',
      defaultTargetParticipants: 'Kader',
    })).toBeNull();

    const parsed = {
      ringkasanAcara: 'Rundown MAKESTA 2 Hari',
      jadwal: [
        {
          hariKe: 'Hari ke-2',
          judul: 'Pembaiatan & Penutupan',
          kategori: 'Kaderisasi',
          jamMulai: '10.00',
          jamSelesai: '09.00', // inverted -> auto corrected to 11:30
          tempat: 'Masjid Agung',
          pemateri: 'Tim Instruktur',
          deskripsi: 'Prosesi baiat kader baru.',
        },
        {
          hari: 1,
          namaSesi: 'Registrasi Peserta',
          kategori: 'Registrasi',
          waktu: '08.00 - 09.00 WIB',
          lokasi: '',
        },
        {
          hari: 5, // exceeds maxDays=2 -> clamped to 2
          namaSesi: 'Penyusunan RTL',
          waktu: '08:00 s/d 09:30',
        },
      ],
    };

    const result = normalizeAiRundownPayload(parsed, {
      maxDays: 2,
      defaultTitle: 'MAKESTA',
      defaultLocation: 'Gedung MWC NU',
      defaultOrganizer: 'PAC IPNU',
      defaultTargetParticipants: 'Santri',
    });

    expect(result).not.toBeNull();
    expect(result!.summary).toBe('Rundown MAKESTA 2 Hari');
    expect(result!.items).toHaveLength(3);

    // Chronological order: Day 1 08:00, Day 2 08:00, Day 2 10:00
    expect(result!.items[0]).toMatchObject({
      dayNumber: 1,
      title: 'Registrasi Peserta',
      category: 'Umum',
      startTime: '08:00',
      endTime: '09:00',
      location: 'Gedung MWC NU',
      organizer: 'PAC IPNU',
      targetParticipants: 'Santri',
    });
    expect(result!.items[1]).toMatchObject({
      dayNumber: 2,
      title: 'Penyusunan RTL',
      startTime: '08:00',
      endTime: '09:30',
    });
    expect(result!.items[2]).toMatchObject({
      dayNumber: 2,
      title: 'Pembaiatan & Penutupan',
      startTime: '10:00',
      endTime: '11:30',
      location: 'Masjid Agung',
      organizer: 'Tim Instruktur',
    });
  });

  it('drops empty titled entries and preserves explicit array payloads', () => {
    const result = normalizeAiRundownPayload(
      [
        { dayNumber: 1, title: '   ' },
        { dayNumber: 1, title: 'Pembukaan', startTime: '09:00', endTime: '10:00' },
      ],
      {
        maxDays: 1,
        defaultTitle: 'Raker',
        defaultLocation: 'Sekretariat',
        defaultOrganizer: 'PC IPNU',
        defaultTargetParticipants: 'Pengurus',
      }
    );
    expect(result).not.toBeNull();
    expect(result!.items).toHaveLength(1);
    expect(result!.items[0].title).toBe('Pembukaan');
  });
});
