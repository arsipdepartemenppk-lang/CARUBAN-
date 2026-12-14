import { describe, it, expect, vi, beforeEach } from 'vitest';

const triggerBlobDownloadMock = vi.fn();

vi.mock('../safeDownload', () => ({
  triggerBlobDownload: (...args: unknown[]) => triggerBlobDownloadMock(...args),
}));

import {
  downloadActivityTorPdf,
  downloadNotulensiPdf,
  downloadOfficialLetterPdf,
  downloadSuratSummaryPdf,
  resolveKopContactEntries,
} from '../letterPdfExport';
import { TOR_TEMPLATES } from '../torTemplates';

describe('letterPdfExport', () => {
  beforeEach(() => {
    triggerBlobDownloadMock.mockClear();
  });

  it('generates and downloads official IPNU letter PDF including tables, meta, schedule, and signatures', async () => {
    const filename = await downloadOfficialLetterPdf({
      organisasi: 'IPNU',
      isPanitiaMode: false,
      tingkatPimpinan: 'PIMPINAN CABANG',
      namaWilayah: 'KABUPATEN CIREBON',
      alamatSekretariat: 'Jl. Pengayoman No. 09, Weru Kidul',
      noHpKop: '081234567890',
      kontakWebsite: 'Website: ipnucirebon.or.id | Email: pc@ipnucirebon.or.id',
      letterNumber: '012/PC/A/7354/V/26',
      letterTitle: 'Surat Undangan Rapat',
      bodyText: [
        'Nomor : 012/PC/A/7354/V/26\nLampiran : -\nPerihal : Undangan Rapat Koordinasi',
        'Kepada Yth.\nKetua PAC IPNU Se-Kabupaten Cirebon\ndi Tempat',
        "Assalamu'alaikum Warahmatullahi Wabarakatuh",
        'Sehubungan dengan agenda program kerja cabang, kami mengundang rekan-rekan untuk hadir pada:\nHari/Tanggal : Minggu, 10 Mei 2026\nWaktu : 09.00 WIB - Selesai\nTempat : Aula PCNU Kabupaten Cirebon',
        'No | Nama | Jabatan\n1 | Ahmad | Ketua\n2 | Budi | Sekretaris',
        "Wallahul Muwaffiq Ila Aqwamith Thorieq\nWassalamu'alaikum Warahmatullahi Wabarakatuh",
      ].join('\n\n'),
      isKeputusanTemplate: false,
      isDokumenTemplate: false,
      isMengetahuiMode: false,
      kotaPenerbitan: 'Cirebon',
      tanggalHijriyah: '22 Dzulqadah 1447 H',
      tanggalMasehiLabel: '10 Mei 2026',
      namaKetua: 'Ahmad Fauzi',
      niaKetua: '1234567',
      namaSekretaris: 'Budi Santoso',
      niaSekretaris: '7654321',
    });

    expect(filename).toBe('Surat_Undangan_Rapat_012_PC_A_7354_V_26.pdf');
    expect(triggerBlobDownloadMock).toHaveBeenCalledTimes(1);
    const [blob, downloadedName, mimeType] = triggerBlobDownloadMock.mock.calls[0];
    expect(downloadedName).toBe(filename);
    expect(mimeType).toBe('application/pdf');
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).size).toBeGreaterThan(1000);
  });

  it('generates BERSAMA SK PDF with Panitia mode and two signatory blocks', async () => {
    const filename = await downloadOfficialLetterPdf({
      organisasi: 'BERSAMA',
      isPanitiaMode: true,
      namaAcaraPanitia: 'Konfercab XXII',
      tingkatPimpinan: 'PIMPINAN CABANG',
      namaWilayah: 'KABUPATEN CIREBON',
      alamatSekretariat: 'Jl. R. Dewi Sartika No. 9, Sumber',
      letterNumber: '005/PC/SK/V/26',
      letterTitle: 'SK Panitia',
      bodyText: [
        'SURAT KEPUTUSAN\nNomor : 005/PC/SK/V/26',
        'Tentang :\nPengesahan Panitia Konfercab XXII',
        'MEMUTUSKAN',
        'Menetapkan : Mengangkat panitia pelaksana kegiatan.\nPertama : Melaksanakan tugas dengan penuh tanggung jawab.',
      ].join('\n\n'),
      isKeputusanTemplate: true,
      isDokumenTemplate: false,
      isMengetahuiMode: true,
      kotaPenerbitan: 'Sumber',
      tanggalHijriyah: '22 Dzulqadah 1447 H',
      tanggalMasehiLabel: '10 Mei 2026',
      namaKetua: 'Ketua IPNU',
      namaKetuaIppnu: 'Ketua IPPNU',
      namaKetuaPanitia: 'Ketua Panitia',
      namaSekretarisPanitia: 'Sekretaris Panitia',
    });

    expect(filename).toBe('SK_Panitia_005_PC_SK_V_26.pdf');
    expect(triggerBlobDownloadMock).toHaveBeenCalledTimes(1);
    const [blob] = triggerBlobDownloadMock.mock.calls[0];
    expect((blob as Blob).size).toBeGreaterThan(1000);
  });

  it('generates official archive summary PDF for Surat Masuk / Surat Keluar', () => {
    const filename = downloadSuratSummaryPdf({
      jenis: 'Surat Masuk',
      nomorSurat: '045/PAC/A/7354/V/26',
      tanggalUtamaLabel: 'Tanggal Terima',
      tanggalUtamaValue: '2026-05-10',
      tanggalSekunderLabel: 'Tanggal Surat',
      tanggalSekunderValue: '2026-05-08',
      pihakLabel: 'Asal Surat / Pengirim',
      pihakValue: 'PAC IPNU Weru',
      perihal: 'Permohonan Rekomendasi Pengesahan',
      status: 'Disetujui',
      keteranganLabel: 'Disposisi',
      keteranganValue: 'Diteruskan ke Departemen Organisasi',
      catatan: 'Segera ditindaklanjuti.',
    });

    expect(filename).toBe('Surat_Masuk_045_PAC_A_7354_V_26.pdf');
    expect(triggerBlobDownloadMock).toHaveBeenCalledTimes(1);
    const [blob, downloadedName, mimeType] = triggerBlobDownloadMock.mock.calls[0];
    expect(downloadedName).toBe(filename);
    expect(mimeType).toBe('application/pdf');
    expect((blob as Blob).size).toBeGreaterThan(1000);
  });

  it('splits address, email, website, and phone into strictly vertical stacked Kop entries', () => {
    const entries = resolveKopContactEntries({
      alamatSekretariat: 'Jl. R. Dewi Sartika No. 09 Sumber | Email: pcipnu@cirebon.or.id',
      noHpKop: '0812-3456-7890',
      kontakWebsite: 'Website: ipnucirebon.or.id Email: arsip@ipnucirebon.or.id',
    });

    expect(entries).toEqual([
      { kind: 'address', text: 'Jl. R. Dewi Sartika No. 09 Sumber' },
      { kind: 'email', text: 'Email: pcipnu@cirebon.or.id' },
      { kind: 'email', text: 'Email: arsip@ipnucirebon.or.id' },
      { kind: 'website', text: 'Website: ipnucirebon.or.id' },
      { kind: 'phone', text: 'No. HP: 0812-3456-7890' },
    ]);
  });

  it('generates notulensi PDF with structured attendance table and RTL', () => {
    const filename = downloadNotulensiPdf({
      workspace: {
        id: 'ws1',
        banom: 'IPNU',
        tingkatan: 'PC',
        nama_lembaga: 'Kabupaten Cirebon',
        zona_koorzon: 'Cabang',
        nomor_sk: '001/PC/SK/2024',
        tgl_mulai_sk: '2024-01-01',
        tgl_berakhir_sk: '2026-01-01',
        koordinat_gps: { lat: -6.7, lng: 108.5 },
        status_sk: 'active',
      },
      notulensi: {
        id: 'not1',
        workspace_id: 'ws1',
        judul_rapat: 'Rapat BPH Evaluasi Program',
        jenis_rapat: 'Rapat BPH',
        tanggal: '2026-05-12',
        waktu_mulai: '13:00',
        waktu_selesai: '15:00',
        tempat: 'Sekretariat PC',
        pimpinan_rapat: 'Ahmad Fauzi',
        notulis_nama: 'Budi Santoso',
        peserta_hadir: [
          'Ahmad Fauzi (Ketua)',
          'Budi Santoso (Sekretaris)',
          'H. Ridwan (Pembina)',
        ],
        pembahasan: 'Evaluasi capaian kaderisasi semester 1.',
        keputusan_rapat: ['Menjadwalkan Makesta Raya bulan depan.'],
        tindak_lanjut: [
          {
            tugas: 'Menyiapkan surat undangan PAC',
            penanggung_jawab: 'Budi Santoso',
            tenggat: '2026-05-20',
            status: 'Proses',
          },
        ],
        status: 'Final',
        created_by: 'u1',
        created_by_name: 'Budi Santoso',
        created_at: '2026-05-12T08:00:00.000Z',
      },
    });

    expect(filename).toContain('Notulensi_');
    expect(filename).toMatch(/\.pdf$/);
    expect(triggerBlobDownloadMock).toHaveBeenCalledTimes(1);
    const [blob, , mimeType] = triggerBlobDownloadMock.mock.calls[0];
    expect(mimeType).toBe('application/pdf');
    expect((blob as Blob).size).toBeGreaterThan(1000);
  });

  it('generates and downloads Activity TOR PDF with rundown and RAB tables', async () => {
    const filename = await downloadActivityTorPdf({
      title: 'MAKESTA Raya Zona 1',
      categoryLabel: 'Kaderisasi',
      organizer: 'PC IPNU Kabupaten Cirebon',
      unitBidang: 'Departemen Kaderisasi',
      tanggalLabel: '12 Juli 2026',
      waktuLabel: '08:00 - 23:30 WIB',
      tempat: 'Gedung PCNU',
      pjName: 'Ahmad Fauzi',
      tor: TOR_TEMPLATES[0].tor,
    });

    expect(filename).toContain('TOR_MAKESTA_Raya_Zona_1');
    expect(filename).toMatch(/\.pdf$/);
    expect(triggerBlobDownloadMock).toHaveBeenCalledTimes(1);
    const [blob, , mimeType] = triggerBlobDownloadMock.mock.calls[0];
    expect(mimeType).toBe('application/pdf');
    expect((blob as Blob).size).toBeGreaterThan(1000);
  });
});
