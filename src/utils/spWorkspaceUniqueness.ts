import type { Workspace, WorkspaceBanom, WorkspaceTingkatan } from '../types/workspace';
import { resolveEffectiveWorkspaceSkDates } from './pedomanIpnuIppnu';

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

/**
 * Menormalkan identitas lembaga (banom + tingkatan + nama) agar variasi penulisan seperti
 * "PC IPNU Kabupaten Cirebon" dan "Pimpinan Cabang IPNU Kab. Cirebon" terbaca sebagai 1 lembaga.
 */
export function normalizeWorkspaceInstitutionKey(params: {
  banom?: WorkspaceBanom | string | null;
  tingkatan?: WorkspaceTingkatan | string | null;
  nama_lembaga?: string | null;
}): string {
  const banom = String(params.banom || '').trim().toUpperCase();
  const tingkatan = String(params.tingkatan || '').trim().toUpperCase();
  if (!banom || !tingkatan) return '';

  let body = String(params.nama_lembaga || '')
    .normalize('NFKD')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/\b(pimpinan\s+cabang|pimpinan\s+anak\s+cabang|pimpinan\s+komisariat|pimpinan\s+ranting|pimpinan\s+anak\s+ranting|komisariat)\b/g, ' ')
    .replace(/\b(ikatan\s+pelajar\s+(?:putri\s+)?nahdlatul\s+ulama)\b/g, ' ')
    .replace(/\b(pc|pac|pk|pr|par|ipnu|ippnu)\b/g, ' ')
    .replace(/\b(kabupaten|kab\.?|kecamatan|kec\.?|kelurahan|kel\.?|desa)\b/g, ' ')
    .replace(/\bpondok\s+pesantren\b/g, 'ponpes')
    .replace(/\bpon-?pes\b/g, 'ponpes')
    .replace(/\bmadrasah\s+tsanawiyah\b/g, 'mts')
    .replace(/\bmadrasah\s+aliyah\b/g, 'ma')
    .replace(/\bnahdlatul\s+ulama\b/g, 'nu')
    .replace(/[^a-z0-9]/g, '');

  if (tingkatan === 'PC' && !body) {
    body = 'cirebon';
  }
  if (!body) return '';
  return `${banom}::${tingkatan}::${body}`;
}

/**
 * Menghasilkan ID dokumen lock lembaga aktif yang aman untuk Firestore (`workspace_sp_locks/{instKey}`).
 * Memastikan 1 lembaga hanya dapat memiliki 1 Ruang Kerja Kepengurusan aktif dalam satu masa kepengurusan.
 */
export function buildInstitutionLockDocId(params: {
  banom?: WorkspaceBanom | string | null;
  tingkatan?: WorkspaceTingkatan | string | null;
  nama_lembaga?: string | null;
}): string {
  const key = normalizeWorkspaceInstitutionKey(params);
  if (!key) return '';
  const slug = key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = `inst_${slug}`;
  if (base.length <= 120) {
    return base;
  }
  const digest = fnv1aHex(key);
  return `${base.slice(0, 111)}_${digest}`;
}

/**
 * Mengecek apakah masa kepengurusan ruang kerja masih aktif (atau menunggu aktivasi `pending`).
 * Workspace `rejected` atau yang `effectiveEndDate`-nya sudah melewati tanggal referensi
 * dianggap tidak lagi menghalangi pembuatan ruang kerja periode baru.
 */
export function isWorkspacePeriodStillActive(
  workspace: Partial<Workspace>,
  referenceDateIso?: string
): boolean {
  if (!workspace) return false;
  if (workspace.status_sk === 'rejected' || workspace.status_sk === 'expired') {
    return false;
  }
  if (workspace.status_sk === 'pending') {
    return true;
  }

  const todayIso = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  const resolved = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: workspace.tgl_mulai_sk,
    tglBerakhirSk: workspace.tgl_berakhir_sk,
    tingkatan: workspace.tingkatan,
  });
  const effectiveEnd = resolved.effectiveEndDate;
  if (effectiveEnd && /^\d{4}-\d{2}-\d{2}$/.test(effectiveEnd)) {
    return effectiveEnd >= todayIso;
  }
  // Jika status active tanpa tanggal yang bisa dihitung, anggap masih aktif untuk mencegah duplikat
  return workspace.status_sk === 'active';
}

function getWorkspacePrimarySortScore(ws: Workspace): number {
  let score = 0;
  if (ws.status_sk === 'active') score += 1_000_000_000;
  else if (ws.status_sk === 'pending') score += 500_000_000;
  if (ws.sk_file_url) score += 10_000_000;
  if (ws.master_pk_id) score += 1_000_000;
  const memberCount = Array.isArray(ws.sk_susunan_ringkas) ? ws.sk_susunan_ringkas.length : 0;
  score += Math.min(memberCount, 999) * 100;
  return score;
}

function sortDuplicateGroupPrimaryFirst(a: Workspace, b: Workspace): number {
  const scoreDiff = getWorkspacePrimarySortScore(b) - getWorkspacePrimarySortScore(a);
  if (scoreDiff !== 0) return scoreDiff;
  const startDiff = String(b.tgl_mulai_sk || '').localeCompare(String(a.tgl_mulai_sk || ''));
  if (startDiff !== 0) return startDiff;
  return String(b.updated_at || b.created_at || '').localeCompare(
    String(a.updated_at || a.created_at || '')
  );
}

