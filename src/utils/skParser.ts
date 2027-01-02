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

const PLACEHOLDER_SK_NAME_REGEX =
  /^(?:nihil|kosong|\(kosong\)|tidak\s*ada|\(tidak\s*ada\)|belum\s*ada|\(belum\s*ada\)|belum\s*diisi|\(belum\s*diisi\)|belum\s*terisi|\(belum\s*terisi\)|vacant|none|n\/a|null|ttd|[-–—._*\/\s]+)$/i;

export function isPlaceholderSkName(rawName?: string | null): boolean {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return true;
  const cleaned = normalizeMemberName(trimmed);
  if (cleaned.length < 2) return true;
  if (PLACEHOLDER_SK_NAME_REGEX.test(trimmed) || PLACEHOLDER_SK_NAME_REGEX.test(cleaned)) {
    return true;
  }
  // Reject strings made solely of punctuation/symbols/digits without letters
  if (!/[a-zA-Z]/.test(cleaned)) return true;
  return false;
}

export function hasValidSkPersonName(rawName?: string | null): boolean {
  return !isPlaceholderSkName(rawName);
}

const NON_STRUCTURAL_SK_KEY_REGEX =
  /^(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|menyetujui|membaca|merujuk|berdasarkan|kesatu|pertama|kedua|ketiga|keempat|kelima|keenam|ketujuh|kedelapan|kesembilan|kesepuluh|diketahui|mengesahkan|tembusan(?:\s+(?:kepada(?:\s+yth\.?)?|yth\.?|disampaikan(?:\s+kepada)?))?|di\s*tembus(?:kan)?(?:\s+(?:kepada(?:\s+yth\.?)?|yth\.?))?|ditembuskan(?:\s+(?:kepada(?:\s+yth\.?)?|yth\.?))?|tembuskan|kepada(?:\s+yth\.?)?|yth\.?|ditetapkan(?:\s+di)?|pada\s+tanggal|tanggal|tgl\.?|berlaku(?:\s+(?:sampai|s\.?\s*d\.?|hingga))?|masa\s+(?:berlaku|khidmat)|periode|nomor(?:\s+sk)?|no\.?(?:\s+sk)?|lampiran|lamp\.?|perihal|hal|tentang|sifat|klasifikasi|surat\s+(?:keputusan|pengesahan|mandat|tugas)|keputusan|bismillah.*|assalamu.*|wallahul.*|sekretariat|alamat|e-?mail|telepon|telp\.?|no\.?\s*hp|whatsapp|wa|website|web|instagram|ig|facebook|fb|youtube|tiktok|catatan|keterangan|ket\.?|nb|nip|nik|nia|ttd)\b/i;

const NON_STRUCTURAL_KEY_CONTAINS_REGEX =
  /\b(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|mengesahkan|tembusan|ditembuskan|di\s*tembus|ditetapkan\s+di|pada\s+tanggal|surat\s+keputusan|surat\s+pengesahan|masa\s+khidmat)\b/i;

const LEGAL_CLAUSE_NAME_PREFIX_REGEX =
  /^(?:bahwa|menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|mengesahkan|memberhentikan|mengangkat|keputusan|surat\s+(?:keputusan|pengesahan|permohonan)|undang(?:-?undang)?|peraturan\s+(?:dasar|rumah\s+tangga|organisasi|pimpinan)|ketetapan|hasil\s+(?:rapat|konferensi|konferancab|konfercab|makesta|kongres|musyawarah)|berita\s+acara|rekomendasi|sebagaimana|diangkat|kepada\s+(?:yang|yth)|yth\.?|apabila|terhitung|demikian|untuk\s+(?:diketahui|dilaksanakan|kelancaran)|berdasarkan|dengan\s+ini|agar\s+(?:dapat|dilaksanakan)|arsip)\b/i;

