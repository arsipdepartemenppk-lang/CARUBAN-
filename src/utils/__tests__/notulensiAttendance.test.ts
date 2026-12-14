import { describe, it, expect } from 'vitest';
import {
  buildAgendaAttendanceMatchMap,
  diffUnsyncedAgendaAttendees,
  extractAttendeesFromAgendaRecords,
  formatAttendeeLabel,
  isAttendeePresentInList,
  isPengurusHarianMember,
  mergeUniqueAttendees,
  parseAgendaTimeRange,
  parseAttendeeLabel,
  toggleAttendeeInList,
} from '../notulensiAttendance';
import type { WorkspaceMember } from '../../types/workspace';

describe('notulensiAttendance', () => {
  it('formats and parses attendee labels including nested parentheses', () => {
    const label = formatAttendeeLabel('Ahmad Fauzi', 'Ketua');
    expect(label).toBe('Ahmad Fauzi (Ketua)');
    expect(parseAttendeeLabel(label)).toEqual({
      nama: 'Ahmad Fauzi',
      unsur: 'Ketua',
    });

    expect(parseAttendeeLabel('Budi Santoso (Sekretaris LPP (Cabang))')).toEqual({
      nama: 'Budi Santoso',
      unsur: 'Sekretaris LPP (Cabang)',
    });

    expect(parseAttendeeLabel('Siti Aminah')).toEqual({
      nama: 'Siti Aminah',
      unsur: '',
    });
  });

  it('toggles and deduplicates attendees by normalized name', () => {
    const initial = ['Ahmad Fauzi (Ketua)'];
    expect(isAttendeePresentInList(initial, 'ahmad fauzi')).toBe(true);
    expect(isAttendeePresentInList(initial, 'Siti Aminah')).toBe(false);

    const added = toggleAttendeeInList(initial, 'Siti Aminah', 'Sekretaris');
    expect(added).toEqual(['Ahmad Fauzi (Ketua)', 'Siti Aminah (Sekretaris)']);

    const removed = toggleAttendeeInList(added, 'Ahmad Fauzi', 'Ketua');
    expect(removed).toEqual(['Siti Aminah (Sekretaris)']);

    const merged = mergeUniqueAttendees(added, [
      'ahmad fauzi',
      'Budi Santoso (Bendahara)',
      'Siti Aminah (Sekretaris)',
    ]);
    expect(merged).toEqual([
      'Ahmad Fauzi (Ketua)',
      'Siti Aminah (Sekretaris)',
      'Budi Santoso (Bendahara)',
    ]);
  });

  it('identifies Pengurus Harian members cleanly', () => {
    expect(
      isPengurusHarianMember({
        jabatan: 'Ketua',
        unit_bidang: 'Pengurus Harian',
        role_workspace: 'VALIDATOR_KETUA',
      })
    ).toBe(true);
    expect(
      isPengurusHarianMember({
        jabatan: 'Wakil Sekretaris II',
        unit_bidang: 'Pengurus',
        role_workspace: 'WAKIL_ADMIN',
      })
    ).toBe(true);
    expect(
      isPengurusHarianMember({
        jabatan: 'Koordinator Departemen Kaderisasi',
        unit_bidang: 'Departemen Kaderisasi',
        role_workspace: 'BPH_BIDANG',
      })
    ).toBe(false);
  });

  it('extracts attendees from agenda check-in records and enriches matched SK officers', () => {
    const wsMembers: WorkspaceMember[] = [
      {
        id: 'm1',
        workspace_id: 'ws1',
        nama: 'Ahmad Fauzi',
        nia: '10.20.01.001',
        jabatan: 'Ketua',
        unit_bidang: 'Pengurus Harian',
        role_workspace: 'VALIDATOR_KETUA',
        tupoksi: 'Memimpin organisasi',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2024-01-01',
        access_valid_until: '2026-01-01',
        is_active: true,
      },
    ];

    const extracted = extractAttendeesFromAgendaRecords(
      [
        {
          meetingId: 'ag1',
          memberName: 'Ahmad Fauzi',
          memberNia: '10.20.01.001',
          status: 'Hadir',
        },
        {
          meetingId: 'ag1',
          memberName: 'KH. Muhaimin',
          memberNia: 'GUEST',
          guestOrigin: 'Pembina PC',
          isGuest: true,
          status: 'Hadir',
        },
        {
          meetingId: 'ag1',
          memberName: 'Rizky Izin',
          status: 'Izin',
        },
      ],
      wsMembers
    );

    expect(extracted).toEqual([
      'Ahmad Fauzi (Ketua)',
      'KH. Muhaimin (Pembina PC)',
    ]);
  });

  it('builds agenda check-in match map and computes unsynced attendees while respecting dismissed names', () => {
    const records = [
      {
        meetingId: 'ag1',
        memberName: 'Ahmad Fauzi',
        checkInMethod: 'dynamic_qr_camera',
        scannedAt: '2026-05-12T06:05:00.000Z',
        status: 'Hadir',
      },
      {
        meetingId: 'ag1',
        memberName: 'Siti Aminah',
        checkInMethod: 'public_web_form',
        guestOrigin: 'PAC Weru',
        isGuest: true,
        status: 'Hadir',
      },
      {
        meetingId: 'ag1',
        memberName: 'Deni Kurniawan',
        memberSekolah: 'PK MA NU',
        status: 'Hadir',
      },
    ];

    const matchMap = buildAgendaAttendanceMatchMap(records);
    expect(matchMap.get('ahmad fauzi')?.methodLabel).toBe('QR Dinamis');
    expect(matchMap.get('siti aminah')?.methodLabel).toBe('Presensi Publik');

    const dismissed = new Set(['deni kurniawan']);
    const unsynced = diffUnsyncedAgendaAttendees(
      ['Ahmad Fauzi (Ketua)'],
      records,
      [],
      dismissed
    );
    expect(unsynced).toEqual(['Siti Aminah (PAC Weru)']);
  });

  it('parses agenda time ranges cleanly', () => {
    expect(parseAgendaTimeRange({ startTime: '09:00', endTime: '11:30' })).toEqual({
      start: '09:00',
      end: '11:30',
    });
    expect(parseAgendaTimeRange({ time: '13.30 - 15.45 WIB' })).toEqual({
      start: '13:30',
      end: '15:45',
    });
    expect(parseAgendaTimeRange({ time: '19:00 - Selesai' })).toEqual({
      start: '19:00',
      end: '',
    });
  });
});
