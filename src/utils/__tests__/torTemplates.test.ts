import { describe, expect, it } from 'vitest';
import {
  TOR_LIMITS,
  TOR_TEMPLATES,
  computeTorRabTotal,
  createEmptyTor,
  formatTorPlainText,
  hasTorContent,
  sanitizeTorPayload,
} from '../torTemplates';

describe('torTemplates', () => {
  it('provides ready-to-use IPNU/IPPNU TOR presets with rundown and RAB', () => {
    expect(TOR_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const tpl of TOR_TEMPLATES) {
      expect(hasTorContent(tpl.tor)).toBe(true);
      expect(tpl.tor.latar_belakang.trim().length).toBeGreaterThan(20);
      expect(tpl.tor.tujuan.trim().length).toBeGreaterThan(20);
      expect(tpl.tor.susunan_acara.length).toBeGreaterThan(0);
      expect(computeTorRabTotal(tpl.tor)).toBeGreaterThan(0);
    }
  });

  it('detects empty vs filled TOR accurately', () => {
    const empty = createEmptyTor();
    expect(hasTorContent(empty)).toBe(false);
    expect(hasTorContent(null)).toBe(false);
    expect(hasTorContent({ ...empty, tema: '   ' })).toBe(false);
    expect(hasTorContent({ ...empty, tema: 'Pelajar Tangguh' })).toBe(true);
    expect(
      hasTorContent({
        ...empty,
        susunan_acara: [{ waktu: '08.00', agenda: 'Pembukaan' }],
      })
    ).toBe(true);
  });

  it('sanitizes TOR payloads with bounded sizes and omits undefined fields', () => {
    expect(sanitizeTorPayload(createEmptyTor())).toBeUndefined();

    const oversized = {
      latar_belakang: 'A'.repeat(2500),
      tema: '  Tema Singkat  ',
      tujuan: 'B'.repeat(1800),
      sasaran_peserta: 'C'.repeat(500),
      metode_pelaksanaan: '',
      susunan_acara: Array.from({ length: 60 }, (_, idx) => ({
        waktu: `0${idx}:00`,
        agenda: `Sesi ${idx + 1}`,
        pengisi: '',
      })),
      rincian_anggaran: [
        { uraian: 'Konsumsi', volume: '50 pax', nominal: 500000 },
        { uraian: '   ', volume: '', nominal: 0 },
        { uraian: 'ATK', nominal: -100 },
      ],
    };

    const sanitized = sanitizeTorPayload(oversized);
    expect(sanitized).toBeDefined();
    expect(sanitized!.latar_belakang.length).toBe(TOR_LIMITS.latar_belakang);
    expect(sanitized!.tema).toBe('Tema Singkat');
    expect(sanitized!.tujuan.length).toBe(TOR_LIMITS.tujuan);
    expect(sanitized!.sasaran_peserta.length).toBe(TOR_LIMITS.sasaran_peserta);
    expect(sanitized!.susunan_acara.length).toBe(TOR_LIMITS.susunan_max_items);
    expect('metode_pelaksanaan' in sanitized!).toBe(false);
    expect('pengisi' in sanitized!.susunan_acara[0]).toBe(false);
    expect(sanitized!.rincian_anggaran).toEqual([
      { uraian: 'Konsumsi', volume: '50 pax', nominal: 500000 },
      { uraian: 'ATK', nominal: 0 },
    ]);
  });

  it('computes RAB total and formats readable WhatsApp/text summary', () => {
    const template = TOR_TEMPLATES[0];
    const total = computeTorRabTotal(template.tor);
    expect(total).toBe(2900000);

    const summary = formatTorPlainText(
      {
        title: 'MAKESTA Raya Zona 1',
        organizer: 'PC IPNU Kab. Cirebon',
        unitBidang: 'Departemen Kaderisasi',
        tanggalLabel: '12 Juli 2026',
        tempat: 'Gedung PCNU',
      },
      template.tor
    );

    expect(summary).toContain('MAKESTA RAYA ZONA 1');
    expect(summary).toContain('Departemen Kaderisasi');
    expect(summary).toContain('Susunan Acara (Rundown)');
    expect(summary).toContain('Rencana Anggaran Biaya (RAB)');
    expect(summary).toContain('2.900.000');
  });
});
