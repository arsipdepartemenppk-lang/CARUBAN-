import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_LETTER_CLASSIFICATIONS,
  CLASSIFICATION_D_OFFICIAL_NOTE,
  buildOfficialLetterNumber,
  inferSpecialCodeFromTemplate,
  resolveSpecialCodeForOrg,
} from '../letterNumbering';

describe('letterNumbering Pedoman Administrasi PP IPNU & PP IPPNU Konbes 2024', () => {
  it('defines strictly A, B, and C official classifications and clarifies D is not used', () => {
    const codes = OFFICIAL_LETTER_CLASSIFICATIONS.map((c) => c.code);
    expect(codes).toEqual(['A', 'B', 'C']);
    expect(CLASSIFICATION_D_OFFICIAL_NOTE).toContain('tidak terdapat');
  });

  it('formats PP IPNU Konbes II 2024 Pasal 12 numbers with /7354/ and 2-digit year', () => {
    expect(
      buildOfficialLetterNumber({
        organisasi: 'IPNU',
        isPanitiaMode: false,
        nomorUrut: '048',
        kodeTingkat: 'PC',
        klasifikasi: 'A',
        codeMode: 'UMUM',
        periodisasi: 'XX',
        tanggalPenerbitan: '2026-12-06',
      })
    ).toBe('048/PC/A/XX/7354/XII/26');

    expect(
      buildOfficialLetterNumber({
        organisasi: 'IPNU',
        isPanitiaMode: false,
        nomorUrut: '012',
        kodeTingkat: 'PAC',
        klasifikasi: 'C',
        codeMode: 'UMUM',
        periodisasi: 'XIV',
        tanggalPenerbitan: '2026-08-17',
      })
    ).toBe('012/PAC/C/XIV/7354/VIII/26');

    expect(
      buildOfficialLetterNumber({
        organisasi: 'IPNU',
        isPanitiaMode: true,
        namaAcaraPanitia: 'MAKESTA',
        nomorUrut: '005',
        kodeTingkat: 'PR',
        klasifikasi: 'B',
        codeMode: 'KHUSUS',
        kodeKhusus: 'SK',
        periodisasi: 'XII',
        tanggalPenerbitan: '2026-03-10',
      })
    ).toBe('005/PR/Pan-MAKESTA/SK/XII/7354/III/26');
  });

  it('formats PP IPPNU Konbes 2024 Pasal 19 & 22 numbers with /7455/ and 4-digit year', () => {
    expect(
      buildOfficialLetterNumber({
        organisasi: 'IPPNU',
        isPanitiaMode: false,
        nomorUrut: '005',
        kodeTingkat: 'PP',
        klasifikasi: 'A',
        codeMode: 'KHUSUS',
        kodeKhusus: 'SK',
        periodisasi: 'XVI',
        tanggalPenerbitan: '2020-03-15',
      })
    ).toBe('005/PP/SK/7455/XVI/III/2020');

    expect(
      buildOfficialLetterNumber({
        organisasi: 'IPPNU',
        isPanitiaMode: false,
        nomorUrut: '021',
        kodeTingkat: 'PC',
        klasifikasi: 'C',
        codeMode: 'UMUM',
        periodisasi: 'XIX',
        tanggalPenerbitan: '2026-12-06',
      })
    ).toBe('021/PC/C/7455/XIX/XII/2026');
  });

  it('formats BERSAMA letters for Panitia Bersama, SKB, and Umum Bersama', () => {
    expect(
      buildOfficialLetterNumber({
        organisasi: 'BERSAMA',
        isPanitiaMode: true,
        namaAcaraPanitia: 'MAKESTA RAYA',
        nomorUrut: '007',
        kodeTingkat: 'PAC',
        klasifikasi: 'A',
        codeMode: 'UMUM',
        tanggalPenerbitan: '2026-11-20',
      })
    ).toBe('007/PAC/Pan-MAKESTA-RAYA/IPNU-IPPNU/XI/2026');

    expect(
      buildOfficialLetterNumber({
        organisasi: 'BERSAMA',
        isPanitiaMode: false,
        nomorUrut: '003',
        kodeTingkat: 'PC',
        klasifikasi: 'A',
        codeMode: 'KHUSUS',
        kodeKhusus: 'SK',
        tanggalPenerbitan: '2026-05-01',
      })
    ).toBe('003/PC/SKB/IPNU-IPPNU/V/2026');

    expect(
      buildOfficialLetterNumber({
        organisasi: 'BERSAMA',
        isPanitiaMode: false,
        nomorUrut: '019',
        kodeTingkat: 'PC',
        klasifikasi: 'C',
        codeMode: 'UMUM',
        periodisasi: 'XX',
        tanggalPenerbitan: '2026-12-06',
      })
    ).toBe('019/PC/C/IPNU-IPPNU/XX/7354-7455/XII/2026');
  });

  it('infers special index codes and translates org-specific variants (SI/S.Ins, SKt/S.Ket, SKu/Sk)', () => {
    expect(
      inferSpecialCodeFromTemplate({
        name: 'Surat Keputusan (SK) Pengesahan Kepengurusan',
        type: 'Keputusan',
        category: 'Internal',
        indeks: '01',
        organisasi: 'IPNU',
      })
    ).toEqual({ codeMode: 'KHUSUS', specialCode: 'SK' });

    expect(
      inferSpecialCodeFromTemplate({
        name: 'Permohonan Rekomendasi & Restu Pelantikan (PCNU / MWCNU / PRNU)',
        type: 'Permohonan',
        category: 'NU_Banom',
        indeks: '04',
        organisasi: 'IPNU',
      })
    ).toEqual({ codeMode: 'KHUSUS', specialCode: 'SR' });

    expect(
      inferSpecialCodeFromTemplate({
        name: 'Undangan Koordinasi & Silaturahmi Banom / Lembaga NU',
        type: 'Undangan',
        category: 'NU_Banom',
        indeks: '03',
        organisasi: 'IPNU',
      })
    ).toEqual({ codeMode: 'UMUM', specialCode: 'SK' });

    expect(resolveSpecialCodeForOrg('SI', '05', 'IPPNU')).toBe('S.Ins');
    expect(resolveSpecialCodeForOrg('S.Ket', '07', 'IPNU')).toBe('SKt');
    expect(resolveSpecialCodeForOrg('SKu', '02', 'IPPNU')).toBe('Sk');
  });
});
