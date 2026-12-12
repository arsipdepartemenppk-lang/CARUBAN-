import { formatDisplayDate, isDateOnlyValue, parseDateSafe } from './dateUtils';
import { toSafeText } from './safeRender';

/**
 * Safely converts any Firestore Timestamp, Date, ISO string, or nested object
 * into a human-readable string so JSX never crashes with React error #130.
 */
export function toReadableDateString(
  value: unknown,
  fallback = '-',
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
): string {
  if (value === null || value === undefined || value === '') return fallback;
  if (!parseDateSafe(value)) {
    const safe = toSafeText(value, fallback);
    return safe || fallback;
  }
  const formatted = formatDisplayDate(value, options);
  if (formatted) return formatted;
  const safe = toSafeText(value, fallback);
  return safe || fallback;
}

export function toReadableDateTimeString(value: unknown, fallback = '-'): string {
  if (value === null || value === undefined || value === '') return fallback;
  const d = parseDateSafe(value);
  if (d && !Number.isNaN(d.getTime())) {
    try {
      return d.toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return d.toISOString();
    }
  }
  return toSafeText(value, fallback) || fallback;
}

export function safeRenderText(value: unknown, fallback = '-'): string {
  return toSafeText(value, fallback);
}

/**
 * Checks whether current time falls within `[accessFrom, accessUntil]`.
 * Returns false if either boundary is invalid or now is outside the window.
 */
export function isWithinAccessWindow(
  accessFrom?: unknown,
  accessUntil?: unknown,
  now: Date = new Date()
): boolean {
  if (!accessFrom || !accessUntil) return false;
  const start = parseDateSafe(accessFrom);
  const end = parseDateSafe(accessUntil);
  if (!start || !end) return false;

  if (isDateOnlyValue(accessFrom)) {
    start.setHours(0, 0, 0, 0);
  }
  if (isDateOnlyValue(accessUntil)) {
    end.setHours(23, 59, 59, 999);
  }

  const nowMs = now.getTime();
  return nowMs >= start.getTime() && nowMs <= end.getTime();
}

export interface SkCountdownInfo {
  status: 'active' | 'expiring_soon' | 'expired' | 'unknown';
  daysRemaining: number | null;
  label: string;
}

export function getSkCountdownInfo(
  tglBerakhirSk?: unknown,
  now: Date = new Date()
): SkCountdownInfo {
  if (!tglBerakhirSk) {
    return { status: 'unknown', daysRemaining: null, label: 'Tanggal berakhir SK belum diatur' };
  }
  const end = parseDateSafe(tglBerakhirSk);
  if (!end) {
    return { status: 'unknown', daysRemaining: null, label: 'Format tanggal SK tidak valid' };
  }

  const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());

  const startUtc = Date.UTC(startDay.getFullYear(), startDay.getMonth(), startDay.getDate());
  const endUtc = Date.UTC(endDay.getFullYear(), endDay.getMonth(), endDay.getDate());
  const daysRemaining = Math.round((endUtc - startUtc) / (1000 * 60 * 60 * 24));

  // If a full timestamp (with time) is on today's date and the time has already passed
  if (daysRemaining === 0 && !isDateOnlyValue(tglBerakhirSk) && end.getTime() < now.getTime()) {
    return {
      status: 'expired',
      daysRemaining: 0,
      label: 'Kedaluwarsa hari ini',
    };
  }

  if (daysRemaining < 0) {
    return {
      status: 'expired',
      daysRemaining,
      label: `Kedaluwarsa ${Math.abs(daysRemaining)} hari lalu`,
    };
  }
  if (daysRemaining === 0) {
    return {
      status: 'expiring_soon',
      daysRemaining: 0,
      label: 'Berakhir hari ini',
    };
  }
  if (daysRemaining <= 45) {
    return {
      status: 'expiring_soon',
      daysRemaining,
      label: `${daysRemaining} hari lagi berakhir`,
    };
  }

  // Compute calendar-exact remaining years, months & days between startDay and endDay
  const addMonthsClamped = (base: Date, monthsToAdd: number): Date => {
    const targetMonthIndex = base.getMonth() + monthsToAdd;
    const targetYear = base.getFullYear() + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const maxDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    return new Date(targetYear, normalizedMonth, Math.min(base.getDate(), maxDay));
  };

  let months =
    (endDay.getFullYear() - startDay.getFullYear()) * 12 +
    (endDay.getMonth() - startDay.getMonth());
  let anchor = addMonthsClamped(startDay, months);
  if (anchor.getTime() > endDay.getTime()) {
    months = Math.max(0, months - 1);
    anchor = addMonthsClamped(startDay, months);
  }
  const remDays = Math.max(
    0,
    Math.round(
      (Date.UTC(endDay.getFullYear(), endDay.getMonth(), endDay.getDate()) -
        Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())) /
        (1000 * 60 * 60 * 24)
    )
  );

  const years = Math.floor(months / 12);
  const remMonths = months % 12;

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} tahun`);
  if (remMonths > 0) parts.push(`${remMonths} bulan`);
  if (remDays > 0) parts.push(`${remDays} hari`);

  const label = parts.length > 0 ? `${parts.join(' ')} lagi` : `${daysRemaining} hari lagi`;

  return {
    status: 'active',
    daysRemaining,
    label,
  };
}

