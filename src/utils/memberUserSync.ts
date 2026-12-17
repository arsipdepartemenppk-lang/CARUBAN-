import CryptoJS from 'crypto-js';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { decryptData, encryptData, maskEmail } from './securityEncryption';
import { generateAutomaticNIA } from './niaGenerator';
import { isPermanentAdminDeveloperEmail } from './rbac';
import { BanomType, TingkatanPimpinan } from './userOrigin';

export const MEMBER_PII_FIELDS = [
  'namaLengkap',
  'noHp',
  'email',
  'alamatLengkap',
  'alamatSekolah',
  'tempatKaderisasi',
  'tanggalLahir',
] as const;

export function normalizeEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function computeEmailHash(email?: string | null): string {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes('@')) return '';
  return CryptoJS.SHA256(normalized).toString();
}

export function encryptMemberRecord<T extends Record<string, any>>(data: T): T & { _isEncrypted: boolean; emailHash?: string } {
  const encrypted: Record<string, any> = { ...data };
  const plainEmail = normalizeEmail(data.email);
  if (plainEmail) {
    encrypted.emailHash = computeEmailHash(plainEmail);
  }
  MEMBER_PII_FIELDS.forEach((field) => {
    if (data[field]) {
      const { encrypted: cipher } = encryptData(data[field]);
      encrypted[field] = cipher;
    }
  });
  encrypted._isEncrypted = true;
  return encrypted as T & { _isEncrypted: boolean; emailHash?: string };
}

export function decryptMemberRecord<T extends Record<string, any>>(raw: T | null | undefined, id?: string): (T & { id: string }) | null {
  if (!raw) return null;
  const base: Record<string, any> = id ? { id, ...raw } : { ...raw };
  if (!raw._isEncrypted) return base as T & { id: string };
  MEMBER_PII_FIELDS.forEach((field) => {
    if (raw[field]) {
      try {
        base[field] = decryptData(raw[field]);
      } catch {
        // Keep raw value if already plaintext or decryption fails
      }
    }
  });
  return base as T & { id: string };
}

export interface MemberLookupParams {
  uid?: string | null;
  email?: string | null;
  memberId?: string | null;
  nia?: string | null;
}

export async function findMatchingMemberForUser(params: MemberLookupParams): Promise<any | null> {
  const { uid, email, memberId, nia } = params;
  const cleanMemberId = String(memberId || '').trim();
  const cleanNia = String(nia || '').trim();
  const cleanEmail = normalizeEmail(email);
  const emailHash = computeEmailHash(cleanEmail);

  // 1. Direct member document ID
  if (cleanMemberId) {
    try {
      const snap = await getDoc(doc(db, 'members', cleanMemberId));
      if (snap.exists()) {
        return decryptMemberRecord(snap.data(), snap.id);
      }
    } catch {
      // Continue fallbacks
    }
  }

  // 2. Indexed link by Firebase UID
  if (uid) {
    try {
      const qUid = query(collection(db, 'members'), where('userId', '==', uid), limit(1));
      const snapUid = await getDocs(qUid);
      if (!snapUid.empty) {
        return decryptMemberRecord(snapUid.docs[0].data(), snapUid.docs[0].id);
      }
    } catch {
      // Continue fallbacks
    }
  }

  // 3. Indexed link by NIA (Primary, Pusat, or Cabang)
  if (cleanNia) {
    for (const fieldName of ['nomorIndukAnggota', 'niaPusat', 'niaCabang'] as const) {
      try {
        const qNia = query(collection(db, 'members'), where(fieldName, '==', cleanNia), limit(1));
        const snapNia = await getDocs(qNia);
        if (!snapNia.empty) {
          return decryptMemberRecord(snapNia.docs[0].data(), snapNia.docs[0].id);
        }
      } catch {
        // Continue fallbacks
      }
    }
  }

  // 4. Indexed link by deterministic emailHash
  if (emailHash) {
    try {
      const qHash = query(collection(db, 'members'), where('emailHash', '==', emailHash), limit(1));
      const snapHash = await getDocs(qHash);
      if (!snapHash.empty) {
        return decryptMemberRecord(snapHash.docs[0].data(), snapHash.docs[0].id);
      }
    } catch {
      // Continue fallbacks
    }
  }

  // 5. Fallback scan for legacy encrypted member records without emailHash/userId
  if (cleanEmail || cleanNia) {
    try {
      const scanSnap = await getDocs(query(collection(db, 'members'), limit(500)));
      for (const d of scanSnap.docs) {
        const decrypted = decryptMemberRecord(d.data(), d.id);
        if (!decrypted) continue;
        const memberEmail = normalizeEmail(decrypted.email);
        const memberNias = [
          decrypted.nomorIndukAnggota,
          decrypted.niaPusat,
          decrypted.niaCabang,
        ]
          .map((n) => String(n || '').trim())
          .filter(Boolean);
        if ((cleanEmail && memberEmail && memberEmail === cleanEmail) || (cleanNia && memberNias.includes(cleanNia))) {
          return decrypted;
        }
      }
    } catch {
      // Ignore fallback scan errors
    }
  }

  return null;
}

