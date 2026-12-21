export const OFFLINE_GENERAL_PATHS = [
  '/alquran',
  '/amaliah',
  '/perpustakaan',
  '/core-rules',
  '/panduan',
  '/kaderisasi',
  '/beasiswa',
  '/marketplace',
  '/donasi',
] as const;

export function isOfflineGeneralRoute(pathname: string): boolean {
  const normalized = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return OFFLINE_GENERAL_PATHS.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

export interface OfflineUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: string | null;
  banom?: string;
  tingkatanPimpinan?: string;
  poinSkill?: number;
  updatedAt: string;
}

const OFFLINE_USER_STORAGE_KEY = 'caruban_offline_user_meta_v1';

export function saveOfflineUserSummary(summary: OfflineUserSummary): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_USER_STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineUserSummary(): OfflineUserSummary | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.uid === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearOfflineUserSummary(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_USER_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
