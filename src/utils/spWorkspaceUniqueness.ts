import type { Workspace, WorkspaceBanom } from '../types/workspace';

const PLACEHOLDER_SP_NUMBERS = new Set([
  '',
  '-',
  '--',
  '---',
  '—',
  'na',
  'n/a',
  'belumada',
  'tidakada',
  'draft',
]);

/**
 * Menormalkan Nomor SP / SK untuk perbandingan unik lintas format spasi dan huruf.
 * Contoh: "018 / PC / SP / 7354 / XX / 2025" -> "018-pc-sp-7354-xx-2025"
 */
export function normalizeSpNumberKey(nomorSk?: string | null): string {
  const raw = String(nomorSk || '')
    .normalize('NFKD')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toLowerCase();

  if (!raw) return '';

  const compactAlphaNum = raw.replace(/[^a-z0-9]/g, '');
  if (PLACEHOLDER_SP_NUMBERS.has(compactAlphaNum)) {
    return '';
  }

  return raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Menghasilkan ID dokumen lock yang aman untuk Firestore (`^[a-z0-9_-]+$`, <= 128 karakter)
 * sehingga 1 Nomor SP hanya dapat memiliki 1 Ruang Kerja Kepengurusan.
 */
export function buildSpLockDocId(nomorSk?: string | null, _banom?: WorkspaceBanom): string {
  const normalized = normalizeSpNumberKey(nomorSk);
  if (!normalized) return '';
  const base = `sp_${normalized.replace(/-/g, '_')}`;
  if (base.length <= 120) {
    return base;
  }
  const digest = fnv1aHex(normalized);
  return `${base.slice(0, 111)}_${digest}`;
}

export function extractWorkspaceSpKeys(workspace: Partial<Workspace>): string[] {
  const keys = new Set<string>();
  if (workspace.sp_key && String(workspace.sp_key).trim()) {
    keys.add(String(workspace.sp_key).trim());
  }
  const primaryKey = buildSpLockDocId(workspace.nomor_sk, workspace.banom);
  if (primaryKey) {
    keys.add(primaryKey);
  }
  if (Array.isArray(workspace.sk_history)) {
    workspace.sk_history.forEach((entry) => {
      const histKey = buildSpLockDocId(entry?.nomor_sk, workspace.banom);
      if (histKey) keys.add(histKey);
    });
  }
  return Array.from(keys);
}

/**
 * Mencari Ruang Kerja existing yang sudah memakai Nomor SP yang sama
 * (mengabaikan pengajuan berstatus `rejected` dan opsional mengecualikan workspace tertentu).
 */
export function findDuplicateWorkspaceForSp(params: {
  nomorSk?: string | null;
  workspaces: Workspace[];
  excludeWorkspaceId?: string;
}): Workspace | null {
  const targetNormalized = normalizeSpNumberKey(params.nomorSk);
  const targetLockId = buildSpLockDocId(params.nomorSk);
  if (!targetNormalized && !targetLockId) return null;

  for (const ws of params.workspaces) {
    if (!ws || !ws.id) continue;
    if (params.excludeWorkspaceId && ws.id === params.excludeWorkspaceId) continue;
    if (ws.status_sk === 'rejected') continue;

    if (ws.sp_key && targetLockId && ws.sp_key === targetLockId) {
      return ws;
    }

    const wsNorm = normalizeSpNumberKey(ws.nomor_sk);
    if (wsNorm && wsNorm === targetNormalized) {
      return ws;
    }

    if (Array.isArray(ws.sk_history)) {
      const hasInHistory = ws.sk_history.some(
        (entry) => normalizeSpNumberKey(entry?.nomor_sk) === targetNormalized
      );
      if (hasInHistory) {
        return ws;
      }
    }
  }

  return null;
}
