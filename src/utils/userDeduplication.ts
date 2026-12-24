import { FULL_ADMIN_PERMISSIONS, isAdminOrDeveloper, isPermanentAdminDeveloperEmail } from './rbac';

export const PRIMARY_SYSTEM_ADMIN_UID = 'PsKdFasIZwTqmTp1IAVk0pS9LBO2';

export interface DeduplicatableUser {
  id: string;
  uid?: string;
  email?: string;
  displayName?: string;
  phoneNumber?: string;
  role?: string;
  banom?: 'IPNU' | 'IPPNU';
  tingkatanPimpinan?: 'PC' | 'PAC' | 'PK' | 'PR';
  asalPimpinan?: string;
  jabatan?: string;
  isPcSekretaris?: boolean;
  namaSekolah?: string;
  photoURL?: string;
  poinSkill?: number;
  statusPimpinan?: string;
  memberId?: string;
  nomorIndukAnggota?: string;
  linkedAt?: string;
  permissions?: object;
  isAdminSpecial?: boolean;
  isPermanentAdminDeveloper?: boolean;
  passwordLastChanged?: string;
  lastLogin?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface DuplicateEmailGroup<T extends DeduplicatableUser = DeduplicatableUser> {
  email: string;
  isPermanentAdmin: boolean;
  canonical: T;
  duplicates: T[];
  all: T[];
}

export function normalizeUserEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function isSyntheticAdminDocId(docId?: string | null): boolean {
  return String(docId || '').startsWith('admin-tetap-');
}

function toTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function scoreUserAsCanonical(u: DeduplicatableUser, currentAuthUid?: string | null): number {
  let score = 0;
  if (currentAuthUid && u.id === currentAuthUid) score += 10000;
  if (u.id === PRIMARY_SYSTEM_ADMIN_UID) score += 8000;
  if (!isSyntheticAdminDocId(u.id)) score += 2000;
  if (u.memberId || u.nomorIndukAnggota) score += 400;
  if (u.role === 'developer') score += 250;
  else if (u.role === 'admin') score += 200;
  else if (u.role === 'PC') score += 120;
  else if (u.role && u.role !== 'user') score += 60;
  if (u.phoneNumber) score += 20;
  if (u.photoURL) score += 10;
  return score;
}

/**
 * Selects the single canonical user document to keep when multiple Firestore docs share the same email.
 */
export function selectCanonicalUser<T extends DeduplicatableUser>(
  group: T[],
  currentAuthUid?: string | null
): T {
  if (group.length <= 1) return group[0];
  return [...group].sort((a, b) => {
    const scoreDiff = scoreUserAsCanonical(b, currentAuthUid) - scoreUserAsCanonical(a, currentAuthUid);
    if (scoreDiff !== 0) return scoreDiff;
    const recentDiff =
      Math.max(toTimestampMs(b.lastLogin), toTimestampMs(b.updatedAt)) -
      Math.max(toTimestampMs(a.lastLogin), toTimestampMs(a.updatedAt));
    if (recentDiff !== 0) return recentDiff;
    return toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt);
  })[0];
}

/**
 * Groups all user docs by normalized email and returns groups that have 2+ documents.
 * Permanent admin emails are ordered first so they are immediately visible.
 */
export function groupDuplicateUsersByEmail<T extends DeduplicatableUser>(
  users: T[],
  currentAuthUid?: string | null
): DuplicateEmailGroup<T>[] {
  const byEmail = new Map<string, T[]>();
  for (const u of users) {
    const key = normalizeUserEmail(u.email);
    if (!key || !key.includes('@')) continue;
    const existing = byEmail.get(key) || [];
    existing.push(u);
    byEmail.set(key, existing);
  }

  const groups: DuplicateEmailGroup<T>[] = [];
  for (const [email, list] of byEmail.entries()) {
    if (list.length < 2) continue;
    const canonical = selectCanonicalUser(list, currentAuthUid);
    const duplicates = list.filter((item) => item.id !== canonical.id);
    groups.push({
      email,
      isPermanentAdmin: isPermanentAdminDeveloperEmail(email),
      canonical,
      duplicates,
      all: list,
    });
  }

  groups.sort((a, b) => {
    if (a.isPermanentAdmin !== b.isPermanentAdmin) return a.isPermanentAdmin ? -1 : 1;
    return b.all.length - a.all.length || a.email.localeCompare(b.email);
  });

  return groups;
}

