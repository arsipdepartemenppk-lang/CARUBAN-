import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  VALID_PUBLIC_VERIFICATION_ID_REGEX,
  buildPublicVerificationPayload,
  buildPublicVerificationSlug,
  parseFirestoreRestDocument,
  parseFirestoreRestValue,
  type PublicVerificationRecord,
  type PublicVerificationSource,
} from './publicVerificationPure';

export {
  buildPublicVerificationPayload,
  buildPublicVerificationSlug,
  parseFirestoreRestDocument,
  parseFirestoreRestValue,
  type PublicVerificationRecord,
  type PublicVerificationSource,
};

export async function syncPublicVerificationRecord(
  input: Parameters<typeof buildPublicVerificationPayload>[0]
): Promise<{ ok: boolean; slug: string | null }> {
  const payload = buildPublicVerificationPayload(input);
  if (!payload) return { ok: false, slug: null };
  try {
    await setDoc(doc(db, 'public_verifications', payload.slug), payload);
    return { ok: true, slug: payload.slug };
  } catch (err) {
    console.warn('Public verification mirror sync notice:', err);
    return { ok: false, slug: payload.slug };
  }
}

export async function deletePublicVerificationRecord(nomorSuratOrSlug?: string | null): Promise<void> {
  const slug = buildPublicVerificationSlug(String(nomorSuratOrSlug || ''));
  if (!slug || !VALID_PUBLIC_VERIFICATION_ID_REGEX.test(slug)) return;
  try {
    await deleteDoc(doc(db, 'public_verifications', slug));
  } catch (err) {
    console.warn('Public verification delete notice:', err);
  }
}
