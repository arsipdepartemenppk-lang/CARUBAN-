import { Role } from '../types';

export const PERMANENT_ADMIN_DEVELOPER_EMAILS = [
  'arsipdepartemenppk@gmail.com',
  'syifaudina15@gmail.com',
] as const;

export function isPermanentAdminDeveloperEmail(email?: string | null): boolean {
  if (!email) return false;
  return PERMANENT_ADMIN_DEVELOPER_EMAILS.includes(
    email.trim().toLowerCase() as (typeof PERMANENT_ADMIN_DEVELOPER_EMAILS)[number]
  );
}

export const FULL_ADMIN_PERMISSIONS = {
  canManageMembers: true,
  canManageLetters: true,
  canManageAttendance: true,
  canManageCore: true,
  canManageUsers: true,
  canAccessFinancials: true,
};

export const ADMIN_ONLY_ROLES: Role[] = ['admin', 'developer'];
export const PC_OR_ABOVE_ROLES: Role[] = ['admin', 'developer', 'PC'];
export const CORE_REPORTING_ROLES: Role[] = ['admin', 'developer', 'PC', 'PAC', 'PK'];
export const ADMINISTRATION_ROLES: Role[] = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'];
export const PIMPINAN_DIRECTORY_ROLES: Role[] = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR', 'Pengurus'];
export const NON_USER_ROLES: Role[] = [
  'admin',
  'developer',
  'PC',
  'PAC',
  'PK',
  'PR',
  'Pengurus',
  'Anggota',
];
export const ALL_AUTHENTICATED_ROLES: Role[] = [
  ...NON_USER_ROLES,
  'user',
];

const ROLE_LEVEL_RANK: Record<string, number> = {
  admin: 100,
  developer: 100,
  PC: 80,
  PAC: 60,
  PK: 40,
  PR: 30,
  Pengurus: 20,
  Anggota: 10,
  user: 0,
};

export function normalizeRole(role?: string | null): Role {
  if (!role) return 'user';
  return (role in ROLE_LEVEL_RANK ? role : 'user') as Role;
}

export type OrgTier = 'PC' | 'PAC' | 'PK' | 'PR';

const TIER_BY_RANK: { minRank: number; tiers: OrgTier[] }[] = [
  { minRank: ROLE_LEVEL_RANK.PC, tiers: ['PC', 'PAC', 'PK', 'PR'] },
  { minRank: ROLE_LEVEL_RANK.PAC, tiers: ['PAC', 'PK', 'PR'] },
  { minRank: ROLE_LEVEL_RANK.PK, tiers: ['PK', 'PR'] },
  { minRank: ROLE_LEVEL_RANK.PR, tiers: ['PR'] },
];

/**
 * Hanya Admin dan Developer yang berwenang mengedit, menyinkronkan,
 * memverifikasi, atau menghapus data pada database sistem.
 */
export function isAdminOrDeveloper(role?: string | null): boolean {
  return role === 'admin' || role === 'developer';
}

/**
 * Eksklusif untuk akun Developer Sistem atau pemilik utama sistem.
 */
export function isDeveloperRole(role?: string | null, email?: string | null): boolean {
  return role === 'developer' || isPermanentAdminDeveloperEmail(email);
}

export function getRoleRank(role?: string | null): number {
  return ROLE_LEVEL_RANK[normalizeRole(role)] ?? 0;
}

export function isPCOrAbove(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.PC;
}

export function isPACOrAbove(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.PAC;
}

export function isPKOrAbove(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.PK;
}

export function isPROrAbove(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.PR;
}

export function isPengurusOrAbove(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.Pengurus;
}

export function isNonUserRole(role?: string | null): boolean {
  return getRoleRank(role) >= ROLE_LEVEL_RANK.Anggota;
}

export function getAllowedOrgTiers(role?: string | null): OrgTier[] {
  const rank = getRoleRank(role);
  for (const entry of TIER_BY_RANK) {
    if (rank >= entry.minRank) return entry.tiers;
  }
  return [];
}

export function getDefaultOrgTier(role?: string | null): OrgTier {
  return getAllowedOrgTiers(role)[0] || 'PR';
}

export function canCreateAgenda(role?: string | null): boolean {
  return isPROrAbove(role);
}

export function canCreateLetterTemplate(role?: string | null): boolean {
  return isPROrAbove(role);
}

export function canEditOrDeleteDatabase(role?: string | null): boolean {
  return isAdminOrDeveloper(role);
}

export function isPcSekretarisJabatan(jabatan?: string | null): boolean {
  const text = String(jabatan || '').trim();
  if (!text) return false;
  if (/\bwakil\s+sekretaris\b/i.test(text)) return false;
  return /\b(?:sekretaris|sekjen)\b/i.test(text);
}

export interface PublishWorkspaceSkCheckInput {
  role?: string | null;
  userData?: {
    tingkatanPimpinan?: string | null;
    statusPimpinan?: string | null;
    jabatan?: string | null;
    isPcSekretaris?: boolean | null;
  } | null;
  activeMemberships?: Array<{
    workspace_id: string;
    role_workspace?: string | null;
    jabatan?: string | null;
    is_active?: boolean;
  }>;
  activeWorkspacesById?: Map<string, { tingkatan?: string | null; status_sk?: string | null }>;
}

/**
 * Hanya Admin Utama, Developer, atau Pengurus PC dengan jabatan Sekretaris / Sekjen PC
 * yang berwenang menerbitkan dan mengunggah SK Kepengurusan.
 */
export function canPublishWorkspaceSk({
  role,
  userData,
  activeMemberships = [],
  activeWorkspacesById,
}: PublishWorkspaceSkCheckInput): boolean {
  if (isAdminOrDeveloper(role)) return true;

  const isPcAccount =
    role === 'PC' ||
    userData?.tingkatanPimpinan === 'PC' ||
    userData?.statusPimpinan === 'PC';

  if (isPcAccount) {
    if (userData?.isPcSekretaris === true) return true;
    if (isPcSekretarisJabatan(userData?.jabatan)) return true;
  }

  for (const m of activeMemberships) {
    if (m.is_active === false) continue;
    const ws = activeWorkspacesById?.get(m.workspace_id);
    if (!ws || ws.status_sk !== 'active' || ws.tingkatan !== 'PC') continue;
    if (m.role_workspace === 'WAKIL_ADMIN' || isPcSekretarisJabatan(m.jabatan)) {
      return true;
    }
  }

  return false;
}

export function getRoleDisplayName(role?: string | null): string {
  switch (role) {
    case 'admin':
      return 'Administrator';
    case 'developer':
      return 'Developer Sistem';
    case 'PC':
      return 'Pimpinan Cabang (PC)';
    case 'PAC':
      return 'Pimpinan Anak Cabang (PAC)';
    case 'PK':
      return 'Pimpinan Komisariat (PK)';
    case 'PR':
      return 'Pimpinan Ranting (PR)';
    case 'Pengurus':
      return 'Pengurus';
    case 'Anggota':
      return 'Anggota';
    default:
      return 'User';
  }
}
