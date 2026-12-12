import type { Member } from '../pages/DataAnggota';
import type { Workspace, WorkspaceMember } from '../types/workspace';

const STOP_WORDS = new Set([
  'pc',
  'pac',
  'pk',
  'pr',
  'par',
  'pimpinan',
  'cabang',
  'anak',
  'komisariat',
  'ranting',
  'ipnu',
  'ippnu',
  'ipnu-ippnu',
  'kabupaten',
  'kab',
  'cirebon',
  'kecamatan',
  'kec',
  'desa',
  'kelurahan',
  'kel',
  'dan',
  'di',
  'nu',
]);

export function normalizeTextToken(value?: string | null): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeNiaForMatch(nia?: string | null): string {
  return String(nia || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function extractInstitutionKeywords(namaLembaga?: string | null): string[] {
  const tokens = normalizeTextToken(namaLembaga)
    .split(' ')
    .filter((tok) => tok.length >= 3 && !STOP_WORDS.has(tok));
  return Array.from(new Set(tokens));
}

export function isNonCadrePatronPosition(
  jabatan?: string | null,
  unitBidang?: string | null
): boolean {
  const jab = String(jabatan || '').toLowerCase();
  const unit = String(unitBidang || '').toLowerCase();
  const combined = `${jab} ${unit}`.trim();
  if (!combined) return false;

  // Exclude student cadre department/division names like "Departemen Pembinaan Kader"
  const explicitPatronKeywords =
    /\b(pelindung|penasehat|penasihat|majelis\s+pembina|dewan\s+pembina|kepala\s+sekolah|kepala\s+madrasah|kepsek|kamad|wakasek|wakamad|pengasuh|kyai|kiai|nyai|pihak\s+sekolah|pihak\s+madrasah|pihak\s+pesantren|yayasan|komite\s+sekolah|mwc\s*nu|pcnu|prnu|pwnu|pbnu|syuriah|syuriyah|tanfidziyah|rois)\b/i;
  if (explicitPatronKeywords.test(combined)) {
    return true;
  }

  // Match standalone "pembina" (not "pembinaan") in unit/jabatan
  if (/\bpembina\b/i.test(jab) || /^(?:dewan\s+|majelis\s+)?pembina\b/i.test(unit.trim())) {
    return true;
  }

  return false;
}

export function getNonCadrePatronOriginLabel(
  jabatan?: string | null,
  unitBidang?: string | null
): string {
  const combined = `${jabatan || ''} ${unitBidang || ''}`.toLowerCase();
  if (/\b(kepala\s+sekolah|kepala\s+madrasah|kepsek|kamad|wakasek|wakamad|pihak\s+sekolah|pihak\s+madrasah)\b/i.test(combined)) {
    return 'Pihak Sekolah / Madrasah (Non-NIA)';
  }
  if (/\b(pesantren|pengasuh|kyai|kiai|nyai|pihak\s+pesantren)\b/i.test(combined)) {
    return 'Pihak Pondok Pesantren (Non-NIA)';
  }
  if (/\b(yayasan|komite)\b/i.test(combined)) {
    return 'Yayasan / Komite Lembaga (Non-NIA)';
  }
  if (/\b(mwc|pcnu|prnu|pwnu|pbnu|syuriah|syuriyah|tanfidziyah|rois)\b/i.test(combined)) {
    return 'Struktur NU / MWC / Syuriyah (Non-NIA)';
  }
  return 'Unsur Pelindung / Pembina Lembaga (Non-NIA)';
}

export function getMemberNiaList(member: Partial<Member> | null | undefined): string[] {
  if (!member) return [];
  const rawList = [member.nomorIndukAnggota, member.niaPusat, member.niaCabang];
  const seen = new Set<string>();
  const result: string[] = [];
  rawList.forEach((raw) => {
    const clean = String(raw || '').trim();
    const norm = normalizeNiaForMatch(clean);
    if (!clean || !norm || norm === '-' || norm === 'BELUMADA' || seen.has(norm)) return;
    seen.add(norm);
    result.push(clean);
  });
  return result;
}

export function matchWorkspaceMemberIdentity(
  wsMember: WorkspaceMember,
  allMembers: Member[]
): Member | null {
  if (isNonCadrePatronPosition(wsMember.jabatan, wsMember.unit_bidang)) {
    return null;
  }
  if (!Array.isArray(allMembers) || allMembers.length === 0) return null;

  if (wsMember.member_id) {
    const byDocId = allMembers.find((m) => m.id === wsMember.member_id);
    if (byDocId) return byDocId;
  }

  if (wsMember.uid) {
    const byUid = allMembers.find((m) => m.userId && m.userId === wsMember.uid);
    if (byUid) return byUid;
  }

  const wsNiaCandidates = [wsMember.nia, wsMember.nia_pusat, wsMember.nia_cabang]
    .map((n) => normalizeNiaForMatch(n))
    .filter((n) => Boolean(n) && n !== '-' && n !== 'BELUMADA');

  if (wsNiaCandidates.length > 0) {
    const byNia = allMembers.find((m) => {
      const mKeys = getMemberNiaList(m).map((n) => normalizeNiaForMatch(n));
      return wsNiaCandidates.some((key) => mKeys.includes(key));
    });
    if (byNia) return byNia;
  }

  const cleanEmail = String(wsMember.email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) {
    const byEmail = allMembers.find(
      (m) => String(m.email || '').trim().toLowerCase() === cleanEmail
    );
    if (byEmail) return byEmail;
  }

  const cleanName = normalizeTextToken(wsMember.nama);
  if (cleanName) {
    const byName = allMembers.find(
      (m) => normalizeTextToken(m.namaLengkap) === cleanName
    );
    if (byName) return byName;
  }

  return null;
}

export function doesMemberMatchWorkspaceScope(
  member: Member,
  workspace: Workspace,
  linkedWorkspaceMemberIds?: Set<string>
): boolean {
  if (linkedWorkspaceMemberIds?.has(member.id)) {
    return true;
  }

  // Banom filter: member must belong to the same banom if specified
  if (member.organisasi && member.organisasi !== workspace.banom) {
    return false;
  }

  // PC workspace encompasses all members of its Banom in Kab. Cirebon
  if (workspace.tingkatan === 'PC') {
    return true;
  }

  const haystack = normalizeTextToken(
    [
      member.namaSekolah,
      member.alamatSekolah,
      member.alamatLengkap,
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (!haystack) return false;

  const keywords = extractInstitutionKeywords(workspace.nama_lembaga);
  const coveredList = Array.isArray(workspace.covered_kecamatan)
    ? workspace.covered_kecamatan.map((k) => normalizeTextToken(k)).filter(Boolean)
    : [];

  // Prefer direct institution keyword match (all significant tokens or strong token match)
  if (keywords.length > 0) {
    const matchedCount = keywords.filter((kw) => haystack.includes(kw)).length;
    if (keywords.length === 1 && matchedCount === 1) return true;
    if (keywords.length >= 2 && matchedCount >= Math.min(2, keywords.length)) return true;
  }

  // For PAC, also match covered kecamatan in address/school
  if (workspace.tingkatan === 'PAC' && coveredList.length > 0) {
    if (coveredList.some((kec) => kec.length >= 3 && haystack.includes(kec))) {
      return true;
    }
  }

  return false;
}

export interface KaderisasiHistoryBadge {
  jenjang: string;
  waktu?: string;
  tempat?: string;
  sertifikatUrl?: string;
  sertifikatName?: string;
  sertifikatType?: string;
}

export function extractKaderisasiBadges(member: Member | null): KaderisasiHistoryBadge[] {
  if (!member) return [];
  const badges: KaderisasiHistoryBadge[] = [];

  if (member.riwayatKaderisasi && typeof member.riwayatKaderisasi === 'object') {
    const order = ['makesta', 'lakmud', 'lakut', 'laknas', 'latin'];
    order.forEach((key) => {
      const entry = member.riwayatKaderisasi?.[key];
      if (entry?.diikuti || entry?.sertifikatUrl) {
        badges.push({
          jenjang: key.toUpperCase(),
          waktu: entry.waktu || undefined,
          tempat: entry.tempat || undefined,
          sertifikatUrl: entry.sertifikatUrl || undefined,
          sertifikatName: entry.sertifikatName || undefined,
          sertifikatType: entry.sertifikatType || undefined,
        });
      }
    });
  }

  if (
    badges.length === 0 &&
    member.jenjangKaderisasi &&
    member.jenjangKaderisasi !== 'Belum Kaderisasi'
  ) {
    badges.push({
      jenjang: member.jenjangKaderisasi,
      waktu: member.waktuKaderisasi || undefined,
      tempat: member.tempatKaderisasi || undefined,
    });
  }

  return badges;
}
