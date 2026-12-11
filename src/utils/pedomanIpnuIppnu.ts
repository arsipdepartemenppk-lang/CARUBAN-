import type { Workspace, WorkspaceBanom, WorkspaceTingkatan } from '../types/workspace';
import { OFFICIAL_SPECIAL_INDEX_CODES, type SpecialIndexOption } from './letterNumbering';
import { LOGO_IPNU, LOGO_IPPNU } from './pdfUtils';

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
    masaKhidmat: string;
    forum: string;
    pengesah: string;
  }
> = {
  PC: {
    full: 'Pimpinan Cabang',
    masaKhidmat: '2 Tahun',
    forum: 'Konferensi Cabang (Konfercab)',
    pengesah: 'Pimpinan Pusat (PP) atas Rekomendasi PW',
  },
  PAC: {
    full: 'Pimpinan Anak Cabang',
    masaKhidmat: '2 Tahun',
    forum: 'Konferensi Anak Cabang (Konferancab)',
    pengesah: 'Pimpinan Cabang (PC)',
  },
  PK: {
    full: 'Pimpinan Komisariat',
    masaKhidmat: '1 Tahun',
    forum: 'Rapat Anggota Komisariat',
    pengesah: 'Pimpinan Cabang (PC) atas Rekomendasi PAC',
  },
  PR: {
    full: 'Pimpinan Ranting',
    masaKhidmat: '2 Tahun',
    forum: 'Rapat Anggota Ranting',
    pengesah: 'Pimpinan Cabang (PC) atas Rekomendasi PAC',
  },
  PAR: {
    full: 'Pimpinan Anak Ranting',
    masaKhidmat: '1–2 Tahun',
    forum: 'Rapat Anggota Anak Ranting',
    pengesah: 'Pimpinan Cabang / Anak Cabang',
  },
};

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
