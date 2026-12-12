import type { Workspace, WorkspaceBanom, WorkspaceTingkatan } from '../types/workspace';
import { OFFICIAL_SPECIAL_INDEX_CODES, type SpecialIndexOption } from './letterNumbering';
import { LOGO_IPNU, LOGO_IPPNU } from './pdfUtils';
import { parseDateSafe, toISODateString } from './dateUtils';

export interface WorkspaceKopSpec {
  banom: WorkspaceBanom;
  logoUrl: string;
  tingkatPimpinan: string;
  organisasiNama: string;
  namaWilayah: string;
  alamatSekretariat: string;
  brandHex: '#006633' | '#00592e';
  brandRgb: [number, number, number];
  fontStyle: 'sans' | 'serif';
  pdfFont: 'helvetica' | 'times';
  docxFont: 'Arial' | 'Times New Roman';
}

export interface PedomanBanomProfile {
  banom: WorkspaceBanom;
  tingkatan: WorkspaceTingkatan;
  kodeOrganisasi: '7354' | '7455';
  pedomanTitle: string;
  tingkatanFull: string;
  masaKhidmatYears: number;
  masaKhidmatLabel: string;
  forumTertinggi: string;
  instansiPengesahSk: string;
  letterFormatFormula: string;
  paperRuleSummary: string;
  semiOtonomLabel: string;
  lembagaBaku: string[];
  departemenBaku: string[];
  forumRapatOptions: string[];
  specialLetterCodes: SpecialIndexOption[];
  tupoksiSekretaris: string;
  tupoksiBendahara: string;
}

const TINGKATAN_DETAILS: Record<
  WorkspaceTingkatan,
  {
    full: string;
    masaKhidmatYears: number;
    masaKhidmat: string;
    forum: string;
    pengesah: string;
  }
> = {
  PC: {
    full: 'Pimpinan Cabang',
    masaKhidmatYears: 2,
    masaKhidmat: '2 Tahun',
    forum: 'Konferensi Cabang (Konfercab)',
    pengesah: 'Pimpinan Pusat (PP) atas Rekomendasi PW',
  },
  PAC: {
    full: 'Pimpinan Anak Cabang',
    masaKhidmatYears: 2,
    masaKhidmat: '2 Tahun',
    forum: 'Konferensi Anak Cabang (Konferancab)',
    pengesah: 'Pimpinan Cabang (PC)',
  },
  PK: {
    full: 'Pimpinan Komisariat',
    masaKhidmatYears: 1,
    masaKhidmat: '1 Tahun',
    forum: 'Rapat Anggota Komisariat',
    pengesah: 'Pimpinan Cabang (PC) atas Rekomendasi PAC',
  },
  PR: {
    full: 'Pimpinan Ranting',
    masaKhidmatYears: 2,
    masaKhidmat: '2 Tahun',
    forum: 'Rapat Anggota Ranting',
    pengesah: 'Pimpinan Cabang (PC) atas Rekomendasi PAC',
  },
  PAR: {
    full: 'Pimpinan Anak Ranting',
    masaKhidmatYears: 1,
    masaKhidmat: '1 Tahun',
    forum: 'Rapat Anggota Anak Ranting',
    pengesah: 'Pimpinan Cabang / Anak Cabang',
  },
};

export function getMasaKhidmatYearsByTingkatan(tingkatan?: string | null): number {
  const normalized = String(tingkatan || '').trim().toUpperCase();
  if (normalized === 'PK' || normalized === 'PAR') {
    return 1;
  }
  if (normalized in TINGKATAN_DETAILS) {
    return TINGKATAN_DETAILS[normalized as WorkspaceTingkatan].masaKhidmatYears;
  }
  return 2;
}

/**
 * Computes the official SK end date (`YYYY-MM-DD`) by adding the tingkatan's
 * statutory term of office (PK/PAR = 1 tahun, PC/PAC/PR = 2 tahun) calendar-exact.
 */
