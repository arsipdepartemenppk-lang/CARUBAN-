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

const ALLOWED_TAJWID_TAGS = new Set([
  'tajweed',
  'rule',
  'span',
  'endofayah',
  'b',
  'i',
]);

/**
 * Sanitizes Quran API Tajwid HTML so only harmless Tajwid highlighting tags
 * and safe alphanumeric CSS classes remain, blocking scripts/handlers/styles.
 */
export function sanitizeTajweedHtml(rawHtml: unknown): string {
  if (typeof rawHtml !== 'string' || !rawHtml) return '';

  // Remove high-risk block elements completely including their inner payloads
  let cleaned = rawHtml
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|noscript|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*\/?>/gi, '');

  // Filter every remaining HTML tag against an explicit strict allowlist
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9:-]+)([^>]*)>/g, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAJWID_TAGS.has(tag)) {
      return '';
    }

    const isClosing = full.startsWith('</');
    if (isClosing) {
      return `</${tag}>`;
    }

    const classMatch = rawAttrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9_-]+))/i);
    const rawClass = (classMatch?.[1] ?? classMatch?.[2] ?? classMatch?.[3] ?? '')
      .replace(/[^a-zA-Z0-9_-\s]/g, ' ')
      .trim()
      .slice(0, 80);

    const dataMatch = rawAttrs.match(/\bdata-tajweed\s*=\s*(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9_-]+))/i);
    const rawData = (dataMatch?.[1] ?? dataMatch?.[2] ?? dataMatch?.[3] ?? '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);

    const attrs: string[] = [];
    if (rawClass) attrs.push(`class="${rawClass}"`);
    if (rawData) attrs.push(`data-tajweed="${rawData}"`);
    return attrs.length > 0 ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`;
  });

  return cleaned;
}