export async function linkUserAndMember(options: {
  uid: string;
  userEmail?: string | null;
  userData?: any;
  memberDocId: string;
  memberData: any;
  isAdminActor?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { uid, userEmail, userData, memberDocId, memberData, isAdminActor = false } = options;

  // Prevent non-admin users from claiming a member record already claimed by another user
  const existingOwner = String(memberData?.userId || '').trim();
  if (!isAdminActor && existingOwner && existingOwner !== uid) {
    return {
      ok: false,
      error: 'Data anggota dengan NIA ini sudah terhubung ke akun pengguna lain. Hubungi Admin jika ini keliru.',
    };
  }

  const now = new Date().toISOString();
  const validTingkatan = ['PC', 'PAC', 'PK', 'PR'].includes(memberData?.statusPimpinan)
    ? (memberData.statusPimpinan as TingkatanPimpinan)
    : undefined;
  const validBanom = ['IPNU', 'IPPNU'].includes(memberData?.organisasi)
    ? (memberData.organisasi as BanomType)
    : undefined;

  const userPatch: Record<string, any> = {
    updatedAt: now,
  };

  if (isAdminActor || !userData?.memberId) {
    userPatch.memberId = memberDocId;
    userPatch.linkedAt = now;
  }
  const resolvedPrimaryNia = String(
    memberData?.nomorIndukAnggota || memberData?.niaCabang || memberData?.niaPusat || ''
  ).trim();
  if (resolvedPrimaryNia && (isAdminActor || !userData?.nomorIndukAnggota)) {
    userPatch.nomorIndukAnggota = resolvedPrimaryNia.slice(0, 80);
  }
  if (validBanom && (isAdminActor || !userData?.banom)) {
    userPatch.banom = validBanom;
  }
  if (validTingkatan && (isAdminActor || !userData?.tingkatanPimpinan)) {
    userPatch.tingkatanPimpinan = validTingkatan;
  }
  if (memberData?.namaSekolah && (isAdminActor || !userData?.asalPimpinan)) {
    userPatch.asalPimpinan = String(memberData.namaSekolah).slice(0, 160);
  }
  if (memberData?.namaSekolah && (isAdminActor || !userData?.namaSekolah)) {
    userPatch.namaSekolah = String(memberData.namaSekolah).slice(0, 160);
  }
  if (memberData?.statusPimpinan && (isAdminActor || !userData?.statusPimpinan)) {
    userPatch.statusPimpinan = String(memberData.statusPimpinan).slice(0, 40);
  }
  if (isAdminActor && memberData?.namaLengkap && !userData?.displayName) {
    userPatch.displayName = String(memberData.namaLengkap).slice(0, 160);
  }
  if (isAdminActor && memberData?.noHp && !userData?.phoneNumber) {
    userPatch.phoneNumber = String(memberData.noHp).slice(0, 40);
  }
  if (
    isAdminActor &&
    !isPermanentAdminDeveloperEmail(userEmail || userData?.email) &&
    (!userData?.role || userData.role === 'user')
  ) {
    userPatch.role = 'Anggota';
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), userPatch, { merge: true });

  const emailHash = computeEmailHash(userEmail || userData?.email || memberData?.email);
  const memberPatch: Record<string, any> = {
    userId: uid,
    linkedEmailMasked: maskEmail(userEmail || userData?.email),
    updatedAt: now,
  };
  if (emailHash) {
    memberPatch.emailHash = emailHash;
  }

  if (isAdminActor || !existingOwner) {
    batch.update(doc(db, 'members', memberDocId), memberPatch);
  }

  await batch.commit();

  return { ok: true };
}