export function computeDefaultSkEndDate(
  startDateIso?: string | null,
  tingkatan?: string | null
): string {
  const yearsToAdd = getMasaKhidmatYearsByTingkatan(tingkatan);
  const raw = String(startDateIso || '').trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);

  let year: number;
  let month: number; // 1-12
  let day: number; // 1-31

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const parsed = raw ? new Date(raw) : new Date();
    const valid = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    year = valid.getFullYear();
    month = valid.getMonth() + 1;
    day = valid.getDate();
  }

  const targetYear = year + yearsToAdd;
  const maxDayInTargetMonth = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  const targetDay = Math.min(day, maxDayInTargetMonth);

  return `${String(targetYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
    targetDay
  ).padStart(2, '0')}`;
}

export function computeDefaultMasaKhidmatPeriod(
  tingkatan?: string | null,
  startYear?: number
): string {
  const years = getMasaKhidmatYearsByTingkatan(tingkatan);
  const baseYear =
    typeof startYear === 'number' && Number.isFinite(startYear)
      ? Math.trunc(startYear)
      : new Date().getFullYear();
  return `${baseYear}-${baseYear + years}`;
}

export function deriveMasaKhidmatFromDates(
  tglMulai?: string | null,
  tglBerakhir?: string | null,
  tingkatan?: string | null
): string {
  const startMatch = String(tglMulai || '').trim().match(/^(\d{4})-/);
  const endMatch = String(tglBerakhir || '').trim().match(/^(\d{4})-/);
  if (startMatch && endMatch) {
    const startY = Number(startMatch[1]);
    const endY = Number(endMatch[1]);
    if (Number.isFinite(startY) && Number.isFinite(endY) && endY >= startY) {
      return `${startY}-${endY}`;
    }
  }
  if (startMatch) {
    return computeDefaultMasaKhidmatPeriod(tingkatan, Number(startMatch[1]));
  }
  return computeDefaultMasaKhidmatPeriod(tingkatan);
}

export interface SkDurationEvaluation {
  expectedYears: number;
  actualMonthsApprox: number | null;
  isMismatch: boolean;
  summaryLabel: string;
}

function normalizeDateInputToIso(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') {
    const isoPrefix = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoPrefix) return isoPrefix[1];
  }
  const parsed = parseDateSafe(value);
  if (!parsed) return '';
  return toISODateString(parsed);
}

export function evaluateSkDurationVsPedoman(
  tglMulai?: unknown,
  tglBerakhir?: unknown,
  tingkatan?: string | null
): SkDurationEvaluation {
  const expectedYears = getMasaKhidmatYearsByTingkatan(tingkatan);
  const expectedMonths = expectedYears * 12;

  const startIso = normalizeDateInputToIso(tglMulai);
  const endIso = normalizeDateInputToIso(tglBerakhir);
  const sMatch = startIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const eMatch = endIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sMatch || !eMatch) {
    return { expectedYears, actualMonthsApprox: null, isMismatch: false, summaryLabel: '' };
  }

  const startMs = Date.UTC(Number(sMatch[1]), Number(sMatch[2]) - 1, Number(sMatch[3]));
  const endMs = Date.UTC(Number(eMatch[1]), Number(eMatch[2]) - 1, Number(eMatch[3]));
  if (endMs <= startMs) {
    return {
      expectedYears,
      actualMonthsApprox: 0,
      isMismatch: true,
      summaryLabel: `Tanggal berakhir SK tidak boleh lebih awal dari tanggal mulai SK.`,
    };
  }

  const sY = Number(sMatch[1]);
  const sM = Number(sMatch[2]);
  const sD = Number(sMatch[3]);
  const eY = Number(eMatch[1]);
  const eM = Number(eMatch[2]);
  const eD = Number(eMatch[3]);

  const rawMonths = (eY - sY) * 12 + (eM - sM) + (eD - sD) / 30;
  const actualMonthsApprox = Math.max(1, Math.round(rawMonths));
  const isMismatch = Math.abs(rawMonths - expectedMonths) >= 3;

  const tierLabel = String(tingkatan || 'PAC').toUpperCase();
  const summaryLabel = isMismatch
    ? `Durasi SK tersimpan ~${actualMonthsApprox} bulan, tidak sesuai masa khidmat baku ${tierLabel} (${expectedYears} Tahun / ${expectedMonths} bulan).`
    : '';

  return {
    expectedYears,
    actualMonthsApprox,
    isMismatch,
    summaryLabel,
  };
}

