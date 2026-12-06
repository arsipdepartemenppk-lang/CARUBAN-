import { Timestamp } from 'firebase/firestore';

/**
 * Converts various date formats (ISO string, JS Date, Firestore Timestamp) 
 * into a standard JS Date object.
 */
export function toJSDate(date: any): Date {
  if (!date) return new Date();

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

  // Firestore-like object {seconds, nanoseconds} (happens after project switch or plain JSON)
  if (date && typeof date === 'object' && 'seconds' in date && typeof date.seconds === 'number') {
    const ms = date.seconds * 1000 + (Number(date.nanoseconds) || 0) / 1000000;
    const d = new Date(ms);
    if (!isNaN(d.getTime())) return d;
  }

  // Date object
  if (date instanceof Date) {
    return !isNaN(date.getTime()) ? date : new Date();
  }

  // ISO String, epoch number, or other date string
  try {
    const d = new Date(date);
    if (!isNaN(d.getTime())) return d;
  } catch {
    // Fallback to current date
  }

  return new Date();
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
    const d = toJSDate(date);
    if (isNaN(d.getTime())) return String(date ?? '');
    return d.toLocaleDateString('id-ID', options);
  } catch {
    return String(date ?? '');
  }
}

/**
 * Formats a date to ISO date string (YYYY-MM-DD)
 */
export function toISODateString(date: any): string {
  const d = toJSDate(date);
  if (isNaN(d.getTime())) {
    return new Date().toISOString().split('T')[0];
  }
  return d.toISOString().split('T')[0];
}
