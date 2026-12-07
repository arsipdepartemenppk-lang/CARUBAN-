/**
 * Official Letter Classification & Numbering Helpers
 * Aligned with:
 * - PP IPNU Pedoman Administrasi (SK Konbes II No. 11/Konbes/IPNU/XI/2024, Pasal 12)
 * - PP IPPNU Pedoman Administrasi (Konbes IPPNU 2024, Pasal 19, 22, 23)
 */

export type LetterOrg = 'IPNU' | 'IPPNU' | 'BERSAMA';
export type LetterClassificationCode = 'A' | 'B' | 'C';
export type LetterCodeMode = 'UMUM' | 'KHUSUS';

export interface ClassificationOption {
  code: LetterClassificationCode;
  label: string;
  shortLabel: string;
  description: string;
}

export const OFFICIAL_LETTER_CLASSIFICATIONS: ClassificationOption[] = [
  {
    code: 'A',
    label: 'A - Internal Organisasi',
    shortLabel: 'Internal (A)',
    description:
      'Surat untuk lingkungan internal IPNU / IPPNU (PP, PW, PC, PCI, PAC, PK, PR, CBP/KPP).',
  },
  {
    code: 'B',
    label: 'B - Eksternal Umum',
    shortLabel: 'Eksternal (B)',
    description:
      'Surat untuk pihak luar NU (Instansi Pemerintah, Sekolah/Kampus umum, Ormas/OKP lain, Kepolisian, Mitra).',
  },
  {
    code: 'C',
    label: 'C - Lingkungan NU & Banom',
    shortLabel: 'NU & Banom (C)',
    description:
      'Surat untuk Pengurus NU (PBNU/PWNU/PCNU/MWCNU/PRNU), Lembaga NU, dan Banom NU lain (Ansor, Fatayat, Muslimat, PMII, Pagar Nusa, dll.).',
  },
];

export const CLASSIFICATION_D_OFFICIAL_NOTE =
  'Kategori/kode D tidak terdapat dalam Pedoman Administrasi PP IPNU (Konbes II 2024 Pasal 12) maupun PP IPPNU (Konbes 2024 Pasal 19 & 22). Klasifikasi umum resmi hanya A (Internal), B (Eksternal), dan C (NU/Banom/Lembaga NU), sedangkan surat khusus memakai Kode Indeks Khusus (SK, SP, SRP, SM, ST, SE, dll.).';

export interface SpecialIndexOption {
  code: string;
  label: string;
  legacyNumericIndeks: '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08';
  orgs: ('IPNU' | 'IPPNU' | 'BERSAMA')[];
}

