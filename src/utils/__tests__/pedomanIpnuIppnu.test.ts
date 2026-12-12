import { describe, expect, it } from 'vitest';
import {
  computeDefaultMasaKhidmatPeriod,
  computeDefaultSkEndDate,
  deriveMasaKhidmatFromDates,
  evaluateSkDurationVsPedoman,
  getMasaKhidmatYearsByTingkatan,
  getPedomanBanomProfile,
  resolveEffectiveWorkspaceSkDates,
} from '../pedomanIpnuIppnu';
import { extractSkMetadata } from '../skParser';

describe('pedomanIpnuIppnu (Masa Khidmat & SK Duration Rules)', () => {
  it('enforces official PD/PRT Masa Khidmat years per tingkatan (PK & PAR = 1 tahun; PC, PAC, PR = 2 tahun)', () => {
    expect(getMasaKhidmatYearsByTingkatan('PK')).toBe(1);
    expect(getMasaKhidmatYearsByTingkatan('PAR')).toBe(1);
    expect(getMasaKhidmatYearsByTingkatan('PC')).toBe(2);
    expect(getMasaKhidmatYearsByTingkatan('PAC')).toBe(2);
    expect(getMasaKhidmatYearsByTingkatan('PR')).toBe(2);

    expect(getPedomanBanomProfile('IPNU', 'PK').masaKhidmatYears).toBe(1);
    expect(getPedomanBanomProfile('IPPNU', 'PK').masaKhidmatLabel).toBe('1 Tahun');
    expect(getPedomanBanomProfile('IPNU', 'PAC').masaKhidmatYears).toBe(2);
    expect(getPedomanBanomProfile('IPPNU', 'PAR').masaKhidmatLabel).toBe('1 Tahun');
  });

  it('computes SK end dates calendar-exact for 1-year PK/PAR and 2-year PC/PAC/PR including leap years', () => {
    expect(computeDefaultSkEndDate('2025-11-07', 'PK')).toBe('2026-11-07');
    expect(computeDefaultSkEndDate('2025-11-07', 'PAR')).toBe('2026-11-07');
    expect(computeDefaultSkEndDate('2025-11-07', 'PAC')).toBe('2027-11-07');
    expect(computeDefaultSkEndDate('2025-11-07', 'PC')).toBe('2027-11-07');
    expect(computeDefaultSkEndDate('2025-11-07', 'PR')).toBe('2027-11-07');

    // Leap day safety: Feb 29 2024 + 1 year = Feb 28 2025; + 2 years = Feb 28 2026
    expect(computeDefaultSkEndDate('2024-02-29', 'PK')).toBe('2025-02-28');
    expect(computeDefaultSkEndDate('2024-02-29', 'PAC')).toBe('2026-02-28');
  });

  it('computes Masa Khidmat period labels accurately per tingkatan and date bounds', () => {
    expect(computeDefaultMasaKhidmatPeriod('PK', 2025)).toBe('2025-2026');
    expect(computeDefaultMasaKhidmatPeriod('PAR', 2025)).toBe('2025-2026');
    expect(computeDefaultMasaKhidmatPeriod('PAC', 2025)).toBe('2025-2027');
    expect(computeDefaultMasaKhidmatPeriod('PC', 2025)).toBe('2025-2027');

    expect(deriveMasaKhidmatFromDates('2025-10-01', '2026-10-01', 'PK')).toBe('2025-2026');
    expect(deriveMasaKhidmatFromDates('2025-10-01', undefined, 'PK')).toBe('2025-2026');
    expect(deriveMasaKhidmatFromDates('2025-10-01', undefined, 'PAC')).toBe('2025-2027');
  });

  it('derives 1-year SK end date when parsing single-date or same-week PK SK text vs 2-year for PAC', () => {
    const pkMeta = extractSkMetadata(
      'PIMPINAN KOMISARIAT IPNU MAN 1 CIREBON\nNomor: 05/PC/SK/7354/2025\nDitetapkan tanggal 15 Oktober 2025'
    );
    expect(pkMeta.tingkatan).toBe('PK');
    expect(pkMeta.tgl_mulai_sk).toBe('2025-10-15');
    expect(pkMeta.tgl_berakhir_sk).toBe('2026-10-15');
    expect(pkMeta.hasExplicitEndDate).toBe(false);

    // Conference date + issue date in the same week should still default to statutory 1-year end date
    const pkTwoNearDates = extractSkMetadata(
      'PIMPINAN KOMISARIAT IPNU MAN 1 CIREBON\nRapat Anggota 10 Oktober 2025\nDitetapkan tanggal 15 Oktober 2025'
    );
    expect(pkTwoNearDates.tgl_berakhir_sk).toBe('2026-10-10');
    expect(pkTwoNearDates.hasExplicitEndDate).toBe(false);

    const pacMeta = extractSkMetadata(
      'PIMPINAN ANAK CABANG IPNU KECAMATAN PALIMANAN\nNomor: 12/PC/SK/7354/2025\nDitetapkan tanggal 15 Oktober 2025'
    );
    expect(pacMeta.tingkatan).toBe('PAC');
    expect(pacMeta.tgl_mulai_sk).toBe('2025-10-15');
    expect(pacMeta.tgl_berakhir_sk).toBe('2027-10-15');
  });

  it('flags and normalizes legacy >1-year or Timestamp/Indonesian PK/PAR SK durations to 1 year', () => {
    const pkWithTwoYears = evaluateSkDurationVsPedoman('2024-11-07', '2026-11-07', 'PK');
    expect(pkWithTwoYears.expectedYears).toBe(1);
    expect(pkWithTwoYears.actualMonthsApprox).toBe(24);
    expect(pkWithTwoYears.isMismatch).toBe(true);
    expect(pkWithTwoYears.summaryLabel).toContain('PK (1 Tahun / 12 bulan)');

    const pkWithOneYear = evaluateSkDurationVsPedoman('2025-11-07', '2026-11-07', 'PK');
    expect(pkWithOneYear.expectedYears).toBe(1);
    expect(pkWithOneYear.actualMonthsApprox).toBe(12);
    expect(pkWithOneYear.isMismatch).toBe(false);

    const pacWithTwoYears = evaluateSkDurationVsPedoman('2024-11-07', '2026-11-07', 'PAC');
    expect(pacWithTwoYears.expectedYears).toBe(2);
    expect(pacWithTwoYears.isMismatch).toBe(false);

    const missingEndPk = resolveEffectiveWorkspaceSkDates({
      tglMulaiSk: '17 November 2026',
      tglBerakhirSk: '',
      tingkatan: 'PK',
    });
    expect(missingEndPk.wasCorrectedToPedoman).toBe(true);
    expect(missingEndPk.effectiveEndDate).toBe('2027-11-17');

    const sixteenMonthsPar = resolveEffectiveWorkspaceSkDates({
      tglMulaiSk: '2026-01-10',
      tglBerakhirSk: '2027-05-10',
      tingkatan: 'PAR',
    });
    expect(sixteenMonthsPar.wasCorrectedToPedoman).toBe(true);
    expect(sixteenMonthsPar.effectiveEndDate).toBe('2027-01-10');
  });
});
