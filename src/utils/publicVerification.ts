import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export type PublicVerificationSource = 'suratKeluar' | 'suratMasuk' | 'agendas';

export interface PublicVerificationRecord {
  slug: string;
  source: PublicVerificationSource;
  jenisSurat: string;
  nomorSurat: string;
  perihal: string;
  tujuan: string;
  tanggal?: string;
  status: string;
  penandatangan?: string;
  sourceDocId?: string;
  workspace_id?: string;
  updatedAt: string;
  updatedBy: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Normalizes a letter number (e.g. "012/PC/A/7354/IV/2026") or document identifier
 * into a URL-safe, Firestore-safe document ID matching ^[a-zA-Z0-9_-]+$.
 */
export function buildPublicVerificationSlug(rawNomorOrId: string): string {
  const normalized = String(rawNomorOrId || '')
    .trim()
    .replace(/[/\\]+/g, '-')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');

  return normalized.slice(0, 128);
}

/**
 * Converts a Firestore REST API typed Value object into a standard JS value.
 */
export function parseFirestoreRestValue(value: any): any {
  if (!value || typeof value !== 'object') return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) {
    const num = Number(value.integerValue);
    return Number.isSafeInteger(num) ? num : String(value.integerValue);
  }
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return String(value.timestampValue);
  if ('stringValue' in value) return String(value.stringValue);
  if ('referenceValue' in value) return String(value.referenceValue);
  if ('arrayValue' in value) {
    const values = Array.isArray(value.arrayValue?.values) ? value.arrayValue.values : [];
    return values.map((entry: any) => parseFirestoreRestValue(entry));
  }
  if ('mapValue' in value) {
    const fields = value.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [key, fieldVal] of Object.entries(fields)) {
      out[key] = parseFirestoreRestValue(fieldVal);
    }
    return out;
  }
  return undefined;
}

/**
 * Parses a Firestore REST API Document response ({ name, fields, ... }) into a plain record.
 */
export function parseFirestoreRestDocument(docJson: any): Record<string, any> | null {
  if (!docJson || typeof docJson !== 'object' || !docJson.fields || typeof docJson.fields !== 'object') {
    return null;
  }
  const out: Record<string, any> = {};
  if (typeof docJson.name === 'string' && docJson.name.includes('/')) {
    const parts = docJson.name.split('/');
    out.id = parts[parts.length - 1];
  }
  for (const [key, val] of Object.entries(docJson.fields)) {
    const parsed = parseFirestoreRestValue(val);
    if (parsed !== undefined) {
      out[key] = parsed;
    }
  }
  return out;
}

/**
 * Builds a sanitized non-PII verification record suitable for public QR checks.
 * Explicitly excludes email, phone numbers, disposition notes, and file URLs.
 */
export function buildPublicVerificationPayload(input: {
  source: PublicVerificationSource;
  jenisSurat: string;
  nomorSurat: string;
  perihal: string;
  tujuan: string;
  tanggal?: string | null;
  status?: string;
  penandatangan?: string;
  sourceDocId?: string;
  workspace_id?: string;
  updatedBy: string;
}): PublicVerificationRecord | null {
  const nomorSurat = String(input.nomorSurat || '').trim().slice(0, 160);
  const slug = buildPublicVerificationSlug(nomorSurat);
  if (!slug || !VALID_ID_REGEX.test(slug)) {
    return null;
  }

  const updatedBy = String(input.updatedBy || '').trim().slice(0, 160);
  if (!updatedBy) return null;

  const payload: PublicVerificationRecord = {
    slug,
    source: input.source,
    jenisSurat: String(input.jenisSurat || 'Surat Resmi').trim().slice(0, 60) || 'Surat Resmi',
    nomorSurat: nomorSurat || slug,
    perihal: String(input.perihal || '-').trim().slice(0, 300) || '-',
    tujuan: String(input.tujuan || '-').trim().slice(0, 240) || '-',
    status: String(input.status || 'Tercatat').trim().slice(0, 60) || 'Tercatat',
    updatedAt: new Date().toISOString().slice(0, 64),
    updatedBy,
  };

  const tanggal = input.tanggal ? String(input.tanggal).trim().slice(0, 40) : '';
  if (tanggal) {
    payload.tanggal = tanggal;
  }

  const penandatangan = input.penandatangan ? String(input.penandatangan).trim().slice(0, 200) : '';
  if (penandatangan) {
    payload.penandatangan = penandatangan;
  }

  const sourceDocId = input.sourceDocId ? String(input.sourceDocId).trim().slice(0, 160) : '';
  if (sourceDocId) {
    payload.sourceDocId = sourceDocId;
  }

  const wsId = input.workspace_id ? String(input.workspace_id).trim() : '';
  if (wsId && wsId.length <= 160 && VALID_ID_REGEX.test(wsId)) {
    payload.workspace_id = wsId;
  }

  return payload;
}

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
  if (!slug || !VALID_ID_REGEX.test(slug)) return;
  try {
    await deleteDoc(doc(db, 'public_verifications', slug));
  } catch (err) {
    console.warn('Public verification delete notice:', err);
  }
}
