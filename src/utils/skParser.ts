import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { computeDefaultSkEndDate } from './pedomanIpnuIppnu';
import { isNonCadrePatronPosition } from './workspaceRosterUtils';
import type {
  WorkspaceBanom,
  WorkspaceRole,
  WorkspaceTingkatan,
} from '../types/workspace';

export interface LookupMemberCandidate {
  id: string;
  namaLengkap?: string;
  nomorIndukAnggota?: string;
  niaPusat?: string;
  niaCabang?: string;
  email?: string;
  userId?: string;
  organisasi?: string;
}

export type SkSectionType =
  | 'PELINDUNG_PEMBINA'
  | 'PENGURUS_HARIAN'
  | 'DEPARTEMEN'
  | 'BADAN'
  | 'LEMBAGA';

export interface ParsedSkEntry {
  nama: string;
  jabatan: string;
  unit_bidang: string;
  section_type: SkSectionType;
  role_workspace: WorkspaceRole;
  tupoksi: string;
  is_koorzon: boolean;
  assigned_zona: string;
  covered_kecamatan: string[];
  nia: string;
  nia_pusat?: string;
  nia_cabang?: string;
  is_non_cadre_patron?: boolean;
  member_id: string;
  uid?: string;
  email?: string;
  match_confidence: 'exact' | 'partial' | 'unmatched';
}

export interface ParsedSkMetadata {
  banom?: WorkspaceBanom;
  tingkatan?: WorkspaceTingkatan;
  nama_lembaga?: string;
  nomor_sk?: string;
  tgl_mulai_sk?: string;
  tgl_berakhir_sk?: string;
  hasExplicitEndDate?: boolean;
}

export interface ParsedSkResult {
  entries: ParsedSkEntry[];
  metadata: ParsedSkMetadata;
  warnings: string[];
}

export interface ParseSkOptions {
  banomHint?: WorkspaceBanom;
  decryptedMembers?: LookupMemberCandidate[];
  defaultAccessFrom?: string;
  defaultAccessUntil?: string;
}

/**
 * Strips Indonesian IPNU/IPPNU salutations ("Rekan", "Rekanita", etc.), leading bullets/numbers,
 * and trailing whitespace while preserving the member's core name.
 */
