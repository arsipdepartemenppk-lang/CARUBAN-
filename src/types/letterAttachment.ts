export type AttachmentLayoutKind =
  | 'susunan_pengurus'
  | 'rundown_acara'
  | 'daftar_peserta'
  | 'rincian_anggaran'
  | 'daftar_berkas'
  | 'dokumen_teks';

export interface LetterAttachmentSheet {
  id: string;
  title: string;
  subtitle?: string;
  kind: AttachmentLayoutKind;
  introText?: string;
  columns: string[];
  rows: string[][];
  bodyText?: string;
  includeSignatory?: boolean;
}

export const ATTACHMENT_KIND_OPTIONS: Array<{
  kind: AttachmentLayoutKind;
  label: string;
  shortDesc: string;
}> = [
  {
    kind: 'susunan_pengurus',
    label: 'Susunan Pengurus / Kepanitiaan',
    shortDesc: 'Cocok untuk SP Pengesahan, SRP, atau SP Panitia',
  },
  {
    kind: 'rundown_acara',
    label: 'Susunan / Rundown Acara',
    shortDesc: 'Cocok untuk Undangan Kegiatan, MAKESTA, LAKMUD, Konbes/Rapat',
  },
  {
    kind: 'daftar_peserta',
    label: 'Daftar Peserta / Delegasi',
    shortDesc: 'Cocok untuk Surat Mandat, Surat Tugas, atau Dispensasi',
  },
  {
    kind: 'rincian_anggaran',
    label: 'Rincian Anggaran Biaya (RAB)',
    shortDesc: 'Cocok untuk Permohonan Bantuan Dana atau Proposal',
  },
  {
    kind: 'daftar_berkas',
    label: 'Daftar Berkas / Dokumen Terlampir',
    shortDesc: 'Cocok untuk Surat Pengantar, SPt, atau Laporan',
  },
  {
    kind: 'dokumen_teks',
    label: 'Lembar Lanjutan Naskah Surat',
    shortDesc: 'Halaman tambahan narasi panjang untuk surat lebih dari 1 lembar',
  },
];

export function toRomanNumeral(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return 'I';
  const pairs: Array<[number, string]> = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let n = Math.min(39, Math.floor(num));
  let out = '';
  for (const [val, sym] of pairs) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out || 'I';
}

export function inferAttachmentPresetForTemplate(
  tpl?: {
    name?: string;
    type?: string;
    category?: string;
    indeks?: string;
    kodeIndeksKhusus?: string;
  } | null
): AttachmentLayoutKind {
  if (!tpl) return 'dokumen_teks';
  const haystack = `${tpl.name || ''} ${tpl.type || ''} ${tpl.category || ''} ${tpl.indeks || ''} ${tpl.kodeIndeksKhusus || ''}`.toLowerCase();

  if (
    tpl.category === 'SK' ||
    tpl.indeks === '01' ||
    /\b(surat keputusan|surat pengesahan|pengesahan|reshuffle|rekomendasi pengesahan|panitia|kepengurusan|srp)\b/i.test(haystack)
  ) {
    return 'susunan_pengurus';
  }

  if (
    tpl.category === 'Mandat' ||
    tpl.indeks === '02' ||
    /\b(mandat|tugas|dispensasi|utusan|delegasi|peserta)\b/i.test(haystack)
  ) {
    return 'daftar_peserta';
  }

  if (
    /\b(dana|bantuan|anggaran|proposal|rab|sponsorship|sponsor)\b/i.test(haystack)
  ) {
    return 'rincian_anggaran';
  }

  if (
    tpl.indeks === '03' ||
    /\b(undangan|rapat|konfer|makesta|lakmud|lakut|pelantikan|raker|seminar|diskusi|harlah|kegiatan)\b/i.test(haystack)
  ) {
    return 'rundown_acara';
  }

  if (
    /\b(pengantar|spt|laporan|berkas|spj|pertanggungjawaban)\b/i.test(haystack)
  ) {
    return 'daftar_berkas';
  }

  return 'dokumen_teks';
}