/**
 * Mencari Ruang Kerja aktif/pending yang sudah ada untuk lembaga yang sama pada masa kepengurusan aktif.
 */
export function findActiveWorkspaceForInstitution(params: {
  banom?: WorkspaceBanom | string | null;
  tingkatan?: WorkspaceTingkatan | string | null;
  nama_lembaga?: string | null;
  master_pk_id?: string | null;
  workspaces: Workspace[];
  excludeWorkspaceId?: string;
  referenceDateIso?: string;
}): Workspace | null {
  const targetKey = normalizeWorkspaceInstitutionKey({
    banom: params.banom,
    tingkatan: params.tingkatan,
    nama_lembaga: params.nama_lembaga,
  });
  const targetBanom = String(params.banom || '').trim().toUpperCase();
  const targetTingkatan = String(params.tingkatan || '').trim().toUpperCase();
  const targetMasterPkId = String(params.master_pk_id || '').trim();

  if (!targetKey && !targetMasterPkId) return null;

  const matches: Workspace[] = [];
  for (const ws of params.workspaces) {
    if (!ws || !ws.id) continue;
    if (params.excludeWorkspaceId && ws.id === params.excludeWorkspaceId) continue;
    if (!isWorkspacePeriodStillActive(ws, params.referenceDateIso)) continue;

    const sameMasterPk =
      Boolean(targetMasterPkId) &&
      targetTingkatan === 'PK' &&
      String(ws.tingkatan || '').toUpperCase() === 'PK' &&
      String(ws.banom || '').toUpperCase() === targetBanom &&
      String(ws.master_pk_id || '').trim() === targetMasterPkId;

    const wsKey = normalizeWorkspaceInstitutionKey({
      banom: ws.banom,
      tingkatan: ws.tingkatan,
      nama_lembaga: ws.nama_lembaga,
    });
    const sameInstitution = Boolean(targetKey) && wsKey === targetKey;

    if (sameMasterPk || sameInstitution) {
      matches.push(ws);
    }
  }

  if (matches.length === 0) return null;
  matches.sort(sortDuplicateGroupPrimaryFirst);
  return matches[0];
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  const dp = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) dp[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function areInstitutionKeysFuzzyDuplicate(keyA: string, keyB: string): boolean {
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const partsA = keyA.split('::');
  const partsB = keyB.split('::');
  if (partsA.length !== 3 || partsB.length !== 3) return false;
  if (partsA[0] !== partsB[0] || partsA[1] !== partsB[1]) return false;
  const bodyA = partsA[2];
  const bodyB = partsB[2];
  const digitsA = bodyA.replace(/[^0-9]/g, '');
  const digitsB = bodyB.replace(/[^0-9]/g, '');
  if (digitsA !== digitsB) return false;
  if (Math.min(bodyA.length, bodyB.length) < 10) return false;
  return levenshteinDistance(bodyA, bodyB) <= 1;
}

/**
 * Mengelompokkan ruang kerja aktif/pending yang duplikat untuk lembaga yang sama.
 * Mendukung pencocokan nama lembaga ternormalisasi, `master_pk_id` sama, Nomor SP sama,
 * serta selisih ejaan minor (jarak Levenshtein <= 1 untuk nama >= 10 karakter dengan angka identik).
 * Elemen index 0 di setiap grup adalah ruang kerja utama yang disarankan dipertahankan.
 */
export function findDuplicateActiveWorkspaceGroups(
  workspaces: Workspace[],
  referenceDateIso?: string
): Workspace[][] {
  const active = workspaces.filter(
    (ws) => ws && ws.id && isWorkspacePeriodStillActive(ws, referenceDateIso)
  );
  if (active.length <= 1) return [];

  // Union-Find supaya pencocokan transitif (instKey / master_pk_id / nomor_sk / ejaan minor) tergabung rapi
  const parent = active.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const meta = active.map((ws) => ({
    instKey: normalizeWorkspaceInstitutionKey({
      banom: ws.banom,
      tingkatan: ws.tingkatan,
      nama_lembaga: ws.nama_lembaga,
    }),
    pkKey:
      ws.tingkatan === 'PK' && ws.master_pk_id && String(ws.master_pk_id).trim()
        ? `PKID::${String(ws.banom || '').toUpperCase()}::${String(ws.master_pk_id).trim()}`
        : '',
    spKey: normalizeSpNumberKey(ws.nomor_sk),
  }));

  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = meta[i];
      const b = meta[j];
      const samePk = Boolean(a.pkKey && b.pkKey && a.pkKey === b.pkKey);
      const sameSp = Boolean(a.spKey && b.spKey && a.spKey === b.spKey);
      const sameOrFuzzyInst = areInstitutionKeysFuzzyDuplicate(a.instKey, b.instKey);
      if (samePk || sameSp || sameOrFuzzyInst) {
        union(i, j);
      }
    }
  }

  const buckets = new Map<number, Workspace[]>();
  for (let i = 0; i < active.length; i += 1) {
    const root = find(i);
    const bucket = buckets.get(root) || [];
    bucket.push(active[i]);
    buckets.set(root, bucket);
  }

  return Array.from(buckets.values())
    .filter((list) => list.length > 1)
    .map((list) => [...list].sort(sortDuplicateGroupPrimaryFirst));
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
