import {
  DESA_PER_KECAMATAN,
  KECAMATAN_CIREBON,
  SEKOLAH_PER_KECAMATAN,
  SchoolEntry,
} from '../data/cirebonWilayahData';

export type BanomType = 'IPNU' | 'IPPNU';
export type TingkatanPimpinan = 'PC' | 'PAC' | 'PK' | 'PR';

export const BANOM_OPTIONS: { value: BanomType; label: string; fullName: string }[] = [
  { value: 'IPNU', label: 'IPNU', fullName: 'Ikatan Pelajar Nahdlatul Ulama' },
  { value: 'IPPNU', label: 'IPPNU', fullName: 'Ikatan Pelajar Putri Nahdlatul Ulama' },
];

export const TINGKATAN_OPTIONS: {
  value: TingkatanPimpinan;
  shortLabel: string;
  fullLabel: string;
  scopeLabel: string;
  placeholder: string;
}[] = [
  {
    value: 'PC',
    shortLabel: 'PC',
    fullLabel: 'Pimpinan Cabang (PC)',
    scopeLabel: 'Kabupaten Cirebon',
    placeholder: 'PC IPNU / IPPNU Kabupaten Cirebon',
  },
  {
    value: 'PAC',
    shortLabel: 'PAC',
    fullLabel: 'Pimpinan Anak Cabang (PAC)',
    scopeLabel: 'Kecamatan',
    placeholder: 'Pilih kecamatan PAC',
  },
  {
    value: 'PK',
    shortLabel: 'PK',
    fullLabel: 'Pimpinan Komisariat (PK)',
    scopeLabel: 'Sekolah / Madrasah / Pesantren',
    placeholder: 'Pilih SLTP / SLTA Negeri / Swasta',
  },
  {
    value: 'PR',
    shortLabel: 'PR',
    fullLabel: 'Pimpinan Ranting (PR)',
    scopeLabel: 'Desa / Kelurahan',
    placeholder: 'Pilih desa / kelurahan ranting',
  },
];

const VALID_TINGKATAN = new Set<TingkatanPimpinan>(['PC', 'PAC', 'PK', 'PR']);

export function normalizeBanom(value?: string | null): BanomType | '' {
  if (!value) return '';
  const upper = value.trim().toUpperCase();
  if (upper === 'IPPNU') return 'IPPNU';
  if (upper === 'IPNU') return 'IPNU';
  return '';
}

export function normalizeTingkatan(value?: string | null): TingkatanPimpinan | '' {
  if (!value) return '';
  const upper = value.trim().toUpperCase() as TingkatanPimpinan;
  return VALID_TINGKATAN.has(upper) ? upper : '';
}

export function getTingkatanLabel(value?: string | null): string {
  switch (normalizeTingkatan(value)) {
    case 'PC':
      return 'Pimpinan Cabang (PC)';
    case 'PAC':
      return 'Pimpinan Anak Cabang (PAC)';
    case 'PK':
      return 'Pimpinan Komisariat (PK)';
    case 'PR':
      return 'Pimpinan Ranting (PR)';
    default:
      return value?.trim() || 'Belum Diatur';
  }
}

export function formatAsalPimpinan(
  banom: BanomType,
  tingkatan: TingkatanPimpinan,
  wilayahDetail?: string,
  kecamatanDetail?: string
): string {
  const cleanDetail = (wilayahDetail || '').trim();
  const cleanKec =
    kecamatanDetail && kecamatanDetail !== 'SEMUA' ? kecamatanDetail.trim() : '';

  let formatted = '';

  if (tingkatan === 'PC') {
    formatted = `PC ${banom} Kabupaten Cirebon`;
  } else if (tingkatan === 'PAC') {
    formatted = cleanDetail
      ? `PAC ${banom} Kec. ${cleanDetail}`
      : cleanKec
        ? `PAC ${banom} Kec. ${cleanKec}`
        : `PAC ${banom} Kab. Cirebon`;
  } else if (tingkatan === 'PR') {
    if (cleanDetail) {
      if (/^PR\s+(IPNU|IPPNU)\b/i.test(cleanDetail)) {
        formatted = cleanDetail;
      } else {
        const desaLabel = /^(Desa|Kel\.?|Kelurahan)\s+/i.test(cleanDetail)
          ? cleanDetail
          : `Desa ${cleanDetail}`;
        const hasKec = /,\s*Kec\./i.test(desaLabel);
        formatted =
          cleanKec && !hasKec
            ? `PR ${banom} ${desaLabel}, Kec. ${cleanKec}`
            : `PR ${banom} ${desaLabel}`;
      }
    } else {
      formatted = cleanKec ? `PR ${banom} Kec. ${cleanKec}` : `PR ${banom} Kab. Cirebon`;
    }
  } else {
    if (cleanDetail) {
      if (/^PK\s+(IPNU|IPPNU)\b/i.test(cleanDetail)) {
        formatted = cleanDetail;
      } else {
        formatted = `PK ${banom} ${cleanDetail}`;
      }
    } else {
      formatted = cleanKec ? `PK ${banom} Kec. ${cleanKec}` : `PK ${banom} Kab. Cirebon`;
    }
  }

  return formatted.slice(0, 160);
}

