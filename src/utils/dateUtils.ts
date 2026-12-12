import { Timestamp } from 'firebase/firestore';

const ID_MONTH_MAP: Record<string, number> = {
  januari: 0,
  jan: 0,
  februari: 1,
  pebruari: 1,
  feb: 1,
  maret: 2,
  mar: 2,
  april: 3,
  apr: 3,
  mei: 4,
  juni: 5,
  jun: 5,
  juli: 6,
  jul: 6,
  agustus: 7,
  agu: 7,
  agt: 7,
  september: 8,
  sep: 8,
  sept: 8,
  oktober: 9,
  okt: 9,
  november: 10,
  nopember: 10,
  nov: 10,
  desember: 11,
  des: 11,
};

/**
 * Returns true if the input represents a calendar date without a time component
 * (e.g. "2026-12-12", "12/12/2026", or "12 Desember 2026").
 */
export function isDateOnlyValue(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return true;
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(trimmed)) return true;
  if (/^\d{1,2}\s+[A-Za-z]+\s+\d{4}$/.test(trimmed)) return true;
  return false;
}

function buildValidatedLocalDate(year: number, monthIndex: number, day: number): Date | null {
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthIndex) ||
    !Number.isFinite(day) ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const d = new Date(year, monthIndex, day);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== monthIndex ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

/**
 * Safely parses Firestore Timestamps, {seconds, nanoseconds}, Date, epoch numbers,
 * date-only ISO strings (parsed in local calendar timezone to avoid UTC off-by-one shifts),
 * DD/MM/YYYY, Indonesian month strings, or ISO datetimes. Returns null when unparseable.
 */
export function parseDateSafe(date: any): Date | null {
  if (date === null || date === undefined || date === '') return null;

  // Firestore Timestamp or duck-typed Timestamp
  if (date instanceof Timestamp || typeof date?.toDate === 'function') {
    try {
      const converted = date.toDate();
      if (converted instanceof Date && !isNaN(converted.getTime())) {
        return converted;
      }
    } catch {
      // Fall through to fallbacks
    }
  }

  // Firestore-like object {seconds, nanoseconds}
  if (date && typeof date === 'object' && 'seconds' in date && typeof date.seconds === 'number') {
    const ms = date.seconds * 1000 + (Number(date.nanoseconds) || 0) / 1000000;
    const d = new Date(ms);
    if (!isNaN(d.getTime())) return d;
  }

  // Date object
  if (date instanceof Date) {
    return !isNaN(date.getTime()) ? new Date(date.getTime()) : null;
  }

  // Epoch number
  if (typeof date === 'number') {
    const d = new Date(date);
    return !isNaN(d.getTime()) ? d : null;
  }

  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (!trimmed) return null;

    // 1. Date-only YYYY-MM-DD -> parse in local calendar coordinates (never UTC midnight!)
    const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateOnly) {
      return buildValidatedLocalDate(
        Number(isoDateOnly[1]),
        Number(isoDateOnly[2]) - 1,
        Number(isoDateOnly[3])
      );
    }

    // 2. DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmyMatch) {
      return buildValidatedLocalDate(
        Number(dmyMatch[3]),
        Number(dmyMatch[2]) - 1,
        Number(dmyMatch[1])
      );
    }

    // 3. Indonesian date string e.g. "17 November 2026" or "7 Nov 2026"
    const idMatch = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
    if (idMatch) {
      const monthIndex = ID_MONTH_MAP[idMatch[2].toLowerCase()];
      if (monthIndex !== undefined) {
        return buildValidatedLocalDate(Number(idMatch[3]), monthIndex, Number(idMatch[1]));
      }
    }

    // 4. Full ISO datetime or RFC string
    try {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) return d;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Converts various date formats (ISO string, JS Date, Firestore Timestamp)
 * into a standard JS Date object, falling back to current date if invalid.
 */
export function toJSDate(date: any): Date {
  return parseDateSafe(date) ?? new Date();
}

/**
 * Formats a date for display in Indonesian format.
 */
export function formatDisplayDate(
  date: any,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  try {
    const d = parseDateSafe(date);
    if (!d || isNaN(d.getTime())) return String(date ?? '');
    return d.toLocaleDateString('id-ID', options);
  } catch {
    return String(date ?? '');
  }
}

/**
 * Formats a date to ISO date string (YYYY-MM-DD).
 * Preserves local calendar date for date-only inputs and UTC date for Z-suffixed timestamps.
 */
export function toISODateString(date: any): string {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    return date.trim();
  }
  const d = parseDateSafe(date);
  if (!d || isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  }
  if (typeof date === 'string' && /Z$/i.test(date.trim())) {
    return d.toISOString().split('T')[0];
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