export interface EffectiveWorkspaceSkDates {
  tglMulaiSk: string;
  storedEndDate: string;
  effectiveEndDate: string;
  wasCorrectedToPedoman: boolean;
  durationEval: SkDurationEvaluation;
}

/**
 * Resolves effective SK start/end dates according to PP IPNU-IPPNU statutory tenure.
 * Specifically corrects legacy PK/PAR workspaces whose DB `tgl_berakhir_sk` was still
 * stored as > 1 year (e.g. ~24 months) or missing before the 1-year rule was enforced.
 */
export function resolveEffectiveWorkspaceSkDates(params: {
  tglMulaiSk?: unknown;
  tglBerakhirSk?: unknown;
  tingkatan?: string | null;
}): EffectiveWorkspaceSkDates {
  const startIso = normalizeDateInputToIso(params.tglMulaiSk);
  const endIso = normalizeDateInputToIso(params.tglBerakhirSk);
  const startRaw = startIso || (typeof params.tglMulaiSk === 'string' ? params.tglMulaiSk.trim() : '');
  const endRaw = endIso || (typeof params.tglBerakhirSk === 'string' ? params.tglBerakhirSk.trim() : '');
  const normalizedTier = String(params.tingkatan || '').trim().toUpperCase();
  const durationEval = evaluateSkDurationVsPedoman(startIso || startRaw, endIso || endRaw, normalizedTier);

  const isOneYearTier = normalizedTier === 'PK' || normalizedTier === 'PAR';
  const hasStartIso = /^\d{4}-\d{2}-\d{2}$/.test(startIso);

  if (
    isOneYearTier &&
    hasStartIso &&
    (!endIso ||
      (durationEval.isMismatch &&
        durationEval.actualMonthsApprox !== null &&
        durationEval.actualMonthsApprox >= 15))
  ) {
    return {
      tglMulaiSk: startIso,
      storedEndDate: endRaw,
      effectiveEndDate: computeDefaultSkEndDate(startIso, normalizedTier),
      wasCorrectedToPedoman: true,
      durationEval,
    };
  }

  return {
    tglMulaiSk: startRaw,
    storedEndDate: endRaw,
    effectiveEndDate: endRaw,
    wasCorrectedToPedoman: false,
    durationEval,
  };
}

export function getPedomanBanomProfile(
  banom: WorkspaceBanom,
  tingkatan: WorkspaceTingkatan
): PedomanBanomProfile {
  const tier = TINGKATAN_DETAILS[tingkatan] || TINGKATAN_DETAILS.PAC;
  const isIppnu = banom === 'IPPNU';

  return {
    banom,
    tingkatan,
    kodeOrganisasi: isIppnu ? '7455' : '7354',
    pedomanTitle: isIppnu
      ? 'PD/PRT & Pedoman Administrasi PP IPPNU (Konbes 2024)'
      : 'PD/PRT & PPOA PP IPNU (Konbes II 2024)',
    tingkatanFull: `${tier.full} ${banom}`,
    masaKhidmatYears: tier.masaKhidmatYears,
    masaKhidmatLabel: tier.masaKhidmat,
    forumTertinggi: tier.forum,
    instansiPengesahSk: tier.pengesah,
    letterFormatFormula: isIppnu
      ? `[No]/${tingkatan}/[A|B|C|Kode]/7455/[Periodisasi]/[Bulan]/[Tahun 4 Digit]`
      : `[No]/${tingkatan}/[A|B|C|Kode]/[Periodisasi]/7354/[Bulan]/[Tahun 2 Digit]`,
    paperRuleSummary: isIppnu
      ? 'Umum/Khusus: F4 (22 × 33 cm) · Surat Pengesahan (SP): A4 (21 × 29,7 cm) · Sertifikat: A4 Landscape'
      : 'Surat Umum: A4 (21 × 29,7 cm) · Konsideran/SK: F4 (21,5 × 33 cm) · Sertifikat: A4 Landscape',
    semiOtonomLabel: isIppnu
      ? 'Korps Pelajar Putri (KPP) / DKC-DKAC-DKP'
      : 'Corp Brigade Pembangunan (CBP) / DKC-DKAC-DKP',
    lembagaBaku: isIppnu
      ? [
          'Lembaga Pers dan Penerbitan (LPP)',
          'Lembaga Ekonomi dan Kewirausahaan (LEK)',
          'Lembaga Konseling Pelajar (LKP)',
        ]
      : [
          'Lembaga Pers dan Penerbitan (LPP)',
          'Lembaga Ekonomi, Kewirausahaan & Koperasi (LEKAS)',
          'Lembaga Kajian Strategis & Pengembangan SDM',
        ],
    departemenBaku: [
      'Departemen Pengembangan Organisasi',
      'Departemen Pendidikan, Pengkaderan & Pengembangan SDM',
      'Departemen Dakwah & Pengabdian Masyarakat',
      'Departemen Jaringan Sekolah & Pondok Pesantren',
      'Departemen Olahraga, Seni & Budaya',
    ],
    forumRapatOptions: [
      'Rapat Pengurus Harian',
      'Rapat Pleno Pengurus',
      'Rapat Pimpinan (RAPIM)',
      'Rapat Kerja (RAKER)',
      'Rapat Koordinasi Bidang / Departemen',
      tier.forum,
    ],
    specialLetterCodes: OFFICIAL_SPECIAL_INDEX_CODES.filter((item) =>
      item.orgs.includes(banom)
    ),
    tupoksiSekretaris:
      'Mengelola kesekretariatan induk, penomoran & kode indeks surat resmi, buku agenda surat masuk-keluar, notulensi rapat harian/pleno, inventaris sekretariat, serta pengajuan mutasi data anggota dan pimpinan.',
    tupoksiBendahara:
      'Mengelola pembukuan kas umum, penerimaan iuran/donasi halal tidak mengikat, pencairan anggaran kegiatan bidang atas persetujuan Ketua, serta menyusun laporan pertanggungjawaban keuangan organisasi.',
  };
}