export const OFFICIAL_SPECIAL_INDEX_CODES: SpecialIndexOption[] = [
  { code: 'SK', label: 'SK - Surat Keputusan', legacyNumericIndeks: '01', orgs: ['IPNU', 'IPPNU', 'BERSAMA'] },
  { code: 'SP', label: 'SP - Surat Pengesahan', legacyNumericIndeks: '01', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SPk', label: 'SPk - Surat Pengangkatan', legacyNumericIndeks: '01', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SPh', label: 'SPh - Surat Pemberhentian', legacyNumericIndeks: '01', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SRP', label: 'SRP - Surat Rekomendasi Pengesahan', legacyNumericIndeks: '06', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SR', label: 'SR - Surat Rekomendasi', legacyNumericIndeks: '06', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SM', label: 'SM - Surat Mandat', legacyNumericIndeks: '02', orgs: ['IPNU', 'IPPNU'] },
  { code: 'ST', label: 'ST - Surat Tugas', legacyNumericIndeks: '02', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SPt', label: 'SPt - Surat Pengantar', legacyNumericIndeks: '05', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SI', label: 'SI - Surat Instruksi (IPNU)', legacyNumericIndeks: '05', orgs: ['IPNU'] },
  { code: 'S.Ins', label: 'S.Ins - Surat Instruksi (IPPNU)', legacyNumericIndeks: '05', orgs: ['IPPNU'] },
  { code: 'SE', label: 'SE - Surat Edaran', legacyNumericIndeks: '05', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SKt', label: 'SKt - Surat Keterangan (IPNU)', legacyNumericIndeks: '07', orgs: ['IPNU'] },
  { code: 'S.Ket', label: 'S.Ket - Surat Keterangan (IPPNU)', legacyNumericIndeks: '07', orgs: ['IPPNU'] },
  { code: 'SPi', label: 'SPi - Surat Peringatan', legacyNumericIndeks: '08', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SPy', label: 'SPy - Surat Pernyataan', legacyNumericIndeks: '07', orgs: ['IPNU', 'IPPNU'] },
  { code: 'SKu', label: 'SKu - Surat Kuasa (IPNU)', legacyNumericIndeks: '02', orgs: ['IPNU'] },
  { code: 'Sk', label: 'Sk - Surat Kuasa (IPPNU)', legacyNumericIndeks: '02', orgs: ['IPPNU'] },
  { code: 'SKB', label: 'SKB - Surat Keputusan Bersama', legacyNumericIndeks: '01', orgs: ['BERSAMA'] },
];

export function resolveSpecialCodeForOrg(
  rawSpecialCode: string | undefined,
  legacyIndeks: string | undefined,
  org: LetterOrg
): string {
  const code = (rawSpecialCode || '').trim();
  if (org === 'IPPNU') {
    if (code === 'SI') return 'S.Ins';
    if (code === 'SKt') return 'S.Ket';
    if (code === 'SKu') return 'Sk';
    if (code) return code;
    switch (legacyIndeks) {
      case '01': return 'SK';
      case '02': return 'SM';
      case '05': return 'SPt';
      case '06': return 'SRP';
      case '07': return 'S.Ket';
      case '08': return 'SPi';
      default: return 'SK';
    }
  }

  if (org === 'BERSAMA') {
    if (code === 'SK' || legacyIndeks === '01') return 'SKB';
    if (code) return code;
  }

  if (code === 'S.Ins') return 'SI';
  if (code === 'S.Ket') return 'SKt';
  if (code === 'Sk') return 'SKu';
  if (code) return code;

  switch (legacyIndeks) {
    case '01': return 'SK';
    case '02': return 'SM';
    case '05': return 'SPt';
    case '06': return 'SRP';
    case '07': return 'SKt';
    case '08': return 'SPi';
    default: return 'SK';
  }
}

export function inferSpecialCodeFromTemplate(params: {
  name?: string;
  type?: string;
  category?: string;
  indeks?: string;
  kodeIndeksKhusus?: string;
  organisasi?: LetterOrg;
}): { codeMode: LetterCodeMode; specialCode: string } {
  if (params.kodeIndeksKhusus) {
    return { codeMode: 'KHUSUS', specialCode: params.kodeIndeksKhusus };
  }

  const nameLower = (params.name || '').toLowerCase();
  const typeLower = (params.type || '').toLowerCase();

  if (params.category === 'SK' || params.indeks === '01' || nameLower.includes('surat keputusan')) {
    return { codeMode: 'KHUSUS', specialCode: params.organisasi === 'BERSAMA' ? 'SKB' : 'SK' };
  }
  if (nameLower.includes('surat pengesahan') || typeLower === 'pengesahan') {
    return { codeMode: 'KHUSUS', specialCode: 'SP' };
  }
  if (nameLower.includes('rekomendasi pengesahan') || nameLower.includes('(srp)')) {
    return { codeMode: 'KHUSUS', specialCode: 'SRP' };
  }
  if (nameLower.includes('rekomendasi') || params.indeks === '06') {
    return { codeMode: 'KHUSUS', specialCode: 'SR' };
  }
  if (nameLower.includes('mandat') || typeLower === 'mandat') {
    return { codeMode: 'KHUSUS', specialCode: 'SM' };
  }
  if (nameLower.includes('surat tugas') || typeLower === 'tugas') {
    return { codeMode: 'KHUSUS', specialCode: 'ST' };
  }
  if (nameLower.includes('pengantar') || typeLower === 'pengantar') {
    return { codeMode: 'KHUSUS', specialCode: 'SPt' };
  }
  if (nameLower.includes('instruksi') || typeLower === 'instruksi') {
    return { codeMode: 'KHUSUS', specialCode: 'SI' };
  }
  if (nameLower.includes('edaran') || typeLower === 'edaran') {
    return { codeMode: 'KHUSUS', specialCode: 'SE' };
  }
  if (nameLower.includes('surat keterangan')) {
    return { codeMode: 'KHUSUS', specialCode: 'SKt' };
  }
  if (nameLower.includes('surat peringatan')) {
    return { codeMode: 'KHUSUS', specialCode: 'SPi' };
  }
  if (nameLower.includes('surat pernyataan')) {
    return { codeMode: 'KHUSUS', specialCode: 'SPy' };
  }
  if (nameLower.includes('surat kuasa')) {
    return { codeMode: 'KHUSUS', specialCode: 'SKu' };
  }

  return { codeMode: 'UMUM', specialCode: 'SK' };
}

function parseLocalDate(dateStr?: string): Date {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = dateStr ? new Date(dateStr) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function getRomanMonth(dateStr?: string): string {
  const d = parseLocalDate(dateStr);
  const romanMonths = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  return romanMonths[d.getMonth()] || 'I';
}

export interface BuildLetterNumberOptions {
  organisasi: LetterOrg;
  isPanitiaMode: boolean;
  namaAcaraPanitia?: string;
  nomorUrut: string;
  kodeTingkat: string;
  klasifikasi: LetterClassificationCode;
  indeksSurat?: string;
  codeMode?: LetterCodeMode;
  kodeKhusus?: string;
  periodisasi?: string;
  tanggalPenerbitan?: string;
}

/**
 * Generates official letter numbers conforming to PP IPNU Konbes II 2024 & PP IPPNU Konbes 2024:
 * - IPNU: `[No]/[Tingkat]/[Kode Indeks]/[Periodisasi]/7354/[Bulan Romawi]/[2-Digit Tahun]`
 *         (Panitia: `[No]/[Tingkat]/Pan-[ACARA]/[Kode Indeks]/[Periodisasi]/7354/[Bulan]/[2-Digit Tahun]`)
 * - IPPNU: `[No]/[Tingkat]/[Kode Indeks]/7455/[Periodisasi]/[Bulan Romawi]/[4-Digit Tahun]`
 *          (Panitia: `[No]/[Tingkat]/Pan-[ACARA]/[Kode Indeks]/7455/[Periodisasi]/[Bulan]/[4-Digit Tahun]`)
 * - BERSAMA:
 *   - Panitia Bersama (Pasal 23 IPPNU): `[No]/[Tingkat]/Pan-[ACARA]/IPNU-IPPNU/[Bulan Romawi]/[4-Digit Tahun]`
 *   - Keputusan Bersama (SKB): `[No]/[Tingkat]/SKB/IPNU-IPPNU/[Bulan Romawi]/[4-Digit Tahun]`
 *   - Umum Bersama: `[No]/[Tingkat]/[Kode]/IPNU-IPPNU/[Periodisasi]/7354-7455/[Bulan Romawi]/[4-Digit Tahun]`
 */
export function buildOfficialLetterNumber(opts: BuildLetterNumberOptions): string {
  const noUrutVal = (opts.nomorUrut || '001').trim();
  const tingkatVal = (opts.kodeTingkat || 'PC').trim().toUpperCase();
  const periodisasiVal = (opts.periodisasi || 'XX').trim().toUpperCase() || 'XX';
  const d = parseLocalDate(opts.tanggalPenerbitan);
  const bulanRomawi = getRomanMonth(opts.tanggalPenerbitan);
  const yearFull = String(d.getFullYear());
  const yearTwo = yearFull.slice(-2);

  const acaraSlug = (opts.namaAcaraPanitia || 'EVENT')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');

  const slotKode =
    opts.codeMode === 'KHUSUS'
      ? resolveSpecialCodeForOrg(opts.kodeKhusus, opts.indeksSurat, opts.organisasi)
      : opts.klasifikasi || 'A';

  if (opts.organisasi === 'IPPNU') {
    const panSeg = opts.isPanitiaMode ? `Pan-${acaraSlug}/` : '';
    return `${noUrutVal}/${tingkatVal}/${panSeg}${slotKode}/7455/${periodisasiVal}/${bulanRomawi}/${yearFull}`;
  }

  if (opts.organisasi === 'BERSAMA') {
    if (opts.isPanitiaMode) {
      return `${noUrutVal}/${tingkatVal}/Pan-${acaraSlug}/IPNU-IPPNU/${bulanRomawi}/${yearFull}`;
    }
    if (opts.codeMode === 'KHUSUS' && slotKode === 'SKB') {
      return `${noUrutVal}/${tingkatVal}/SKB/IPNU-IPPNU/${bulanRomawi}/${yearFull}`;
    }
    return `${noUrutVal}/${tingkatVal}/${slotKode}/IPNU-IPPNU/${periodisasiVal}/7354-7455/${bulanRomawi}/${yearFull}`;
  }

  // IPNU (Konbes II 2024 Pasal 12)
  const panSeg = opts.isPanitiaMode ? `Pan-${acaraSlug}/` : '';
  return `${noUrutVal}/${tingkatVal}/${panSeg}${slotKode}/${periodisasiVal}/7354/${bulanRomawi}/${yearTwo}`;
}