export interface InferredOriginFields {
  kecamatan: string;
  detail: string;
  schoolMatch?: SchoolEntry;
}

export function inferOriginFields(
  asalRaw?: string | null,
  tingkatan?: TingkatanPimpinan | ''
): InferredOriginFields {
  const raw = (asalRaw || '').trim();
  if (!raw) {
    return { kecamatan: '', detail: '' };
  }

  const upperRaw = raw.toUpperCase();
  let matchedKec: string =
    KECAMATAN_CIREBON.find((kec) => upperRaw.includes(kec)) || '';

  if (tingkatan === 'PC') {
    return { kecamatan: '', detail: '' };
  }

  if (tingkatan === 'PAC') {
    return { kecamatan: matchedKec, detail: matchedKec };
  }

  if (tingkatan === 'PR') {
    let cleaned = raw
      .replace(/^PR\s+(IPNU|IPPNU)\s+/i, '')
      .replace(/,\s*Kec\.\s*[^,]+$/i, '')
      .replace(/^(Desa|Kel\.?|Kelurahan)\s+/i, '')
      .trim();

    if (matchedKec && DESA_PER_KECAMATAN[matchedKec]) {
      const exactDesa = DESA_PER_KECAMATAN[matchedKec].find(
        (d) => d.toLowerCase() === cleaned.toLowerCase()
      );
      if (exactDesa) cleaned = exactDesa;
    } else {
      for (const [kec, desas] of Object.entries(DESA_PER_KECAMATAN)) {
        const found = desas.find((d) => d.toLowerCase() === cleaned.toLowerCase());
        if (found) {
          matchedKec = kec;
          cleaned = found;
          break;
        }
      }
    }

    if (/^Kab\.?\s*Cirebon$/i.test(cleaned) || /^Kec\.\s*/i.test(cleaned)) {
      cleaned = '';
    }

    return { kecamatan: matchedKec, detail: cleaned };
  }

  if (tingkatan === 'PK') {
    const cleaned = raw
      .replace(/^PK\s+(IPNU|IPPNU)\s+/i, '')
      .replace(/,\s*Kec\.\s*[^,]+$/i, '')
      .trim();

    if (!cleaned || /^Kab\.?\s*Cirebon$/i.test(cleaned) || /^Kec\.\s*/i.test(cleaned)) {
      return { kecamatan: matchedKec, detail: '' };
    }

    for (const [kec, schools] of Object.entries(SEKOLAH_PER_KECAMATAN)) {
      const found = schools.find((s) => s.nama.toLowerCase() === cleaned.toLowerCase());
      if (found) {
        return { kecamatan: kec, detail: found.nama, schoolMatch: found };
      }
    }

    return { kecamatan: matchedKec, detail: cleaned };
  }

  return { kecamatan: matchedKec, detail: raw };
}

export interface ResolvedUserOrigin {
  banom: BanomType | '';
  tingkatanPimpinan: TingkatanPimpinan | '';
  asalPimpinan: string;
  isComplete: boolean;
}

export function resolveUserOrigin(userData?: any, memberData?: any): ResolvedUserOrigin {
  const rawBanom = userData?.banom || memberData?.banom || memberData?.organisasi;
  let banom = normalizeBanom(rawBanom);
  const asalRaw = String(
    userData?.asalPimpinan || memberData?.namaSekolah || userData?.namaSekolah || userData?.sekolah || ''
  ).trim();

  if (!banom && asalRaw) {
    if (/\bIPPNU\b/i.test(asalRaw)) banom = 'IPPNU';
    else if (/\bIPNU\b/i.test(asalRaw)) banom = 'IPNU';
  }

  const tingkatan =
    normalizeTingkatan(userData?.tingkatanPimpinan) ||
    normalizeTingkatan(memberData?.statusPimpinan) ||
    normalizeTingkatan(userData?.statusPimpinan) ||
    normalizeTingkatan(userData?.role);

  return {
    banom,
    tingkatanPimpinan: tingkatan,
    asalPimpinan: asalRaw,
    isComplete: Boolean(banom && tingkatan && asalRaw),
  };
}
