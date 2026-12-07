import { describe, expect, it, vi, afterEach } from 'vitest';
import { getAgendaScheduleStatus, isAgendaExpired } from '../agendaScheduleUtils';
import { validateAttendanceEligibility } from '../geoUtils';

describe('agendaScheduleUtils automatic expiration & schedule status', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks an agenda as Akan Datang and locked before the 45-minute check-in window', () => {
    const now = new Date(2026, 11, 7, 10, 0, 0); // 10:00
    const status = getAgendaScheduleStatus(
      {
        date: '2026-12-07',
        startTime: '19:30',
        endTime: '22:00',
        status: 'Akan Datang',
        enforceTime: true,
      },
      now
    );

    expect(status.effectiveStatus).toBe('Akan Datang');
    expect(status.isExpired).toBe(false);
    expect(status.isBeforeStart).toBe(true);
    expect(status.isBeforeCheckinWindow).toBe(true);
    expect(status.isAttendanceOpen).toBe(false);
  });

  it('allows check-in during the 45-minute early buffer and while ongoing', () => {
    const earlyBuffer = new Date(2026, 11, 7, 19, 0, 0); // 30m before 19:30
    const statusEarly = getAgendaScheduleStatus(
      {
        date: '2026-12-07',
        startTime: '19:30',
        endTime: '22:00',
        status: 'Akan Datang',
        enforceTime: true,
      },
      earlyBuffer
    );
    expect(statusEarly.isExpired).toBe(false);
    expect(statusEarly.isBeforeCheckinWindow).toBe(false);
    expect(statusEarly.isAttendanceOpen).toBe(true);

    const ongoingNow = new Date(2026, 11, 7, 20, 15, 0);
    const statusOngoing = getAgendaScheduleStatus(
      {
        date: '2026-12-07',
        startTime: '19:30',
        endTime: '22:00',
        status: 'Akan Datang',
        enforceTime: true,
      },
      ongoingNow
    );
    expect(statusOngoing.effectiveStatus).toBe('Berlangsung');
    expect(statusOngoing.isExpired).toBe(false);
    expect(statusOngoing.isOngoing).toBe(true);
    expect(statusOngoing.isAttendanceOpen).toBe(true);
  });

  it('automatically expires an agenda once scheduled date and endTime pass even if stored status is Akan Datang or enforceTime is false', () => {
    const afterEnd = new Date(2026, 11, 7, 17, 1, 0); // 17:01 after 17:00 end
    const agenda = {
      date: '2026-12-07',
      startTime: '08:00',
      endTime: '17:00',
      status: 'Akan Datang',
      enforceTime: false,
      enforceLocation: false,
    };

    const status = getAgendaScheduleStatus(agenda, afterEnd);
    expect(status.isExpired).toBe(true);
    expect(status.effectiveStatus).toBe('Selesai');
    expect(status.isAttendanceOpen).toBe(false);
    expect(status.lockReason).toContain('Presensi otomatis ditutup');
    expect(isAgendaExpired(agenda, afterEnd)).toBe(true);

    vi.useFakeTimers();
    vi.setSystemTime(afterEnd);
    const validation = validateAttendanceEligibility(agenda, null);
    expect(validation.isExpired).toBe(true);
    expect(validation.timeStatus).toBe('after');
    expect(validation.isAllowed).toBe(false);
  });

  it('handles overnight agendas correctly (e.g. 21:00 - 02:00 next day)', () => {
    const agenda = {
      date: '2026-12-07',
      startTime: '21:00',
      endTime: '02:00',
      status: 'Berlangsung',
    };

    const duringOvernight = new Date(2026, 11, 8, 1, 15, 0); // Dec 8 01:15
    expect(isAgendaExpired(agenda, duringOvernight)).toBe(false);
    expect(getAgendaScheduleStatus(agenda, duringOvernight).effectiveStatus).toBe('Berlangsung');

    const afterOvernight = new Date(2026, 11, 8, 2, 1, 0); // Dec 8 02:01
    expect(isAgendaExpired(agenda, afterOvernight)).toBe(true);
    expect(getAgendaScheduleStatus(agenda, afterOvernight).effectiveStatus).toBe('Selesai');
  });

  it('marks manually finished (Selesai) agendas as expired immediately', () => {
    const futureNow = new Date(2026, 11, 7, 9, 0, 0);
    const agenda = {
      date: '2026-12-10',
      startTime: '08:00',
      endTime: '17:00',
      status: 'Selesai',
    };
    expect(isAgendaExpired(agenda, futureNow)).toBe(true);
    expect(getAgendaScheduleStatus(agenda, futureNow).isAttendanceOpen).toBe(false);
  });
});