export function isNonStructuralSkKey(rawJabatan?: string | null): boolean {
  const cleaned = String(rawJabatan || '')
    .replace(/^[IVXLCDM]+\.\s*/i, '')
    .replace(/^[0-9]+[.)]\s*/, '')
    .replace(/^[\-–—•*]+\s*/, '')
    .replace(/[:;.,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return true;
  if (NON_STRUCTURAL_SK_KEY_REGEX.test(cleaned)) return true;
  if (NON_STRUCTURAL_KEY_CONTAINS_REGEX.test(cleaned)) return true;
  // Jabatan titles are concise (<= 8 words and <= 65 chars) and contain letters
  if (!/[a-zA-Z]/.test(cleaned)) return true;
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (cleaned.length > 75 || wordCount > 9) return true;
  return false;
}

export function isLegalClauseNotPersonName(rawName?: string | null): boolean {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return true;
  const cleaned = normalizeMemberName(trimmed);
  if (!cleaned) return true;
  if (LEGAL_CLAUSE_NAME_PREFIX_REGEX.test(trimmed) || LEGAL_CLAUSE_NAME_PREFIX_REGEX.test(cleaned)) {
    return true;
  }
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (wordCount > 8 || cleaned.length > 85) return true;
  return false;
}

export function isValidSkStructureEntry(
  jabatan?: string | null,
  nama?: string | null,
  _unitBidang?: string | null
): boolean {
  if (isNonStructuralSkKey(jabatan)) return false;
  if (isPlaceholderSkName(nama)) return false;
  if (isLegalClauseNotPersonName(nama)) return false;
  return true;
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

export function inferSectionTypeFromUnit(
  jabatan: string,
  unitBidang: string
): SkSectionType {
  if (isNonCadrePatronPosition(jabatan, unitBidang)) {
    return 'PELINDUNG_PEMBINA';
  }
  const unitLower = String(unitBidang || '').toLowerCase();
  if (unitLower.includes('departemen')) return 'DEPARTEMEN';
  if (/\b(badan|cbp|kpp|dkc|dkac|dkp|scc|koorzon|korwil)\b/i.test(unitLower)) return 'BADAN';
  if (unitLower.includes('lembaga')) return 'LEMBAGA';
  return 'PENGURUS_HARIAN';
}

export function getDefaultTupoksiForRole(
  jabatan: string,
  unitBidang: string,
  sectionType?: SkSectionType,
  isKoorzon = false
): string {
  const jabClean = String(jabatan || '').trim();
  const jabLower = jabClean.toLowerCase();
  const unitClean = String(unitBidang || 'Pengurus Harian').trim() || 'Pengurus Harian';
  const unitLower = unitClean.toLowerCase();
  const resolvedSection = sectionType || inferSectionTypeFromUnit(jabClean, unitClean);

  if (resolvedSection === 'PELINDUNG_PEMBINA' || isNonCadrePatronPosition(jabClean, unitClean)) {
    if (/\b(pelindung|kepala\s+(?:sekolah|madrasah)|pengasuh|kyai|kiai|roisy?|\bnu\b|mwc|pcnu)\b/i.test(`${jabLower} ${unitLower}`)) {
      return 'Memberikan perlindungan kelembagaan, arahan kebijakan, serta dukungan fasilitasi kegiatan kepengurusan bersama pihak sekolah/madrasah, pesantren, atau NU (unsur eksternal non-NIA).';
    }
    return 'Memberikan bimbingan organisasi, pendampingan kaderisasi, serta pertimbangan dan nasihat strategis bagi pelaksanaan program kerja pimpinan (unsur non-NIA).';
  }

  if (isKoorzon || /\b(koorzon|koordinator\s*zona|korwil|koordinator\s*wilayah)\b/i.test(`${jabLower} ${unitLower}`)) {
    return 'Mengoordinasikan, membina, dan melaksanakan visitasi roadshow PAC serta Pimpinan Komisariat (PK) pada wilayah zonanya; memantau konsolidasi kaderisasi, mengisi catatan bimbingan CORE, dan mengusulkan pembaruan data wilayah.';
  }

  if (resolvedSection === 'PENGURUS_HARIAN') {
    if (/\bwakil\s+ketua\b|\bwaka\b/i.test(jabLower)) {
      return `Membantu Ketua dalam merumuskan kebijakan, mengoordinasikan perencanaan dan pelaksanaan program pada lingkup ${jabClean} (${unitClean}), serta mengawal agenda kegiatan bidang.`;
    }
    if (/\bketua\b/i.test(jabLower)) {
      return 'Pemegang mandat pimpinan tertinggi pada tingkatannya; memimpin rapat harian dan pleno, mengarahkan kebijakan strategis organisasi, mengoordinasikan seluruh bidang, serta menandatangani dan memvalidasi surat resmi.';
    }
    if (/\bwakil\s+sekretaris\b/i.test(jabLower)) {
      return 'Membantu Sekretaris dalam pelaksanaan administrasi kesekretariatan, pencatatan notulensi rapat, pengarsipan surat masuk-keluar, serta pendampingan tertib administrasi departemen, badan, dan lembaga.';
    }
    if (/\bsekretaris\b/i.test(jabLower)) {
      return 'Penanggung jawab utama tata kelola kesekretariatan dan administrasi induk; mengelola penomoran & persuratan resmi terkunci, buku agenda, notulensi rapat, pengajuan pembaruan data anggota/PK, serta penyusunan laporan organisasi.';
    }
    if (/\bwakil\s+bendahara\b/i.test(jabLower)) {
      return 'Membantu Bendahara dalam pencatatan transaksi kas masuk-keluar, penghimpunan iuran/donasi kegiatan, verifikasi bukti pengeluaran bidang, serta penyusunan berkas laporan keuangan.';
    }
    if (/\bbendahara\b/i.test(jabLower)) {
      return 'Penanggung jawab pengelolaan keuangan organisasi; menyusun rancangan anggaran, mengelola buku kas umum, mengendalikan pencairan dana kegiatan atas persetujuan Ketua, serta menyusun laporan pertanggungjawaban keuangan.';
    }
  }

  if (resolvedSection === 'BADAN') {
    if (/\b(komandan|ketua|kepala|koordinator)\b/i.test(jabLower)) {
      return `Memimpin komando operasional, latihan kepanduan, dan pembinaan kader pada ${unitClean}; menyelenggarakan agenda, presensi kegiatan, pengabdian sosial-kemanusiaan, serta pelaporan realisasi LPJ badan.`;
    }
    if (/\bwakil\s+sekretaris\b/i.test(jabLower)) {
      return `Membantu Sekretaris dalam tata kelola administrasi, jadwal latihan, daftar hadir kegiatan, dan pengarsipan dokumen internal ${unitClean}.`;
    }
    if (/\bsekretaris\b/i.test(jabLower)) {
      return `Mengelola administrasi kesekretariatan ${unitClean}, surat tugas kegiatan, pencatatan presensi QR, notulensi rapat internal, dan kompilasi laporan realisasi program kerja.`;
    }
    if (/\bbendahara\b/i.test(jabLower)) {
      return `Mengelola anggaran dan pencatatan kas logistik operasional ${unitClean} serta menyampaikan laporan penggunaan dana kepada Bendahara induk.`;
    }
    return `Melaksanakan tugas kepanduan, aksi sosial-kemanusiaan, pelatihan taktis, dan program kerja operasional pada ${unitClean}.`;
  }

  if (resolvedSection === 'LEMBAGA') {
    if (/\b(direktur|ketua|kepala|koordinator)\b/i.test(jabLower)) {
      return `Memimpin pengelolaan program kerja keahlian, kajian, dan layanan strategis pada ${unitClean}; mengoordinasikan tim pelaksana serta melaporkan capaian output kepada Pengurus Harian.`;
    }
    if (/\bwakil\s+sekretaris\b/i.test(jabLower)) {
      return `Membantu pengelolaan administrasi, jadwal produksi/kegiatan, notulensi rapat, dan dokumentasi program kerja ${unitClean}.`;
    }
    if (/\bsekretaris\b/i.test(jabLower)) {
      return `Menyelenggarakan administrasi internal ${unitClean}, notulensi rapat, penjadwalan agenda, presensi kegiatan, serta kompilasi laporan capaian untuk lampiran LPJ.`;
    }
    if (/\bbendahara\b/i.test(jabLower)) {
      return `Mengelola pencatatan kas operasional, pengelolaan pembiayaan atau usaha mandiri, dan pelaporan keuangan pada ${unitClean}.`;
    }
    return `Melaksanakan tugas teknis keahlian, kajian/penerbitan/kewirausahaan, serta program operasional pada ${unitClean}.`;
  }

  // DEPARTEMEN & Fallback Bidang Lainnya
  if (/\bwakil\s+(ketua|koordinator)\b/i.test(jabLower)) {
    return `Membantu Koordinator dalam merancang, melaksanakan, dan memantau program kerja operasional pada ${unitClean}.`;
  }
  if (/\b(ketua|koordinator|kepala)\b/i.test(jabLower)) {
    return `Memimpin perencanaan, koordinasi, pelaksanaan, dan evaluasi program kerja ${unitClean}, termasuk penyelenggaraan agenda, presensi QR, dan pelaporan realisasi LPJ bidang.`;
  }
  if (/\bwakil\s+sekretaris\b/i.test(jabLower)) {
    return `Membantu Sekretaris dalam administrasi, pendataan kegiatan, notulensi rapat, dan pengarsipan dokumen ${unitClean}.`;
  }
  if (/\bsekretaris\b/i.test(jabLower)) {
    return `Mengelola administrasi internal ${unitClean}, menyiapkan notulensi/agenda rapat bidang, absensi QR kegiatan, dan kompilasi realisasi program kerja untuk lampiran LPJ.`;
  }
  if (/\bbendahara\b/i.test(jabLower)) {
    return `Membantu penyusunan rancangan anggaran kegiatan dan pencatatan penggunaan dana operasional pada ${unitClean}.`;
  }

  return `Melaksanakan program kerja operasional pada ${unitClean}, mendukung pelaksanaan agenda kegiatan, dan melaporkan capaian output bidang.`;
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

const HIJRI_MONTHS_PATTERN =
  /\b(?:Muharram|Muharam|Safar|Shafar|Rabi(?:'|’)?ul\s+(?:Awal|Akhir)|Jumadil\s+(?:Awal|Akhir|Ula|Tsaniyah)|Rajab|Sya(?:'|’)?ban|Ramadhan|Ramadan|Syawal|Dzulqa(?:'|’)?dah|Zulqa(?:'|’)?dah|Dzulhijjah|Zulhijjah)\b/i;

const INDO_MONTH_PATTERN =
  '(Januari|Februari|Pebruari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Nopember|Desember)';

function parseIndonesianDateToIso(day: string, monthWord: string, year: string): string | undefined {
  const m = INDONESIAN_MONTHS[monthWord.toLowerCase()];
  if (!m) return undefined;
  const dd = day.padStart(2, '0');
  return `${year}-${m}-${dd}`;
}

function findFirstGregorianDateIso(text: string): string | undefined {
  const matches = Array.from(
    text.matchAll(new RegExp(`\\b(\\d{1,2})\\s+${INDO_MONTH_PATTERN}\\s+(20\\d{2})\\b`, 'gi'))
  );
  for (const m of matches) {
    if (HIJRI_MONTHS_PATTERN.test(m[0])) continue;
    const iso = parseIndonesianDateToIso(m[1], m[2], m[3]);
    if (iso) return iso;
  }
  return undefined;
}

export function extractSkMetadata(rawText: string): ParsedSkMetadata {
  const meta: ParsedSkMetadata = {};
  if (!rawText) return meta;

  if (/\bIPPNU\b/i.test(rawText) && !/\bIPNU\b/i.test(rawText)) {
    meta.banom = 'IPPNU';
  } else if (/\bIPNU\b/i.test(rawText)) {
    meta.banom = 'IPNU';
  }

  // Prioritaskan tingkatan dari subjek "SUSUNAN PENGURUS ..." agar SP milik PK/PAC/PR/PAR
  // yang diterbitkan oleh PC IPNU/IPPNU tidak salah terdeteksi sebagai PC (masa khidmat 2 tahun).
  const subjectBlock =
    rawText.match(/(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?[\s\S]{0,180}/i)?.[0] ||
    rawText.match(/Mengesahkan\s+(?:Susunan\s+)?Pengurus[\s\S]{0,180}/i)?.[0] ||
    rawText;

  const detectTingkatanFromText = (text: string): WorkspaceTingkatan | undefined => {
    if (/\bPIMPINAN\s+ANAK\s+RANTING\b|\bPAR\s+IP(?:P)?NU\b/i.test(text)) return 'PAR';
    if (/\bPIMPINAN\s+RANTING\b|\bPR\s+IP(?:P)?NU\b/i.test(text)) return 'PR';
    if (/\bPIMPINAN\s+KOMISARIAT\b|\bPK\s+IP(?:P)?NU\b/i.test(text)) return 'PK';
    if (/\bPIMPINAN\s+ANAK\s+CABANG\b|\bPAC\s+IP(?:P)?NU\b/i.test(text)) return 'PAC';
    if (/\bPIMPINAN\s+CABANG\b|\bPC\s+IP(?:P)?NU\b/i.test(text)) return 'PC';
    return undefined;
  };

  meta.tingkatan =
    detectTingkatanFromText(subjectBlock) || detectTingkatanFromText(rawText);

  const skNoMatch = rawText.match(/(?:Nomor|No\.?)\s*[:\-]?\s*([0-9A-Za-z./\-]+(?:SK|SP|IPNU|IPPNU)[0-9A-Za-z./\-]*)/i);
  if (skNoMatch?.[1]) {
    meta.nomor_sk = skNoMatch[1].trim();
  }

  const lembagaMatch =
    subjectBlock.match(
      /(PIMPINAN\s+(?:ANAK\s+RANTING|RANTING|KOMISARIAT|ANAK\s+CABANG|CABANG)\s+(?:IPNU|IPPNU|IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA)[^\n,;]{0,90})/i
    ) ||
    rawText.match(
      /(PIMPINAN\s+(?:ANAK\s+RANTING|RANTING|KOMISARIAT|ANAK\s+CABANG|CABANG)\s+(?:IPNU|IPPNU)[^\n,;]{0,80})/i
    );
  if (lembagaMatch?.[1]) {
    meta.nama_lembaga = lembagaMatch[1].replace(/\s+/g, ' ').trim();
  }

  const normalizedSpaceText = rawText.replace(/\s+/g, ' ');

  // 1. Prioritaskan klausul eksplisit "berlaku mulai/sejak (tanggal) ... sampai (dengan) (tanggal) DD Bulan YYYY"
  const berlakuMatch = normalizedSpaceText.match(
    new RegExp(
      `berlaku\\s+(?:mulai|sejak)\\s+(?:tanggal\\s+)?(.{1,60}?)\\s+sampai\\s+(?:dengan\\s+)?(?:tanggal\\s+)?(\\d{1,2}\\s+${INDO_MONTH_PATTERN}\\s+20\\d{2})`,
      'i'
    )
  );
  if (berlakuMatch) {
    const startPart = berlakuMatch[1].trim();
    if (!/ditetapkan/i.test(startPart)) {
      const explicitStart = findFirstGregorianDateIso(startPart);
      if (explicitStart) meta.tgl_mulai_sk = explicitStart;
    }
    const explicitEnd = findFirstGregorianDateIso(berlakuMatch[2]);
    if (explicitEnd) {
      meta.tgl_berakhir_sk = explicitEnd;
      meta.hasExplicitEndDate = true;
    }
  }

  // 2. Cari tanggal penetapan eksplisit ("Ditetapkan di ... / Pada tanggal ... DD Bulan YYYY")
  //    Penting: pada format SP IPNU/IPPNU, blok ini muncul SETELAH kalimat "berlaku ... sampai DD Bulan YYYY".
  if (!meta.tgl_mulai_sk) {
    const ditetapkanBlock =
      normalizedSpaceText.match(/Ditetapkan\s+di\s*[:\-]?\s*[^.]{0,160}/i)?.[0] ||
      normalizedSpaceText.match(/Pada\s+tanggal\s*[:\-]?\s*[^.]{0,120}/i)?.[0] ||
      '';
    const ditetapkanDate = ditetapkanBlock ? findFirstGregorianDateIso(ditetapkanBlock) : undefined;
    if (ditetapkanDate) {
      meta.tgl_mulai_sk = ditetapkanDate;
    }
  }

  // 3. Fallback ke seluruh tanggal Masehi yang ditemukan — WAJIB diurutkan kronologis (awal <= akhir)
  //    agar tanggal berakhir yang ditulis lebih dulu di diktum Menetapkan tidak tertukar menjadi tanggal mulai.
  const uniqueDates = Array.from(
    new Set(
      Array.from(
        normalizedSpaceText.matchAll(
          new RegExp(`\\b(\\d{1,2})\\s+${INDO_MONTH_PATTERN}\\s+(20\\d{2})\\b`, 'gi')
        )
      )
        .filter((m) => !HIJRI_MONTHS_PATTERN.test(m[0]))
        .map((m) => parseIndonesianDateToIso(m[1], m[2], m[3]))
        .filter((d): d is string => Boolean(d))
    )
  ).sort((a, b) => a.localeCompare(b));

  if (!meta.tgl_mulai_sk && !meta.tgl_berakhir_sk) {
    if (uniqueDates.length >= 2) {
      meta.tgl_mulai_sk = uniqueDates[0];
      const startMs = new Date(`${uniqueDates[0]}T00:00:00Z`).getTime();
      const lastIso = uniqueDates[uniqueDates.length - 1];
      const endMs = new Date(`${lastIso}T00:00:00Z`).getTime();
      const diffDays = (endMs - startMs) / (1000 * 60 * 60 * 24);
      if (diffDays >= 60) {
        meta.tgl_berakhir_sk = lastIso;
        meta.hasExplicitEndDate = true;
      } else if (meta.tingkatan) {
        meta.tgl_berakhir_sk = computeDefaultSkEndDate(meta.tgl_mulai_sk, meta.tingkatan);
        meta.hasExplicitEndDate = false;
      }
    } else if (uniqueDates.length === 1) {
      meta.tgl_mulai_sk = uniqueDates[0];
    }
  } else if (!meta.tgl_mulai_sk && meta.tgl_berakhir_sk) {
    const earlier = uniqueDates.filter((d) => d < meta.tgl_berakhir_sk!);
    if (earlier.length > 0) {
      meta.tgl_mulai_sk = earlier[0];
    }
  } else if (meta.tgl_mulai_sk && !meta.tgl_berakhir_sk) {
    const later = uniqueDates.filter((d) => {
      const startMs = new Date(`${meta.tgl_mulai_sk}T00:00:00Z`).getTime();
      const endMs = new Date(`${d}T00:00:00Z`).getTime();
      return (endMs - startMs) / (1000 * 60 * 60 * 24) >= 60;
    });
    if (later.length > 0) {
      meta.tgl_berakhir_sk = later[later.length - 1];
      meta.hasExplicitEndDate = true;
    }
  }

  // 4. Validasi jika tanggal berakhir malah lebih awal dari tanggal mulai -> tukar
  if (meta.tgl_mulai_sk && meta.tgl_berakhir_sk && meta.tgl_berakhir_sk < meta.tgl_mulai_sk) {
    const tmp = meta.tgl_mulai_sk;
    meta.tgl_mulai_sk = meta.tgl_berakhir_sk;
    meta.tgl_berakhir_sk = tmp;
  }

  // 5. Fallback ke "MASA KHIDMAT / MASA BAKTI YYYY-YYYY" bila tanggal lengkap tidak ditemukan
  const khidmatMatch = normalizedSpaceText.match(/MASA\s+(?:KHIDMAT|BAKTI)\s*[:\-]?\s*(20\d{2})\s*[-–]\s*(20\d{2})/i);
  if (khidmatMatch) {
    const startYear = khidmatMatch[1];
    const endYear = khidmatMatch[2];
    if (!meta.tgl_mulai_sk && !meta.tgl_berakhir_sk) {
      meta.tgl_mulai_sk = `${startYear}-01-01`;
      meta.tgl_berakhir_sk = `${endYear}-12-31`;
      meta.hasExplicitEndDate = false;
    } else if (!meta.tgl_mulai_sk && meta.tgl_berakhir_sk) {
      meta.tgl_mulai_sk = `${startYear}-01-01`;
    } else if (meta.tgl_mulai_sk && !meta.tgl_berakhir_sk) {
      const startYearFromDate = Number(meta.tgl_mulai_sk.slice(0, 4));
      if (Number(endYear) >= startYearFromDate && Number(endYear) - startYearFromDate <= 3) {
        const [, mm, dd] = meta.tgl_mulai_sk.split('-');
        meta.tgl_berakhir_sk = `${endYear}-${mm}-${dd}`;
        meta.hasExplicitEndDate = false;
      } else if (meta.tingkatan) {
        meta.tgl_berakhir_sk = computeDefaultSkEndDate(meta.tgl_mulai_sk, meta.tingkatan);
        meta.hasExplicitEndDate = false;
      }
    }
  } else if (meta.tgl_mulai_sk && !meta.tgl_berakhir_sk && meta.tingkatan) {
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
    .filter((name) => hasValidSkPersonName(name) && !isLegalClauseNotPersonName(name));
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
  let inDiktumPreamble = false;
  let hasEnteredLampiran = false;
  let inClosingFooter = false;

  const pushEntry = (jabatanRaw: string, namaRaw: string) => {
    const cleanJabatan = jabatanRaw
      .replace(/^[IVXLCDM]+\.\s*/i, '')
      .replace(/^[0-9]+[.)]\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (isNonStructuralSkKey(cleanJabatan)) return;

    const isPatron =
      currentSectionType === 'PELINDUNG_PEMBINA' ||
      isNonCadrePatronPosition(cleanJabatan, currentUnitBidang);

    const names = splitNamesList(namaRaw);
    for (const nama of names) {
      if (!isValidSkStructureEntry(cleanJabatan, nama, currentUnitBidang)) continue;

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
    // 0a. Detect explicit Lampiran / Susunan Pengurus start (re-enters structure parsing after Page 1 SK diktum)
    if (
      /^(?:lampiran\b|susunan\s+pengurus\b)/i.test(line) &&
      !line.toLowerCase().startsWith('lampiran :') &&
      !line.toLowerCase().startsWith('lampiran:')
    ) {
      inDiktumPreamble = false;
      inClosingFooter = false;
      hasEnteredLampiran = true;
      pendingJabatan = null;
      continue;
    }

    // 0b. Detect SK Body / Diktum markers (Menimbang, Mengingat, Memutuskan, Menetapkan) before Lampiran
    if (
      !hasEnteredLampiran &&
      /^(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|bismillah|surat\s+keputusan)\b/i.test(
        line
      )
    ) {
      inDiktumPreamble = true;
      pendingJabatan = null;
      continue;
    }

    // 0c. Detect Closing / Signature / Tembusan block
    if (
      /^(?:ditetapkan\s+di\b|wallahul\s+muwaffiq|tembusan\b|di\s*tembus(?:kan)?\b|ditembuskan\b)/i.test(
        line
      )
    ) {
      inClosingFooter = true;
      pendingJabatan = null;
      continue;
    }

    // 1. Check section headers (PENGURUS HARIAN, DEPARTEMEN ..., BADAN ..., LEMBAGA ...)
    const header = detectSectionHeader(line);
    if (header) {
      currentUnitBidang = header.unit_bidang;
      currentSectionType = header.section_type;
      pendingJabatan = null;
      inDiktumPreamble = false;
      inClosingFooter = false;
      hasEnteredLampiran = true;
      continue;
    }

    // Skip lines belonging to SK diktum preamble or closing signature/tembusan block
    if (inDiktumPreamble || inClosingFooter) {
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

      // Skip all non-structural SK diktum / metadata / tembusan / footer keys
      if (isNonStructuralSkKey(left)) {
        pendingJabatan = null;
        continue;
      }

      if (left.length <= 80) {
        if (right.length > 0) {
          if (isPlaceholderSkName(right) || isLegalClauseNotPersonName(right)) {
            pendingJabatan = null;
          } else {
            pushEntry(left, right);
            pendingJabatan = left;
          }
        } else {
          // e.g. "Anggota :" followed by bulleted/numbered names on subsequent lines
          pendingJabatan = left;
        }
        continue;
      }
    }

    // 3. Handle multi-line list beneath pendingJabatan (e.g., "1. Rekan Ali" or "- Rekanita Siti")
    if (
      pendingJabatan &&
      !isNonStructuralSkKey(pendingJabatan) &&
      /^(?:[0-9]+[.)]|[\-–—•*])\s+/.test(line)
    ) {
      pushEntry(pendingJabatan, line);
      continue;
    }
  }

  if (entries.length === 0) {
    warnings.push(
      'Tidak ditemukan baris format "Jabatan : Nama". Pastikan lampiran SP menggunakan format baris ke bawah seperti "Ketua : Rekan Ahmad".'
    );
  }

  const unmatchedCadreCount = entries.filter(
    (e) => e.match_confidence === 'unmatched' && !e.is_non_cadre_patron
  ).length;
  if (unmatchedCadreCount > 0) {
    warnings.push(
      `${unmatchedCadreCount} pengurus kader belum cocok otomatis dengan Data Anggota (pencocokan utama memakai Nama karena SP tidak wajib mencantumkan NIA). Anda dapat menautkan akun/NIA secara manual di tabel.`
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