export function createDefaultAttachmentSheet(
  kind: AttachmentLayoutKind,
  existingCount = 0,
  contextTitle?: string
): LetterAttachmentSheet {
  const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const roman = toRomanNumeral(existingCount + 1);

  switch (kind) {
    case 'susunan_pengurus':
      return {
        id,
        kind,
        title: contextTitle
          ? `SUSUNAN PENGURUS — ${contextTitle.toUpperCase()}`
          : `SUSUNAN PENGURUS / KEPANITIAAN (LAMPIRAN ${roman})`,
        subtitle: 'Susunan Lengkap Personalia Pengurus',
        introText: 'Berikut susunan personalia pengurus lengkap yang disahkan dalam ketetapan ini:',
        columns: ['No', 'Jabatan / Unsur', 'Nama Lengkap', 'Keterangan / NIA'],
        rows: [
          ['1', 'Pelindung', 'Majelis Pembina / Kepala Sekolah', 'Non-NIA'],
          ['2', 'Ketua', 'Nama Ketua Terpilih', 'NIA. -'],
          ['3', 'Wakil Ketua', 'Nama Wakil Ketua', 'NIA. -'],
          ['4', 'Sekretaris', 'Nama Sekretaris', 'NIA. -'],
          ['5', 'Bendahara', 'Nama Bendahara', 'NIA. -'],
        ],
        includeSignatory: true,
      };

    case 'rundown_acara':
      return {
        id,
        kind,
        title: `SUSUNAN ACARA / RUNDOWN KEGIATAN`,
        subtitle: 'Jadwal Pelaksanaan Kegiatan',
        introText: 'Berikut rincian susunan acara dan jadwal pelaksanaan kegiatan:',
        columns: ['No', 'Waktu (WIB)', 'Agenda / Sesi Kegiatan', 'Pengisi / Penanggung Jawab'],
        rows: [
          ['1', '08.00 - 08.30', 'Registrasi Peserta', 'Panitia Kesekretariatan'],
          ['2', '08.30 - 09.30', 'Pembukaan & Menyanyikan Mars IPNU-IPPNU', 'MC & Protokoler'],
          ['3', '09.30 - 11.30', 'Acara Inti / Penyampaian Materi', 'Narasumber / Pimpinan'],
          ['4', '11.30 - 12.00', 'Doa Penutup & Ramah Tamah', 'Panitia'],
        ],
        includeSignatory: false,
      };

    case 'daftar_peserta':
      return {
        id,
        kind,
        title: `DAFTAR NAMA UTUSAN / PESERTA`,
        subtitle: 'Data Kader yang Ditugaskan / Didelegasikan',
        introText: 'Berikut daftar nama kader yang diberikan mandat / tugas / dispensasi:',
        columns: ['No', 'Nama Lengkap', 'NIA', 'Jabatan / Asal Pimpinan'],
        rows: [
          ['1', 'Nama Kader 1', '10.20.xx.xxxxx', 'Ketua / PAC ...'],
          ['2', 'Nama Kader 2', '10.20.xx.xxxxx', 'Sekretaris / PAC ...'],
        ],
        includeSignatory: true,
      };

    case 'rincian_anggaran':
      return {
        id,
        kind,
        title: `RENCANA ANGGARAN BIAYA (RAB)`,
        subtitle: 'Rincian Kebutuhan Dana Kegiatan',
        introText: 'Berikut rekapitulasi rencana anggaran biaya yang dikelompokkan dalam 3 bagian:',
        columns: ['No', 'Uraian Kebutuhan', 'Volume / Satuan', 'Estimasi Biaya (Rp)'],
        rows: [
          ['1', 'KESEKRETARIATAN', '', ''],
          ['1.1', 'Penggandaan Proposal, Surat & Cetak Sertifikat', '1 Paket', 'Rp 250.000'],
          ['1.2', 'ATK, Kertas & Perlengkapan Administrasi', '1 Paket', 'Rp 150.000'],
          ['', 'Subtotal Kesekretariatan', '', 'Rp 400.000'],
          ['2', 'KONSUMSI', '', ''],
          ['2.1', 'Konsumsi Peserta & Panitia', '50 Box', 'Rp 750.000'],
          ['2.2', 'Snack & Jamuan Narasumber / Tamu', '15 Box', 'Rp 225.000'],
          ['', 'Subtotal Konsumsi', '', 'Rp 975.000'],
          ['3', 'YANG LAINNYA', '', ''],
          ['3.1', 'Perlengkapan, Spanduk & Dokumentasi', '1 Paket', 'Rp 300.000'],
          ['3.2', 'Transportasi & Cadangan Tak Terduga', '1 Paket', 'Rp 200.000'],
          ['', 'Subtotal Yang Lainnya', '', 'Rp 500.000'],
          ['', 'TOTAL ESTIMASI KESELURUHAN', '', 'Rp 1.875.000'],
        ],
        includeSignatory: true,
      };

    case 'daftar_berkas':
      return {
        id,
        kind,
        title: `DAFTAR BERKAS TERLAMPIR`,
        subtitle: 'Kelengkapan Berkas Administrasi',
        introText: 'Adapun daftar berkas administrasi yang dilampirkan bersama surat ini adalah sebagai berikut:',
        columns: ['No', 'Nama Dokumen / Berkas', 'Jumlah', 'Keterangan'],
        rows: [
          ['1', 'Berita Acara Hasil Permusyawaratan', '1 Berkas', 'Asli'],
          ['2', 'Susunan Pengurus Hasil Formatur', '1 Berkas', 'Asli'],
          ['3', 'Surat Rekomendasi PAC / Pembina', '1 Lembar', 'Terlampir'],
        ],
        includeSignatory: false,
      };

    case 'dokumen_teks':
    default:
      return {
        id,
        kind: 'dokumen_teks',
        title: `LEMBAR LANJUTAN NASKAH SURAT`,
        subtitle: 'Lanjutan Uraian / Ketentuan Tambahan',
        introText: '',
        columns: [],
        rows: [],
        bodyText:
          'Tuliskan lanjutan isi surat, uraian teknis, tata tertib, atau ketentuan tambahan pada halaman ini apabila naskah utama melebihi satu lembar kertas.',
        includeSignatory: false,
      };
  }
}
