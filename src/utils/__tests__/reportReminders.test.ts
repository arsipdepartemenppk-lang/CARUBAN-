import { describe, it, expect } from 'vitest';
import { analyzeReportReminders } from '../reportReminders';

describe('analyzeReportReminders', () => {
  const fixedNow = new Date(2026, 4, 10, 9, 0, 0); // 2026-05-10

  it('categorizes today, tomorrow, upcoming, overdue, pending, and excludes completed visits', () => {
    const result = analyzeReportReminders({
      now: fixedNow,
      visitasis: [
        {
          id: 'v-today',
          idPK: 'pk-1',
          targetLembaga: 'PK SMA 1 Mejayan',
          tanggalVisitasi: '2026-05-10',
          waktu: '10:00',
          status: 'Terjadwal',
        },
        {
          id: 'v-tomorrow',
          idPK: 'pk-2',
          targetLembaga: 'PK MAN 4 Madiun',
          tanggalVisitasi: '2026-05-11',
          status: 'Terjadwal',
        },
        {
          id: 'v-upcoming',
          idPK: 'pk-3',
          targetLembaga: 'PK SMK 1 Mejayan',
          tanggalVisitasi: '2026-05-20',
          status: 'Terjadwal',
        },
        {
          id: 'v-far',
          idPK: 'pk-4',
          targetLembaga: 'PK Far Future',
          tanggalVisitasi: '2026-06-15',
          status: 'Terjadwal',
        },
        {
          id: 'v-overdue',
          idPK: 'pk-5',
          targetLembaga: 'PK Overdue',
          tanggalVisitasi: '2026-05-05',
          status: 'Terjadwal',
        },
        {
          id: 'v-pending',
          idPK: 'pk-6',
          targetLembaga: 'PK Pending',
          tanggalVisitasi: '2026-05-12',
          status: 'Tertunda',
        },
        {
          id: 'v-done',
          idPK: 'pk-7',
          targetLembaga: 'PK Selesai',
          tanggalVisitasi: '2026-05-09',
          status: 'Selesai',
        },
      ],
      pks: [
        { id: 'pk-1', namaPK: 'PK SMA 1 Mejayan', zona: 'Zona 1' },
        { id: 'pk-7', namaPK: 'PK Selesai', zona: 'Zona 2' },
        { id: 'pk-unvisited', namaPK: 'PK MA Al-Hikmah', zona: 'Zona 3', noHp: '08123456789' },
      ],
      scheduledReminders: [
        { id: 'r-2', title: 'Rapat B', date: '2026-05-18', type: 'visit' },
        { id: 'r-1', title: 'Rapat A', date: '2026-05-11', type: 'deadline' },
      ],
    });

    expect(result.urgentVisits.map((v) => `${v.id}:${v.urgency}`)).toEqual([
      'v-today:HARI_INI',
      'v-tomorrow:BESOK',
      'v-upcoming:MENDATANG',
    ]);
    expect(result.overdueOrPendingVisits.map((v) => `${v.id}:${v.urgency}`)).toEqual([
      'v-pending:TERTUNDA',
      'v-overdue:TERLEWAT',
    ]);
    expect(result.unvisitedPks).toEqual([
      {
        id: 'pk-unvisited',
        namaPK: 'PK MA Al-Hikmah',
        zona: 'Zona 3',
        contactPhone: '08123456789',
      },
    ]);
    expect(result.personalReminders.map((r) => r.id)).toEqual(['r-1', 'r-2']);
    expect(result.totalActionableCount).toBe(6); // 3 urgent + 2 overdue/pending + 1 unvisited
  });

  it('matches visited PKs by name case-insensitively and handles Firestore-like timestamp objects', () => {
    const result = analyzeReportReminders({
      now: fixedNow,
      visitasis: [
        {
          id: 'v-1',
          targetLembaga: '  pk smk negeri 1 wonoasri ',
          tglVisitasi: { toDate: () => new Date(2026, 4, 10, 14, 0, 0) } as unknown as string,
          timVisitasi: 'Ahmad, Budi',
          status: 'Terjadwal',
        },
      ],
      pks: [
        {
          id: 'pk-99',
          nama: { nama: 'PK SMK Negeri 1 Wonoasri' },
          zona: 'Zona 2',
        },
      ],
    });

    expect(result.urgentVisits).toHaveLength(1);
    expect(result.urgentVisits[0].urgency).toBe('HARI_INI');
    expect(result.urgentVisits[0].timVisitasi).toEqual(['Ahmad', 'Budi']);
    expect(result.unvisitedPks).toHaveLength(0);
  });
});