export async function syncUserToLinkedMember(options: {
  uid: string;
  memberId: string;
  memberIsEncrypted?: boolean;
  namaLengkap?: string;
  noHp?: string;
  alamatLengkap?: string;
  minatBakat?: string[];
  foto?: string;
}): Promise<void> {
  const {
    uid,
    memberId,
    memberIsEncrypted = true,
    namaLengkap,
    noHp,
    alamatLengkap,
    minatBakat,
    foto,
  } = options;

  if (!uid || !memberId) return;

  const payload: Record<string, any> = {
    updatedAt: new Date().toISOString(),
    updatedBy: uid,
  };

  const wrap = (val: any) => (memberIsEncrypted ? encryptData(val).encrypted : val);

  if (namaLengkap !== undefined && namaLengkap.trim()) {
    payload.namaLengkap = wrap(namaLengkap.trim());
  }
  if (noHp !== undefined) {
    payload.noHp = wrap(noHp.trim());
  }
  if (alamatLengkap !== undefined) {
    payload.alamatLengkap = wrap(alamatLengkap.trim());
  }
  if (minatBakat !== undefined) {
    payload.minatBakat = minatBakat.slice(0, 20);
  }
  if (foto !== undefined && foto) {
    payload.foto = foto;
    payload.fotoUrl = foto;
  }

  if (memberIsEncrypted) {
    payload._isEncrypted = true;
  }

  await updateDoc(doc(db, 'members', memberId), payload);
}

