export type LetterPaperCode = 'A4' | 'A4_LANDSCAPE' | 'F4_IPNU' | 'F4_IPPNU';

export interface LetterPaperSpec {
  code: LetterPaperCode;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  dimensionText: string;
  regulationNote: string;
  sheetAspectClass: string;
  sheetWidthClass: string;
}

export interface ResolvePaperSpecInput {
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  templateName?: string;
  templateType?: string;
  templateCategory?: string;
  templateIndeks?: string;
  kodeIndeksKhusus?: string;
  isKeputusanTemplate?: boolean;
  bodyText?: string;
}

const PAPER_A4_PORTRAIT: Omit<LetterPaperSpec, 'regulationNote'> = {
  code: 'A4',
  label: 'A4 Portrait',
  shortLabel: 'A4',
  widthMm: 210,
  heightMm: 297,
  orientation: 'portrait',
  dimensionText: '21 × 29,7 cm',
  sheetAspectClass: 'min-h-[820px]',
  sheetWidthClass: 'max-w-[760px]',
};

const PAPER_A4_LANDSCAPE: Omit<LetterPaperSpec, 'regulationNote'> = {
  code: 'A4_LANDSCAPE',
  label: 'A4 Landscape',
  shortLabel: 'A4-L',
  widthMm: 297,
  heightMm: 210,
  orientation: 'landscape',
  dimensionText: '29,7 × 21 cm',
  sheetAspectClass: 'min-h-[600px]',
  sheetWidthClass: 'max-w-[960px]',
};

const PAPER_F4_IPNU: Omit<LetterPaperSpec, 'regulationNote'> = {
  code: 'F4_IPNU',
  label: 'F4 / Folio',
  shortLabel: 'F4',
  widthMm: 215,
  heightMm: 330,
  orientation: 'portrait',
  dimensionText: '21,5 × 33 cm',
  sheetAspectClass: 'min-h-[920px]',
  sheetWidthClass: 'max-w-[760px]',
};

const PAPER_F4_IPPNU: Omit<LetterPaperSpec, 'regulationNote'> = {
  code: 'F4_IPPNU',
  label: 'F4 / Folio',
  shortLabel: 'F4',
  widthMm: 220,
  heightMm: 330,
  orientation: 'portrait',
  dimensionText: '22 × 33 cm',
  sheetAspectClass: 'min-h-[920px]',
  sheetWidthClass: 'max-w-[775px]',
};

/**
 * Determines official paper size based on:
 * - PP IPNU (PO Administrasi Konbes II 2024 BAB III Pasal 7):
 *   - Sertifikat / Piagam -> A4 Landscape (297 x 210 mm)
 *   - Surat berkonsideran (SK, SKB, Keputusan, Ketetapan, atau Mandat/Tugas berkonsideran) -> F4 (215 x 330 mm)
 *   - Surat umum / lainnya -> A4 Portrait (210 x 297 mm)
 * - PP IPPNU (Pedoman Administrasi Konbes 2024 BAB V Pasal 20):
 *   - Sertifikat / Piagam -> A4 Landscape (297 x 210 mm)
 *   - Surat Pengesahan -> A4 Portrait (210 x 297 mm)
 *   - Semua jenis surat lainnya -> F4 (220 x 330 mm / 33 x 22 cm)
 */
export function resolveOfficialPaperSpec(input: ResolvePaperSpecInput): LetterPaperSpec {
  const name = (input.templateName || '').trim();
  const type = (input.templateType || '').trim();
  const category = (input.templateCategory || '').trim();
  const combinedMeta = `${name} ${type} ${category}`.toLowerCase();
  const body = (input.bodyText || '').trim();
  const specialCode = (input.kodeIndeksKhusus || '').trim().toUpperCase();

  const isSertifikat = /\b(sertifikat|piagam|syahadah)\b/i.test(combinedMeta);
  if (isSertifikat) {
    return {
      ...PAPER_A4_LANDSCAPE,
      regulationNote:
        input.organisasi === 'IPPNU'
          ? 'Konbes IPPNU 2024 Bab V Pasal 20 (Sertifikat: A4 Landscape)'
          : 'PO Administrasi IPNU Konbes II 2024 Bab III Pasal 7 (Sertifikat: A4 Landscape)',
    };
  }

  // Detect IPPNU Surat Pengesahan (exclude Rekomendasi/Permohonan/Lembar Pengesahan Proposal)
  const isPengesahanName =
    /\bpengesahan\b/i.test(`${name} ${type}`) &&
    !/\b(rekomendasi|srp|permohonan|lembar pengesahan|proposal|lpj)\b/i.test(`${name} ${type}`);
  const isSuratPengesahan = isPengesahanName || specialCode === 'SP';

  if (input.organisasi === 'IPPNU') {
    if (isSuratPengesahan) {
      return {
        ...PAPER_A4_PORTRAIT,
        regulationNote: 'Konbes IPPNU 2024 Bab V Pasal 20 (Surat Pengesahan: A4 21 × 29,7 cm)',
      };
    }
    return {
      ...PAPER_F4_IPPNU,
      regulationNote: 'Konbes IPPNU 2024 Bab V Pasal 20 (Surat Umum/Khusus: F4 22 × 33 cm)',
    };
  }

  // IPNU or BERSAMA (IPNU-IPPNU)
  const hasKonsideranBody =
    (/\bmenimbang\s*:/i.test(body) && (/\bmengingat\s*:/i.test(body) || /\bmemutuskan\b/i.test(body))) ||
    (/\bmemperhatikan\s*:/i.test(body) && /\bmenetapkan\s*:/i.test(body));

  const isKonsideranDocType =
    Boolean(input.isKeputusanTemplate) ||
    input.templateIndeks === '01' ||
    specialCode === 'SK' ||
    specialCode === 'SKB' ||
    specialCode === 'SP' ||
    specialCode === 'SPK' ||
    specialCode === 'SPH' ||
    /\b(sk|skb|surat keputusan|keputusan|ketetapan)\b/i.test(`${name} ${type}`);

  const hasKonsideran = isKonsideranDocType || hasKonsideranBody;

  if (hasKonsideran) {
    return {
      ...PAPER_F4_IPNU,
      regulationNote:
        input.organisasi === 'BERSAMA'
          ? 'Standar Bersama IPNU-IPPNU (Surat Keputusan/Konsideran: F4 21,5 × 33 cm)'
          : 'PO Administrasi IPNU Konbes II 2024 Bab III Pasal 7 (Konsideran/SK: F4 21,5 × 33 cm)',
    };
  }

  return {
    ...PAPER_A4_PORTRAIT,
    regulationNote:
      input.organisasi === 'BERSAMA'
        ? 'Standar Bersama IPNU-IPPNU (Surat Umum: A4 21 × 29,7 cm)'
        : 'PO Administrasi IPNU Konbes II 2024 Bab III Pasal 7 (Umum: A4 21 × 29,7 cm)',
  };
}