/**
 * Resolves the official single-banom Kop Surat specification (IPNU or IPPNU only — never combined)
 * identical to TemplateSurat & letterPdfExport.
 */
export function resolveWorkspaceKopSpec(
  workspace: Pick<Workspace, 'banom' | 'tingkatan' | 'nama_lembaga' | 'koordinat_gps' | 'zona_koorzon'>
): WorkspaceKopSpec {
  const isIppnu = workspace.banom === 'IPPNU';
  const tier = TINGKATAN_DETAILS[workspace.tingkatan] || TINGKATAN_DETAILS.PAC;
  const tingkatPimpinan = tier.full.toUpperCase();

  const rawName = String(workspace.nama_lembaga || '').trim();
  const strippedWilayah = rawName
    .replace(
      /^(?:PIMPINAN\s+(?:CABANG|ANAK\s+CABANG|KOMISARIAT|ANAK\s+RANTING|RANTING)|PC|PAC|PK|PAR|PR)\s+(?:IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA|IPNU\s*[-–/&]\s*IPPNU|IPPNU|IPNU)\s*/i,
      ''
    )
    .replace(/^(?:IPNU\s*[-–/&]\s*IPPNU|IPPNU|IPNU)\s*/i, '')
    .trim();

  const namaWilayah = (
    strippedWilayah ||
    (workspace.tingkatan === 'PC' ? 'KABUPATEN CIREBON' : rawName || 'KABUPATEN CIREBON')
  ).toUpperCase();

  const alamatSekretariat =
    String(workspace.koordinat_gps?.alamat || '').trim() ||
    'Sekretariat Kabupaten Cirebon';

  return {
    banom: isIppnu ? 'IPPNU' : 'IPNU',
    logoUrl: isIppnu ? LOGO_IPPNU : LOGO_IPNU,
    tingkatPimpinan,
    organisasiNama: isIppnu
      ? 'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
      : 'IKATAN PELAJAR NAHDLATUL ULAMA',
    namaWilayah,
    alamatSekretariat,
    brandHex: isIppnu ? '#00592e' : '#006633',
    brandRgb: isIppnu ? [0, 89, 46] : [0, 102, 51],
    fontStyle: isIppnu ? 'serif' : 'sans',
    pdfFont: isIppnu ? 'times' : 'helvetica',
    docxFont: isIppnu ? 'Times New Roman' : 'Arial',
  };
}
