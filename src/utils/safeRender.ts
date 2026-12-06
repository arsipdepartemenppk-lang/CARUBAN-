import { formatDisplayDate } from './dateUtils';

/**
 * Safely coerces arbitrary Firestore / runtime values into a plain string so
 * React never receives raw objects, Dates, or Timestamps as JSX children.
 */
export function toSafeText(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value || fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback;
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';

  if (value instanceof Date) {
    return !Number.isNaN(value.getTime())
      ? formatDisplayDate(value, { day: 'numeric', month: 'short', year: 'numeric' })
      : fallback;
  }

  if (Array.isArray(value)) {
    const joined = value
      .map((item) => toSafeText(item, ''))
      .filter(Boolean)
      .join(', ');
    return joined || fallback;
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, any>;
    if (typeof obj.toDate === 'function' || ('seconds' in obj && typeof obj.seconds === 'number')) {
      return formatDisplayDate(obj, { day: 'numeric', month: 'short', year: 'numeric' }) || fallback;
    }
    const candidate = obj.label ?? obj.name ?? obj.nama ?? obj.title ?? obj.text ?? obj.value;
    if (candidate !== undefined && typeof candidate !== 'object') {
      return toSafeText(candidate, fallback);
    }
    try {
      const json = JSON.stringify(obj);
      return json && json !== '{}' ? json : fallback;
    } catch {
      return fallback;
    }
  }

  return String(value) || fallback;
}