export function normalizeMemberName(rawName: string): string {
  if (!rawName) return '';
  let cleaned = rawName
    .replace(/^[\s•\-–—*0-9.)]+/, '')
    .replace(/^(?:yang\s+terhormat\s+)?(?:sdr\.?|sdri\.?|rekanita|rekan\/ita|rekan\/rekanita|rekan|kak|mas|mbak|bpk\.?|ibu)\s+/i, '')
    .replace(/\s*\([^)]*(?:ketua|sekretaris|bendahara|anggota|koorzon|koordinator)[^)]*\)\s*/gi, ' ')
    .replace(/[,;.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Handle nested salutation e.g. "1. Rekan Ahmad" where number came first
  cleaned = cleaned
    .replace(/^(?:rekanita|rekan|sdr\.?|sdri\.?)\s+/i, '')
    .trim();

  return cleaned;
}

export function normalizeNameLookupKey(name: string): string {
  return normalizeMemberName(name)
    .toLowerCase()
    .replace(/\b(h\.?|hj\.?|dr\.?|drs\.?|kh\.?|s\.pd\.?|m\.pd\.?|s\.ag\.?|s\.kom\.?|s\.h\.?)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Looks up decrypted member records for matching NIA, member_id, and linked UID.
 */
export function lookupMemberNia(
  rawName: string,
  decryptedMembers: LookupMemberCandidate[] = []
): {
  nia: string;
  nia_pusat?: string;
  nia_cabang?: string;
  member_id: string;
  uid?: string;
  email?: string;
  match_confidence: 'exact' | 'partial' | 'unmatched';
} {
  const targetKey = normalizeNameLookupKey(rawName);
  if (!targetKey || decryptedMembers.length === 0) {
    return { nia: '', member_id: '', match_confidence: 'unmatched' };
  }

  const pickMemberNia = (m: LookupMemberCandidate) => {
    const primary = String(m.nomorIndukAnggota || m.niaCabang || m.niaPusat || '').trim();
    const niaPusat = String(m.niaPusat || '').trim() || undefined;
    const niaCabang = String(m.niaCabang || (primary && primary !== niaPusat ? primary : '') || '').trim() || undefined;
    return { primary, niaPusat, niaCabang };
  };

  for (const m of decryptedMembers) {
    const candidateKey = normalizeNameLookupKey(String(m.namaLengkap || ''));
    if (candidateKey && candidateKey === targetKey) {
      const niaSet = pickMemberNia(m);
      return {
        nia: niaSet.primary,
        nia_pusat: niaSet.niaPusat,
        nia_cabang: niaSet.niaCabang,
        member_id: m.id,
        uid: m.userId ? String(m.userId) : undefined,
        email: m.email ? String(m.email) : undefined,
        match_confidence: 'exact',
      };
    }
  }

  const targetTokens = targetKey.split(' ').filter((t) => t.length >= 2);
  if (targetTokens.length >= 2) {
    let bestCandidate: LookupMemberCandidate | null = null;
    let bestScore = 0;

    for (const m of decryptedMembers) {
      const candidateKey = normalizeNameLookupKey(String(m.namaLengkap || ''));
      if (!candidateKey) continue;
      const candTokens = candidateKey.split(' ').filter((t) => t.length >= 2);
      const overlap = targetTokens.filter((t) => candTokens.includes(t)).length;
      const score = overlap / Math.max(targetTokens.length, candTokens.length);
      if (overlap >= 2 && score >= 0.65 && score > bestScore) {
        bestScore = score;
        bestCandidate = m;
      }
    }

    if (bestCandidate) {
      const niaSet = pickMemberNia(bestCandidate);
      return {
        nia: niaSet.primary,
        nia_pusat: niaSet.niaPusat,
        nia_cabang: niaSet.niaCabang,
        member_id: bestCandidate.id,
        uid: bestCandidate.userId ? String(bestCandidate.userId) : undefined,
        email: bestCandidate.email ? String(bestCandidate.email) : undefined,
        match_confidence: 'partial',
      };
    }
  }

  return { nia: '', member_id: '', match_confidence: 'unmatched' };
}

/**
 * Classifies workspace role cleanly:
 * - PELINDUNG_PEMBINA -> BPH_BIDANG (non-cadre institutional role)
 * - PENGURUS HARIAN:
 *   - Ketua (without "Wakil") -> VALIDATOR_KETUA
 *   - Sekretaris (main secretary in Pengurus Harian) -> WAKIL_ADMIN
 *   - Bendahara / Wakil Bendahara -> BENDAHARA
 *   - Wakil Ketua / Wakil Sekretaris / other BPH -> BPH_BIDANG
 * - DEPARTEMEN / BADAN / LEMBAGA:
 *   - ALL roles (including Sekretaris Departemen/Badan/Lembaga) -> BPH_BIDANG
 */
export function classifyWorkspaceRole(
  jabatan: string,
  sectionType: SkSectionType
): WorkspaceRole {
  const cleanJab = jabatan.trim().toLowerCase();

  if (sectionType === 'PELINDUNG_PEMBINA' || isNonCadrePatronPosition(jabatan, '')) {
    return 'BPH_BIDANG';
  }

  if (sectionType !== 'PENGURUS_HARIAN') {
    return 'BPH_BIDANG';
  }

  if (/\bwakil\s+ketua\b/i.test(cleanJab) || /\bwaka\b/i.test(cleanJab)) {
    return 'BPH_BIDANG';
  }

  if (/\bketua\b/i.test(cleanJab)) {
    return 'VALIDATOR_KETUA';
  }

  if (/\bbendahara\b/i.test(cleanJab)) {
    return 'BENDAHARA';
  }

  if (/\bwakil\s+sekretaris\b/i.test(cleanJab)) {
    return 'BPH_BIDANG';
  }

  if (/\bsekretaris\b/i.test(cleanJab)) {
    return 'WAKIL_ADMIN';
  }

  return 'BPH_BIDANG';
}

export function detectKoorzonInfo(
  jabatan: string,
  unitBidang: string,
  banom: WorkspaceBanom = 'IPNU'
): { is_koorzon: boolean; assigned_zona: string; covered_kecamatan: string[] } {
  const combined = `${jabatan} ${unitBidang}`;
  const isKoorzon = /\b(koorzon|koordinator\s*zona|korwil|koordinator\s*wilayah)\b/i.test(combined);
  if (!isKoorzon) {
    return { is_koorzon: false, assigned_zona: '', covered_kecamatan: [] };
  }

  const zones = banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
  const romanMap: Record<string, number> = {
    i: 1,
    ii: 2,
    iii: 3,
    iv: 4,
    v: 5,
    vi: 6,
    vii: 7,
    viii: 8,
  };

  let zonaNumber: number | null = null;
  const numMatch = combined.match(/\bzona\s*[-:]?\s*(\d+)\b/i);
  if (numMatch?.[1]) {
    zonaNumber = Number(numMatch[1]);
  } else {
    const romanMatch = combined.match(/\bzona\s*[-:]?\s*(viii|vii|vi|iv|v|iii|ii|i)\b/i);
    if (romanMatch?.[1]) {
      zonaNumber = romanMap[romanMatch[1].toLowerCase()] ?? null;
    } else {
      const koorzonNumMatch = combined.match(/\bkoorzon\s*[-:]?\s*(\d+)\b/i);
      if (koorzonNumMatch?.[1]) {
        zonaNumber = Number(koorzonNumMatch[1]);
      }
    }
  }

  const assignedZona = zonaNumber ? `Zona ${zonaNumber}` : 'Zona 1';
  const matchedDef = zones.find(
    (z) => z.zona.toLowerCase() === assignedZona.toLowerCase()
  );

  return {
    is_koorzon: true,
    assigned_zona: assignedZona,
    covered_kecamatan: matchedDef ? [...matchedDef.kecamatan] : [],
  };
}

export function getDefaultTupoksiForRole(
  jabatan: string,
  unitBidang: string,
  sectionType: SkSectionType,
  isKoorzon = false
): string {
  const jabLower = jabatan.toLowerCase();

  if (sectionType === 'PELINDUNG_PEMBINA' || isNonCadrePatronPosition(jabatan, unitBidang)) {
    return 'Unsur Pelindung/Pembina kelembagaan (pihak sekolah/madrasah, pesantren, atau NU) — non-kader IPNU/IPPNU dan tidak menggunakan NIA.';
  }

  if (isKoorzon) {
    return 'Mengkoordinasikan, membina, dan melakukan visitasi roadshow PAC serta Pimpinan Komisariat (PK) di wilayah zonanya; mengisi catatan bimbingan CORE dan mengajukan pembaruan data wilayah.';
  }

  if (sectionType === 'PENGURUS_HARIAN') {
    if (/\bwakil\s+ketua\b|\bwaka\b/i.test(jabLower)) {
      return `Membantu Ketua dalam merumuskan kebijakan, mengoordinasikan program kerja pada rumpun ${unitBidang}, serta menyelenggarakan agenda dan presensi kegiatan bidang.`;
    }
    if (/\bketua\b/i.test(jabLower)) {
      return 'Pemegang mandat pimpinan tertinggi pada tingkatannya; memimpin rapat pleno/harian, mengesahkan kebijakan organisasi, dan menandatangani/memvalidasi surat resmi.';
    }
    if (/\bwakil\s+sekretaris\b/i.test(jabLower)) {
      return 'Membantu Sekretaris Umum dalam pelaksanaan kesekretariatan, notulensi rapat, pendampingan departemen/lembaga, dan pengarsipan surat.';
    }
    if (/\bsekretaris\b/i.test(jabLower)) {
      return 'Penanggung jawab administrasi & kesekretariatan induk (persuratan terkunci tingkatan, agenda, arsip) serta pengajuan pembaruan data anggota dan PK melalui moderasi.';
    }
    if (/\bbendahara\b/i.test(jabLower)) {
      return 'Mengelola administrasi keuangan, buku kas umum, iuran/donasi kegiatan, serta menyusun laporan pertanggungjawaban keuangan akhir masa khidmat.';
    }
  }

  if (/\bsekretaris\b/i.test(jabLower)) {
    return `Mengelola administrasi internal ${unitBidang}, menyiapkan notulensi/agenda rapat bidang, absensi QR kegiatan, dan kompilasi realisasi program kerja untuk lampiran LPJ.`;
  }

  if (/\b(ketua|koordinator|direktur|komandan|kepala)\b/i.test(jabLower)) {
    return `Memimpin perencanaan, pelaksanaan, dan evaluasi program kerja ${unitBidang}, termasuk penyelenggaraan agenda, presensi QR, dan pelaporan realisasi LPJ bidang.`;
  }

  return `Melaksanakan program kerja operasional pada ${unitBidang}, mendukung pelaksanaan agenda kegiatan, dan melaporkan capaian output bidang.`;
}

function detectSectionHeader(line: string): {
  matched: boolean;
  unit_bidang: string;
  section_type: SkSectionType;
} | null {
  const clean = line
    .replace(/^[IVXLCDM]+\.\s*/i, '')
    .replace(/^[0-9]+[.)]\s*/, '')
    .replace(/[:\-]+$/g, '')
    .trim();

  if (!clean || clean.length > 100) return null;
  // Exclude lines that explicitly look like "Jabatan : Nama"
  if (clean.includes(':')) return null;

  if (/^(?:dewan\s+)?pelindung\b|^(?:dewan\s+|majelis\s+)?pembina\b|^penasehat\b|^penasihat\b/i.test(clean)) {
    return {
      matched: true,
      unit_bidang: clean,
      section_type: 'PELINDUNG_PEMBINA',
    };
  }
  if (/^(?:badan\s+)?pengurus\s+harian\b|^bph\b/i.test(clean)) {
    return {
      matched: true,
      unit_bidang: 'Pengurus Harian',
      section_type: 'PENGURUS_HARIAN',
    };
  }
  if (/^departemen\b/i.test(clean)) {
    return {
      matched: true,
      unit_bidang: clean,
      section_type: 'DEPARTEMEN',
    };
  }
  if (/^(?:badan|cbp|kpp|dkc|dkp)\b/i.test(clean)) {
    return {
      matched: true,
      unit_bidang: clean,
      section_type: 'BADAN',
    };
  }
  if (/^lembaga\b/i.test(clean)) {
    return {
      matched: true,
      unit_bidang: clean,
      section_type: 'LEMBAGA',
    };
  }

  return null;
}

const INDONESIAN_MONTHS: Record<string, string> = {
  januari: '01',
  februari: '02',
  pebruari: '02',
  maret: '03',
  april: '04',
  mei: '05',
  juni: '06',
  juli: '07',
  agustus: '08',
  september: '09',
  oktober: '10',
  november: '11',
  nopember: '11',
  desember: '12',
};

function parseIndonesianDateToIso(day: string, monthWord: string, year: string): string | undefined {
  const m = INDONESIAN_MONTHS[monthWord.toLowerCase()];
  if (!m) return undefined;
  const dd = day.padStart(2, '0');
  return `${year}-${m}-${dd}`;
}

export function extractSkMetadata(rawText: string): ParsedSkMetadata {
  const meta: ParsedSkMetadata = {};
  if (!rawText) return meta;

  if (/\bIPPNU\b/i.test(rawText) && !/\bIPNU\b/i.test(rawText)) {
    meta.banom = 'IPPNU';
  } else if (/\bIPNU\b/i.test(rawText)) {
    meta.banom = 'IPNU';
  }

  if (/\bPIMPINAN\s+CABANG\b|\bPC\s+IP(?:P)?NU\b/i.test(rawText)) {
    meta.tingkatan = 'PC';
  } else if (/\bPIMPINAN\s+ANAK\s+CABANG\b|\bPAC\s+IP(?:P)?NU\b/i.test(rawText)) {
    meta.tingkatan = 'PAC';
  } else if (/\bPIMPINAN\s+KOMISARIAT\b|\bPK\s+IP(?:P)?NU\b/i.test(rawText)) {
    meta.tingkatan = 'PK';
  } else if (/\bPIMPINAN\s+ANAK\s+RANTING\b|\bPAR\s+IP(?:P)?NU\b/i.test(rawText)) {
    meta.tingkatan = 'PAR';
  } else if (/\bPIMPINAN\s+RANTING\b|\bPR\s+IP(?:P)?NU\b/i.test(rawText)) {
    meta.tingkatan = 'PR';
  }

  const skNoMatch = rawText.match(/(?:Nomor|No\.?)\s*[:\-]?\s*([0-9A-Za-z./\-]+(?:SK|SP|IPNU|IPPNU)[0-9A-Za-z./\-]*)/i);
  if (skNoMatch?.[1]) {
    meta.nomor_sk = skNoMatch[1].trim();
  }

  const lembagaMatch = rawText.match(
    /(PIMPINAN\s+(?:CABANG|ANAK\s+CABANG|KOMISARIAT|ANAK\s+RANTING|RANTING)\s+(?:IPNU|IPPNU)[^\n,;]{0,80})/i
  );
  if (lembagaMatch?.[1]) {
    meta.nama_lembaga = lembagaMatch[1].replace(/\s+/g, ' ').trim();
  }

  const dateMatches = Array.from(
    rawText.matchAll(/\b(\d{1,2})\s+(Januari|Februari|Pebruari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Nopember|Desember)\s+(20\d{2})\b/gi)
  );
  if (dateMatches.length >= 1) {
    meta.tgl_mulai_sk = parseIndonesianDateToIso(dateMatches[0][1], dateMatches[0][2], dateMatches[0][3]);
  }
  if (dateMatches.length >= 2 && meta.tgl_mulai_sk) {
    const candidateEnd = parseIndonesianDateToIso(dateMatches[1][1], dateMatches[1][2], dateMatches[1][3]);
    if (candidateEnd) {
      const startMs = new Date(`${meta.tgl_mulai_sk}T00:00:00Z`).getTime();
      const endMs = new Date(`${candidateEnd}T00:00:00Z`).getTime();
      const diffDays = (endMs - startMs) / (1000 * 60 * 60 * 24);
      if (diffDays >= 60) {
        meta.tgl_berakhir_sk = candidateEnd;
        meta.hasExplicitEndDate = true;
      } else if (meta.tingkatan) {
        meta.tgl_berakhir_sk = computeDefaultSkEndDate(meta.tgl_mulai_sk, meta.tingkatan);
        meta.hasExplicitEndDate = false;
      }
    }
  } else if (dateMatches.length === 1 && meta.tgl_mulai_sk && meta.tingkatan) {
    meta.tgl_berakhir_sk = computeDefaultSkEndDate(meta.tgl_mulai_sk, meta.tingkatan);
    meta.hasExplicitEndDate = false;
  }

  return meta;
}

/**
 * Splits multi-person lines like "Ahmad Fauzi, Budi Santoso" or "1. Ahmad 2. Budi"
 * carefully without splitting academic titles (e.g. ", S.Pd" or ", M.Pd").
 */
function splitNamesList(rawRightHand: string): string[] {
  // Replace academic degree commas temporarily before splitting
  const protectedDegrees = rawRightHand.replace(
    /,\s*(S\.?[A-Za-z]{1,6}\.?|M\.?[A-Za-z]{1,6}\.?|Ph\.?D\.?|Dr\.?|H\.?|Hj\.?)/g,
    '§DEG§$1'
  );

  // Split by numbered items inside the value ("1. ... 2. ..."), semicolons, or commas separating distinct names
  const numberedSplit = protectedDegrees.split(/(?:^|\s+)\d+[.)]\s+/).filter((p) => p.trim().length > 0);
  const rawChunks =
    numberedSplit.length > 1
      ? numberedSplit
      : protectedDegrees.split(/\s*;\s*|\s*,\s+(?=(?:Rekan(?:ita)?\s+)?[A-Z])/);

  return rawChunks
    .map((chunk) => chunk.replace(/§DEG§/g, ', ').trim())
    .map((chunk) => normalizeMemberName(chunk))
    .filter((name) => name.length >= 2 && !/^(?:nihil|kosong|-+)$/i.test(name));
}

/**
 * Parses SK attachment text (line-by-line `Jabatan : Nama` format) completely in browser without AI.
 */
export function parseSkText(rawText: string, options: ParseSkOptions = {}): ParsedSkResult {
  const warnings: string[] = [];
  const entries: ParsedSkEntry[] = [];
  const metadata = extractSkMetadata(rawText);
  const effectiveBanom: WorkspaceBanom = options.banomHint || metadata.banom || 'IPNU';
  const decryptedMembers = options.decryptedMembers || [];

  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let currentUnitBidang = 'Pengurus Harian';
  let currentSectionType: SkSectionType = 'PENGURUS_HARIAN';
  let pendingJabatan: string | null = null;

  const pushEntry = (jabatanRaw: string, namaRaw: string) => {
    const cleanJabatan = jabatanRaw
      .replace(/^[IVXLCDM]+\.\s*/i, '')
      .replace(/^[0-9]+[.)]\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();

    const isPatron =
      currentSectionType === 'PELINDUNG_PEMBINA' ||
      isNonCadrePatronPosition(cleanJabatan, currentUnitBidang);

    const names = splitNamesList(namaRaw);
    for (const nama of names) {
      const role_workspace = classifyWorkspaceRole(cleanJabatan, currentSectionType);
      const koorzonInfo = isPatron
        ? { is_koorzon: false, assigned_zona: '', covered_kecamatan: [] as string[] }
        : detectKoorzonInfo(cleanJabatan, currentUnitBidang, effectiveBanom);
      const lookup = isPatron
        ? { nia: '', nia_pusat: undefined, nia_cabang: undefined, member_id: '', uid: undefined, email: undefined, match_confidence: 'exact' as const }
        : lookupMemberNia(nama, decryptedMembers);
      const tupoksi = getDefaultTupoksiForRole(
        cleanJabatan,
        currentUnitBidang,
        currentSectionType,
        koorzonInfo.is_koorzon
      );

      entries.push({
        nama,
        jabatan: cleanJabatan,
        unit_bidang: currentUnitBidang,
        section_type: isPatron ? 'PELINDUNG_PEMBINA' : currentSectionType,
        role_workspace,
        tupoksi,
        is_koorzon: koorzonInfo.is_koorzon,
        assigned_zona: koorzonInfo.assigned_zona,
        covered_kecamatan: koorzonInfo.covered_kecamatan,
        nia: lookup.nia,
        nia_pusat: lookup.nia_pusat,
        nia_cabang: lookup.nia_cabang,
        is_non_cadre_patron: isPatron,
        member_id: lookup.member_id,
        uid: lookup.uid,
        email: lookup.email,
        match_confidence: lookup.match_confidence,
      });
    }
  };

  for (const line of lines) {
    // 1. Check section headers (PENGURUS HARIAN, DEPARTEMEN ..., BADAN ..., LEMBAGA ...)
    const header = detectSectionHeader(line);
    if (header) {
      currentUnitBidang = header.unit_bidang;
      currentSectionType = header.section_type;
      pendingJabatan = null;
      continue;
    }

    // Ignore document preamble / boilerplate lines
    if (
      /^(?:lampiran|surat\s+keputusan|tentang|susunan\s+pengurus|masa\s+khidmat|bismillah|wallahul|ditetapkan|pada\s+tanggal)/i.test(
        line
      ) &&
      !line.includes(':')
    ) {
      pendingJabatan = null;
      continue;
    }

    // 2. Check `Jabatan : Nama` pattern
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const left = line.slice(0, colonIdx).trim();
      const right = line.slice(colonIdx + 1).trim();

      // Skip metadata lines like "Nomor : ..." or "Tanggal : ..."
      if (/^(?:nomor|no\.?|tanggal|tgl\.?|masa\s+khidmat|periode)$/i.test(left)) {
        pendingJabatan = null;
        continue;
      }

      if (left.length <= 80) {
        if (right.length > 0) {
          pushEntry(left, right);
          pendingJabatan = left;
        } else {
          // e.g. "Anggota :" followed by bulleted/numbered names on subsequent lines
          pendingJabatan = left;
        }
        continue;
      }
    }

    // 3. Handle multi-line list beneath pendingJabatan (e.g., "1. Rekan Ali" or "- Rekanita Siti")
    if (pendingJabatan && /^(?:[0-9]+[.)]|[\-–—•*])\s+/.test(line)) {
      pushEntry(pendingJabatan, line);
      continue;
    }
  }

  if (entries.length === 0) {
    warnings.push(
      'Tidak ditemukan baris format "Jabatan : Nama". Pastikan lampiran SK menggunakan format baris ke bawah seperti "Ketua : Rekan Ahmad".'
    );
  }

  const unmatchedCadreCount = entries.filter(
    (e) => e.match_confidence === 'unmatched' && !e.is_non_cadre_patron
  ).length;
  if (unmatchedCadreCount > 0) {
    warnings.push(
      `${unmatchedCadreCount} pengurus kader belum cocok otomatis dengan Data Anggota (pencocokan utama memakai Nama karena SK tidak wajib mencantumkan NIA). Anda dapat menautkan akun/NIA secara manual di tabel.`
    );
  }

  return {
    entries,
    metadata,
    warnings,
  };
}

