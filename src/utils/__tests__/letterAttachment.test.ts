import { describe, expect, it } from 'vitest';
import {
  createDefaultAttachmentSheet,
  inferAttachmentPresetForTemplate,
  toRomanNumeral,
} from '../../types/letterAttachment';

describe('letterAttachment multi-page & attachment helpers', () => {
  it('converts numbers to Roman numerals up to 39 cleanly', () => {
    expect(toRomanNumeral(1)).toBe('I');
    expect(toRomanNumeral(2)).toBe('II');
    expect(toRomanNumeral(4)).toBe('IV');
    expect(toRomanNumeral(9)).toBe('IX');
    expect(toRomanNumeral(14)).toBe('XIV');
    expect(toRomanNumeral(0)).toBe('I');
  });

  it('infers tailored attachment preset based on letter category/type', () => {
    expect(
      inferAttachmentPresetForTemplate({
        name: 'Surat Keputusan Pengesahan Pengurus PAC',
        category: 'SK',
        indeks: '01',
      })
    ).toBe('susunan_pengurus');

    expect(
      inferAttachmentPresetForTemplate({
        name: 'Surat Mandat Delegasi Konfercab',
        category: 'Mandat',
        indeks: '02',
      })
    ).toBe('daftar_peserta');

    expect(
      inferAttachmentPresetForTemplate({
        name: 'Permohonan Bantuan Dana Kegiatan',
        category: 'Umum',
      })
    ).toBe('rincian_anggaran');

    expect(
      inferAttachmentPresetForTemplate({
        name: 'Undangan Rapat Kerja & MAKESTA',
        indeks: '03',
      })
    ).toBe('rundown_acara');

    expect(
      inferAttachmentPresetForTemplate({
        name: 'Surat Pengantar Berkas Permohonan SP',
        category: 'Umum',
      })
    ).toBe('daftar_berkas');

    expect(
      inferAttachmentPresetForTemplate({
        name: 'Surat Keterangan Umum',
      })
    ).toBe('dokumen_teks');
  });

  it('creates tailored default attachment sheets with structured columns/rows or long narrative text', () => {
    const skSheet = createDefaultAttachmentSheet('susunan_pengurus', 0, 'PAC Weru');
    expect(skSheet.kind).toBe('susunan_pengurus');
    expect(skSheet.title).toContain('PAC WERU');
    expect(skSheet.columns.length).toBeGreaterThanOrEqual(3);
    expect(skSheet.rows.length).toBeGreaterThanOrEqual(4);
    expect(skSheet.includeSignatory).toBe(true);

    const textSheet = createDefaultAttachmentSheet('dokumen_teks', 1);
    expect(textSheet.kind).toBe('dokumen_teks');
    expect(textSheet.bodyText).toBeTruthy();
    expect(textSheet.columns).toEqual([]);

    const rabSheet = createDefaultAttachmentSheet('rincian_anggaran', 2);
    expect(rabSheet.kind).toBe('rincian_anggaran');
    const labels = rabSheet.rows.map((r) => r[1]);
    expect(labels).toContain('KESEKRETARIATAN');
    expect(labels).toContain('KONSUMSI');
    expect(labels).toContain('YANG LAINNYA');
    expect(labels).toContain('TOTAL ESTIMASI KESELURUHAN');
  });
});
