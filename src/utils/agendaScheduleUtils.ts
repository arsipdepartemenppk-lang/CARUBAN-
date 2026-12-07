/**
 * Agenda Schedule & Expiration Utilities for Caruban Core
 * Automatically determines real-time agenda status and locks expired agendas
 * so they cannot be opened for attendance once past their scheduled end time.
 */

export type EffectiveAgendaStatus = 'Akan Datang' | 'Berlangsung' | 'Selesai';

export interface AgendaScheduleInput {
  date?: string;
  time?: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  enforceTime?: boolean;
}

export interface AgendaScheduleWindow {
  dateStr: string;
  startTime: string;
  endTime: string;
  startAt: Date | null;
  endAt: Date | null;
  allowedCheckinStart: Date | null;
}

export interface AgendaScheduleStatus extends AgendaScheduleWindow {
  effectiveStatus: EffectiveAgendaStatus;
  isExpired: boolean;
  isManuallyFinished: boolean;
  isBeforeStart: boolean;
  isBeforeCheckinWindow: boolean;
  isOngoing: boolean;
  isAttendanceOpen: boolean;
  lockReason: string | null;
}

const EARLY_CHECKIN_BUFFER_MS = 45 * 60 * 1000;

function parseAgendaDateLocal(dateStr?: string): Date | null {
  const trimmed = String(dateStr || '').trim().slice(0, 10);
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day, 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseTimePair(raw?: string): [number, number] | null {
  const match = String(raw || '')
    .trim()
    .replace(/\./g, ':')
    .match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Math.min(23, Math.max(0, parseInt(match[1], 10)));
  const m = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  return [h, m];
}

function formatPair([h, m]: [number, number]): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getAgendaScheduleWindow(agenda?: AgendaScheduleInput | null): AgendaScheduleWindow {
  const safe = agenda || {};
  const dateStr = String(safe.date || '').trim().slice(0, 10);
  const timeRangeParts = String(safe.time || '')
    .split(/\s*[-–—]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const rawStart = (safe.startTime || timeRangeParts[0] || '08:00').trim();
  const rawEnd = (safe.endTime || timeRangeParts[1] || '23:59').trim();

  const startPair = parseTimePair(rawStart) || [8, 0];
  const endPair = parseTimePair(rawEnd) || [23, 59];

  const startTime = formatPair(startPair);
  const endTime = formatPair(endPair);

  const baseDate = parseAgendaDateLocal(dateStr);
  if (!baseDate) {
    return {
      dateStr,
      startTime,
      endTime,
      startAt: null,
      endAt: null,
      allowedCheckinStart: null,
    };
  }

  const startAt = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    startPair[0],
    startPair[1],
    0,
    0
  );

  const endAt = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    endPair[0],
    endPair[1],
    59,
    999
  );

  // Overnight agenda support (e.g. 21:00 - 02:00)
  if (endPair[0] * 60 + endPair[1] < startPair[0] * 60 + startPair[1]) {
    endAt.setDate(endAt.getDate() + 1);
  }

  const allowedCheckinStart = new Date(startAt.getTime() - EARLY_CHECKIN_BUFFER_MS);

  return {
    dateStr,
    startTime,
    endTime,
    startAt,
    endAt,
    allowedCheckinStart,
  };
}

export function getAgendaScheduleStatus(
  agenda?: AgendaScheduleInput | null,
  now: Date = new Date()
): AgendaScheduleStatus {
  const safe = agenda || {};
  const window = getAgendaScheduleWindow(safe);
  const nowMs = now.getTime();
  const enforceTime = safe.enforceTime !== false;

  const isManuallyFinished =
    String(safe.status || '')
      .trim()
      .toLowerCase() === 'selesai';

  const isPastEnd = Boolean(window.endAt && nowMs > window.endAt.getTime());
  const isExpired = isManuallyFinished || isPastEnd;

  const isBeforeStart = Boolean(!isExpired && window.startAt && nowMs < window.startAt.getTime());
  const isBeforeCheckinWindow = Boolean(
    !isExpired && window.allowedCheckinStart && nowMs < window.allowedCheckinStart.getTime()
  );

  const isOngoing = Boolean(
    !isExpired &&
      ((window.startAt && window.endAt && nowMs >= window.startAt.getTime() && nowMs <= window.endAt.getTime()) ||
        (!window.endAt && String(safe.status || '').trim() === 'Berlangsung'))
  );

  let effectiveStatus: EffectiveAgendaStatus;
  if (isExpired) {
    effectiveStatus = 'Selesai';
  } else if (
    isOngoing ||
    (String(safe.status || '').trim() === 'Berlangsung' && !isBeforeCheckinWindow)
  ) {
    effectiveStatus = 'Berlangsung';
  } else {
    effectiveStatus = 'Akan Datang';
  }

  const isAttendanceOpen = !isExpired && (!enforceTime || !isBeforeCheckinWindow);

  let lockReason: string | null = null;
  if (isPastEnd) {
    lockReason = `Agenda sudah melewati jadwal (berakhir ${window.dateStr} pukul ${window.endTime} WIB). Presensi otomatis ditutup.`;
  } else if (isManuallyFinished) {
    lockReason = 'Agenda ini telah berstatus Selesai sehingga presensi otomatis ditutup.';
  } else if (enforceTime && isBeforeCheckinWindow) {
    lockReason = `Presensi belum dibuka. Sesi dibuka 45 menit sebelum jadwal (${window.startTime} WIB).`;
  }

  return {
    ...window,
    effectiveStatus,
    isExpired,
    isManuallyFinished,
    isBeforeStart,
    isBeforeCheckinWindow,
    isOngoing,
    isAttendanceOpen,
    lockReason,
  };
}

export function isAgendaExpired(
  agenda?: AgendaScheduleInput | null,
  now: Date = new Date()
): boolean {
  return getAgendaScheduleStatus(agenda, now).isExpired;
}