/**
 * Extracts readable line-ordered text from an uploaded SK PDF file in the browser
 * using `pdfjs-dist` with zero external AI API calls.
 */
export async function extractPdfText(file: File): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;

  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
    }

    const items: PositionedItem[] = [];
    for (const raw of content.items as any[]) {
      if (!raw || typeof raw.str !== 'string') continue;
      const text = raw.str.replace(/\s+/g, ' ');
      if (!text.trim()) continue;
      const transform = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0];
      items.push({
        str: text,
        x: Number(transform[4] || 0),
        y: Number(transform[5] || 0),
      });
    }

    // Group items by Y baseline (tolerance 3.5pt) top-to-bottom, then X left-to-right
    items.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
      return a.x - b.x;
    });

    const lines: string[] = [];
    let currentLineItems: PositionedItem[] = [];
    let currentY: number | null = null;

    const flushLine = () => {
      if (currentLineItems.length === 0) return;
      currentLineItems.sort((a, b) => a.x - b.x);
      const lineStr = currentLineItems
        .map((i) => i.str.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+:/g, ' :')
        .replace(/\s+/g, ' ')
        .trim();
      if (lineStr) lines.push(lineStr);
      currentLineItems = [];
    };

    for (const item of items) {
      if (currentY === null || Math.abs(item.y - currentY) <= 3.5) {
        if (currentY === null) currentY = item.y;
        currentLineItems.push(item);
      } else {
        flushLine();
        currentY = item.y;
        currentLineItems.push(item);
      }
    }
    flushLine();

    pageTexts.push(lines.join('\n'));
  }

  return pageTexts.join('\n\n').trim();
}