export async function syncMemberToLinkedUser(options: {
  memberId: string;
  memberPlainData: {
    userId?: string;
    namaLengkap?: string;
    noHp?: string;
    email?: string;
    nomorIndukAnggota?: string;
    niaCabang?: string;
    niaPusat?: string;
    organisasi?: string;
    statusPimpinan?: string;
    namaSekolah?: string;
    foto?: string;
  };
}): Promise<boolean> {
  const { memberId, memberPlainData } = options;
  let targetUid = String(memberPlainData.userId || '').trim();

  if (!targetUid && memberPlainData.email) {
    try {
      const q = query(
        collection(db, 'users'),
        where('email', '==', memberPlainData.email.trim()),
        limit(1)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        targetUid = snap.docs[0].id;
      }
    } catch {
      // Ignore lookup error
    }
  }

  if (!targetUid) return false;

  try {
    const userRef = doc(db, 'users', targetUid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return false;
    const existing = userSnap.data() || {};

    const validBanom = ['IPNU', 'IPPNU'].includes(String(memberPlainData.organisasi || ''))
      ? memberPlainData.organisasi
      : existing.banom;
    const validTingkatan = ['PC', 'PAC', 'PK', 'PR'].includes(String(memberPlainData.statusPimpinan || ''))
      ? memberPlainData.statusPimpinan
      : existing.tingkatanPimpinan;

    const patch: Record<string, any> = {
      memberId,
      updatedAt: new Date().toISOString(),
    };
    const primaryNia = String(
      memberPlainData.nomorIndukAnggota || memberPlainData.niaCabang || memberPlainData.niaPusat || ''
    ).trim();
    if (primaryNia) {
      patch.nomorIndukAnggota = primaryNia.slice(0, 80);
    }
    if (memberPlainData.namaLengkap) {
      patch.displayName = String(memberPlainData.namaLengkap).slice(0, 160);
    }
    if (memberPlainData.noHp) {
      patch.phoneNumber = String(memberPlainData.noHp).slice(0, 40);
    }
    if (validBanom) {
      patch.banom = validBanom;
    }
    if (validTingkatan) {
      patch.tingkatanPimpinan = validTingkatan;
    }
    if (memberPlainData.statusPimpinan) {
      patch.statusPimpinan = String(memberPlainData.statusPimpinan).slice(0, 40);
    }
    if (memberPlainData.namaSekolah) {
      patch.namaSekolah = String(memberPlainData.namaSekolah).slice(0, 160);
      patch.asalPimpinan = String(memberPlainData.namaSekolah).slice(0, 160);
    }
    if (memberPlainData.foto) {
      patch.photoURL = memberPlainData.foto;
    }

    await updateDoc(userRef, patch);

    if (memberPlainData.userId !== targetUid) {
      await updateDoc(doc(db, 'members', memberId), {
        userId: targetUid,
        linkedEmailMasked: maskEmail(existing.email || memberPlainData.email),
      }).catch(() => {});
    }
    return true;
  } catch (err) {
    console.warn('Non-blocking member-to-user sync notice:', err);
    return false;
  }
}

export async function createMemberFromUser(options: {
  targetUser: {
    id: string;
    email?: string;
    displayName?: string;
    phoneNumber?: string;
    banom?: string;
    tingkatanPimpinan?: string;
    asalPimpinan?: string;
    namaSekolah?: string;
    statusPimpinan?: string;
    photoURL?: string;
    role?: string;
  };
  existingNias: string[];
  adminUid?: string;
}): Promise<{ memberId: string; nia: string }> {
  const { targetUser, existingNias, adminUid } = options;
  const rawTingkatan = String(targetUser.tingkatanPimpinan || targetUser.statusPimpinan || 'PK');
  const statusPimpinan: 'PC' | 'PAC' | 'PK' | 'PR' | 'Anggota' = ['PC', 'PAC', 'PK', 'PR', 'Anggota'].includes(rawTingkatan)
    ? (rawTingkatan as any)
    : 'PK';
  const organisasi: 'IPNU' | 'IPPNU' = targetUser.banom === 'IPPNU' ? 'IPPNU' : 'IPNU';
  const generatedNia = generateAutomaticNIA({
    statusPimpinan,
    existingNias,
  });

  const now = new Date().toISOString();
  const encryptedPayload = encryptMemberRecord({
    namaLengkap: targetUser.displayName || targetUser.email?.split('@')[0] || 'Anggota',
    nomorIndukAnggota: generatedNia,
    niaCabang: generatedNia,
    niaPusat: '',
    noHp: targetUser.phoneNumber || '',
    email: targetUser.email || '',
    namaSekolah: targetUser.asalPimpinan || targetUser.namaSekolah || 'PC IPNU IPPNU Kab. Cirebon',
    alamatSekolah: '',
    alamatLengkap: 'Kabupaten Cirebon',
    statusPimpinan,
    organisasi,
    jenjangKaderisasi: 'Belum Kaderisasi',
    waktuKaderisasi: '',
    tempatKaderisasi: '',
    kelasTingkat: '-',
    tanggalLahir: '',
    minatBakat: ['Organisasi'],
    foto: targetUser.photoURL || '',
    fotoUrl: targetUser.photoURL || '',
    lat: -6.7372,
    lng: 108.5507,
    statusKeanggotaan: targetUser.role === 'Pengurus' || ['PC', 'PAC', 'PK', 'PR'].includes(String(targetUser.role))
      ? 'Pengurus'
      : 'Aktif',
    userId: targetUser.id,
    linkedEmailMasked: maskEmail(targetUser.email),
    createdAt: now,
    createdBy: adminUid || 'admin',
    updatedAt: now,
    updatedBy: adminUid || 'admin',
  });

  const memberRef = doc(collection(db, 'members'));
  const batch = writeBatch(db);
  batch.set(memberRef, encryptedPayload);
  batch.set(
    doc(db, 'users', targetUser.id),
    {
      memberId: memberRef.id,
      nomorIndukAnggota: generatedNia,
      banom: organisasi,
      ...(['PC', 'PAC', 'PK', 'PR'].includes(statusPimpinan) ? { tingkatanPimpinan: statusPimpinan } : {}),
      asalPimpinan: targetUser.asalPimpinan || targetUser.namaSekolah || 'PC IPNU IPPNU Kab. Cirebon',
      namaSekolah: targetUser.asalPimpinan || targetUser.namaSekolah || 'PC IPNU IPPNU Kab. Cirebon',
      statusPimpinan,
      linkedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );
  await batch.commit();

  return { memberId: memberRef.id, nia: generatedNia };
}

export async function unlinkUserAndMember(options: {
  uid: string;
  memberId?: string | null;
}): Promise<void> {
  const { uid, memberId } = options;
  const now = new Date().toISOString();
  const tasks: Promise<any>[] = [
    updateDoc(doc(db, 'users', uid), {
      memberId: deleteField(),
      nomorIndukAnggota: deleteField(),
      linkedAt: deleteField(),
      updatedAt: now,
    }),
  ];

  if (memberId) {
    tasks.push(
      updateDoc(doc(db, 'members', memberId), {
        userId: deleteField(),
        linkedEmailMasked: deleteField(),
        updatedAt: now,
      }).catch((err) => {
        console.warn('Non-blocking member unlink notice:', err);
      })
    );
  }

  await Promise.all(tasks);
}
