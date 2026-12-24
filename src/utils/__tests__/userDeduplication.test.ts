import { describe, expect, it } from 'vitest';
import {
  PRIMARY_SYSTEM_ADMIN_UID,
  buildMergedCanonicalPatch,
  groupDuplicateUsersByEmail,
  isSafeDuplicateToDelete,
  isSyntheticAdminDocId,
  normalizeUserEmail,
  selectCanonicalUser,
} from '../userDeduplication';

describe('userDeduplication (1 email = 1 account)', () => {
  it('normalizes email case and whitespace and detects synthetic admin placeholder IDs', () => {
    expect(normalizeUserEmail('  ArsipDepartemenPPK@Gmail.com ')).toBe('arsipdepartemenppk@gmail.com');
    expect(isSyntheticAdminDocId('admin-tetap-arsipdepartemenppk-gmail-com')).toBe(true);
    expect(isSyntheticAdminDocId('PsKdFasIZwTqmTp1IAVk0pS9LBO2')).toBe(false);
  });

  it('prefers primary UID and current auth UID over synthetic placeholder docs', () => {
    const primary = { id: PRIMARY_SYSTEM_ADMIN_UID, email: 'arsipdepartemenppk@gmail.com', role: 'admin' };
    const synthetic = {
      id: 'admin-tetap-arsipdepartemenppk-gmail-com',
      email: 'arsipdepartemenppk@gmail.com',
      role: 'developer',
    };
    const otherUid = { id: 'uid-extra-123', email: 'arsipdepartemenppk@gmail.com', role: 'user' };

    expect(selectCanonicalUser([synthetic, otherUid, primary]).id).toBe(PRIMARY_SYSTEM_ADMIN_UID);
    expect(selectCanonicalUser([synthetic, otherUid], 'uid-extra-123').id).toBe('uid-extra-123');
  });

  it('groups duplicate emails case-insensitively and puts permanent admins first', () => {
    const groups = groupDuplicateUsersByEmail([
      { id: 'u1', email: 'kader@example.com', role: 'user' },
      { id: 'u2', email: 'KADER@example.com', role: 'Pengurus' },
      { id: 'admin-tetap-syifaudina15-gmail-com', email: 'syifaudina15@gmail.com', role: 'admin' },
      { id: 'uid-syifa-real', email: 'Syifaudina15@gmail.com', role: 'admin', memberId: 'm-1' },
      { id: 'uid-syifa-old', email: 'syifaudina15@gmail.com', role: 'user' },
      { id: 'solo', email: 'unique@example.com', role: 'user' },
    ]);

    expect(groups.length).toBe(2);
    expect(groups[0].email).toBe('syifaudina15@gmail.com');
    expect(groups[0].isPermanentAdmin).toBe(true);
    expect(groups[0].canonical.id).toBe('uid-syifa-real');
    expect(groups[0].duplicates.map((d) => d.id)).toEqual([
      'admin-tetap-syifaudina15-gmail-com',
      'uid-syifa-old',
    ]);
    expect(groups[1].email).toBe('kader@example.com');
    expect(groups[1].isPermanentAdmin).toBe(false);
  });

  it('merges non-empty metadata, max poinSkill, and permanent admin privileges safely', () => {
    const canonical = {
      id: PRIMARY_SYSTEM_ADMIN_UID,
      email: 'ArsipDepartemenPPK@gmail.com',
      role: 'admin',
      poinSkill: 40,
      displayName: '',
    };
    const duplicates = [
      {
        id: 'admin-tetap-arsipdepartemenppk-gmail-com',
        email: 'arsipdepartemenppk@gmail.com',
        role: 'developer',
        displayName: 'Admin Utama',
        phoneNumber: '08123456789',
        poinSkill: 100,
        isPcSekretaris: true,
        memberId: 'mem-1',
        nomorIndukAnggota: 'NIA-001',
      },
    ];

    const patch = buildMergedCanonicalPatch(canonical, duplicates);
    expect(patch.email).toBe('arsipdepartemenppk@gmail.com');
    expect(patch.displayName).toBe('Admin Utama');
    expect(patch.phoneNumber).toBe('08123456789');
    expect(patch.poinSkill).toBe(100);
    expect(patch.isPcSekretaris).toBe(true);
    expect(patch.memberId).toBe('mem-1');
    expect(patch.nomorIndukAnggota).toBe('NIA-001');
    expect(patch.role).toBe('developer');
    expect(patch.isPermanentAdminDeveloper).toBe(true);
    expect(patch.isAdminSpecial).toBe(true);
  });

  it('protects canonical, current auth UID, and primary admin UID from deletion', () => {
    const canonical = { id: 'uid-real', email: 'syifaudina15@gmail.com' };
    const dup = { id: 'admin-tetap-syifaudina15-gmail-com', email: 'syifaudina15@gmail.com' };
    const primary = { id: PRIMARY_SYSTEM_ADMIN_UID, email: 'arsipdepartemenppk@gmail.com' };

    expect(isSafeDuplicateToDelete(canonical, canonical, 'uid-real')).toBe(false);
    expect(isSafeDuplicateToDelete(dup, canonical, dup.id)).toBe(false);
    expect(isSafeDuplicateToDelete(primary, canonical, 'uid-other')).toBe(false);
    expect(isSafeDuplicateToDelete(dup, canonical, 'uid-real')).toBe(true);
  });
});