/**
 * Builds a safe merge patch to preserve useful profile data from duplicate docs
 * before deleting them so zero information is lost during consolidation.
 */
export function buildMergedCanonicalPatch(
  canonical: DeduplicatableUser,
  duplicates: DeduplicatableUser[]
): Record<string, any> {
  const patch: Record<string, any> = {};
  const emailLower = normalizeUserEmail(canonical.email || duplicates.find((d) => d.email)?.email);
  const isPermanent = isPermanentAdminDeveloperEmail(emailLower);

  const pickFirstNonEmpty = (field: keyof DeduplicatableUser) => {
    if (canonical[field] !== undefined && canonical[field] !== null && String(canonical[field]).trim() !== '') {
      return;
    }
    for (const dup of duplicates) {
      const val = dup[field];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        patch[field as string] = val;
        break;
      }
    }
  };

  const fieldsToPreserve: Array<keyof DeduplicatableUser> = [
    'displayName',
    'phoneNumber',
    'photoURL',
    'banom',
    'tingkatanPimpinan',
    'asalPimpinan',
    'jabatan',
    'namaSekolah',
    'statusPimpinan',
    'memberId',
    'nomorIndukAnggota',
    'linkedAt',
    'passwordLastChanged',
  ];
  for (const field of fieldsToPreserve) {
    pickFirstNonEmpty(field);
  }

  if (emailLower && canonical.email !== emailLower) {
    patch.email = emailLower;
  }

  const maxPoin = Math.max(
    Number(canonical.poinSkill || 0),
    ...duplicates.map((d) => Number(d.poinSkill || 0))
  );
  if (Number.isFinite(maxPoin) && maxPoin > Number(canonical.poinSkill || 0)) {
    patch.poinSkill = maxPoin;
  }

  if (!canonical.isPcSekretaris && duplicates.some((d) => d.isPcSekretaris === true)) {
    patch.isPcSekretaris = true;
  }

  if (isPermanent) {
    const hasDeveloperRole =
      canonical.role === 'developer' || duplicates.some((d) => d.role === 'developer');
    const targetRole = hasDeveloperRole ? 'developer' : 'admin';
    if (!isAdminOrDeveloper(canonical.role) || (hasDeveloperRole && canonical.role !== 'developer')) {
      patch.role = targetRole;
    }
    patch.isPermanentAdminDeveloper = true;
    patch.isAdminSpecial = true;
    patch.permissions = FULL_ADMIN_PERMISSIONS;
  } else {
    const hasHigherRole =
      !isAdminOrDeveloper(canonical.role) && duplicates.some((d) => isAdminOrDeveloper(d.role));
    if (hasHigherRole) {
      const donor = duplicates.find((d) => d.role === 'developer') || duplicates.find((d) => d.role === 'admin');
      if (donor) {
        patch.role = donor.role;
        patch.permissions = FULL_ADMIN_PERMISSIONS;
      }
    }
  }

  patch.updatedAt = new Date().toISOString();
  return patch;
}

/**
 * Returns true if a permanent-admin document ID is safe to delete because
 * another canonical account already exists for the same email.
 */
export function isSafeDuplicateToDelete(
  candidate: DeduplicatableUser,
  canonical: DeduplicatableUser,
  currentAuthUid?: string | null
): boolean {
  if (candidate.id === canonical.id) return false;
  if (currentAuthUid && candidate.id === currentAuthUid) return false;
  if (candidate.id === PRIMARY_SYSTEM_ADMIN_UID) return false;
  return true;
}
