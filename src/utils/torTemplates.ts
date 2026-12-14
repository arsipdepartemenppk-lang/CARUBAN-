import type { ActivityTor, TorRabItem, TorRundownItem } from '../types/workspace';

export const TOR_LIMITS = {
  latar_belakang: 2000,
  tema: 240,
  tujuan: 1500,
  sasaran_peserta: 400,
  metode_pelaksanaan: 1000,
  indikator_keberhasilan: 1000,
  panitia_pelaksana: 600,
  susunan_max_items: 50,
  susunan_waktu: 40,
  susunan_agenda: 240,
  susunan_pengisi: 160,
  rab_max_items: 40,
  rab_uraian: 200,
  rab_volume: 80,
} as const;

export interface TorPresetTemplate {
  id: string;
  label: string;
  subtitle: string;
  suggestedTitle: string;
  tor: ActivityTor;
}

export function createEmptyTor(): ActivityTor {
  return {
    latar_belakang: '',
    tema: '',
    tujuan: '',
    sasaran_peserta: '',
    metode_pelaksanaan: '',
    indikator_keberhasilan: '',
    panitia_pelaksana: '',
    susunan_acara: [],
    rincian_anggaran: [],
  };
}

export const TOR_TEMPLATES: TorPresetTemplate[] = [
  {
    id: 'kaderisasi_makesta',
    label: 'Kaderisasi (MAKESTA / Pelatihan)',
    subtitle: 'Pendidikan kader formal & pembaiatan anggota baru',
    suggestedTitle: 'Masa Kesetiaan Anggota (MAKESTA)',
    tor: {
      latar_belakang:
        'Pelajar dan santri membutuhkan wadah kaderisasi formal yang menanamkan nilai Aswaja An-Nahdliyah, wawasan kebangsaan, dan kecakapan berorganisasi secara terstruktur melalui IPNU dan IPPNU.',
      tema: 'Membentuk Pelajar Aswaja yang Berakhlak, Progresif, dan Siap Mengabdi',
      tujuan:
        '1. Memperkenalkan ideologi Aswaja An-Nahdliyah serta jati diri IPNU-IPPNU.\n2. Merekrut dan membaiat kader pelajar baru secara sah.\n3. Membentuk kedisiplinan, kepemimpinan dasar, dan rencana tindak lanjut kader di tingkat ranting maupun komisariat.',
      sasaran_peserta: 'Pelajar SLTP/SLTA, santri pondok pesantren, dan pemuda usia 13–21 tahun (target 50 peserta).',
      metode_pelaksanaan:
        'Ceramah interaktif, diskusi kelompok (FGD), simulasi keorganisasian, pentas seni pelajar, dan prosesi pembaiatan.',
      indikator_keberhasilan:
        'Minimal 85% peserta mengikuti seluruh materi wajib, lolos verifikasi pembaiatan, dan terdata dalam database kader ber-NIA.',
      panitia_pelaksana: 'Panitia Pelaksana (SC & OC) bersama Departemen Kaderisasi serta Instruktur Cabang.',
      susunan_acara: [
        { waktu: '08.00 - 09.00', agenda: 'Registrasi Peserta & Check-in Presensi QR', pengisi: 'Kesekretariatan Panitia' },
        { waktu: '09.00 - 10.30', agenda: 'Pembukaan Resmi & Sambutan-sambutan', pengisi: 'Ketua Pelaksana / Pimpinan' },
        { waktu: '10.30 - 12.00', agenda: 'Materi I: Ke-Aswaja-an & Ke-NU-an', pengisi: 'Narasumber / MWCNU' },
        { waktu: '13.00 - 14.30', agenda: 'Materi II: Ke-IPNU-IPPNU-an & PD/PRT', pengisi: 'Tim Instruktur PC' },
        { waktu: '14.30 - 16.00', agenda: 'Materi III: Kepemimpinan & Manajemen Organisasi', pengisi: 'Tim Instruktur' },
        { waktu: '19.30 - 21.30', agenda: 'FGD, Penyusunan RTL & Evaluasi Pemahaman', pengisi: 'Fasilitator Pendamping' },
        { waktu: '22.00 - 23.30', agenda: 'Muhasabah, Pembaiatan Kader & Penutupan', pengisi: 'Tim Instruktur & Ketua' },
      ],
      rincian_anggaran: [
        { uraian: 'Konsumsi Peserta & Pemateri', volume: '60 paket x 3 kali', nominal: 1800000 },
        { uraian: 'Perlengkapan ATK, Modul & Sertifikat Kader', volume: '50 paket', nominal: 750000 },
        { uraian: 'Dekorasi, Banner & Dokumentasi', volume: '1 paket', nominal: 350000 },
      ],
    },
  },
  {
    id: 'rapat_kerja',
    label: 'Rapat Kerja / Pleno Pengurus',
    subtitle: 'Sinkronisasi program kerja, kalender, & evaluasi bidang',
    suggestedTitle: 'Rapat Kerja & Sinkronisasi Program',
    tor: {
      latar_belakang:
        'Agar seluruh bidang, departemen, dan lembaga berjalan selaras dalam satu masa khidmat, diperlukan forum penyelarasan rencana program kerja, kalender kegiatan, dan proyeksi anggaran.',
      tema: 'Konsolidasi Gerakan & Tata Kelola Program Kerja yang Terukur',
      tujuan:
        '1. Menetapkan prioritas program kerja tiap departemen/lembaga.\n2. Menyepakati linimasa kegiatan dan penanggung jawab tiap program.\n3. Mengidentifikasi kebutuhan administrasi dan estimasi anggaran.',
      sasaran_peserta: 'Pengurus Harian (KSB), Wakil Ketua, Koordinator Departemen, Lembaga, dan DKAC/DKC.',
      metode_pelaksanaan:
        'Pemaparan rancangan tiap bidang, musyawarah komisi, pleno penetapan kalender kerja, dan pencatatan notulensi digital.',
      indikator_keberhasilan:
        'Tersusunnya matriks program kerja seluruh bidang lengkap dengan PIC, target output, dan jadwal pelaksanaan.',
      panitia_pelaksana: 'Pengurus Harian (Ketua, Sekretaris, Bendahara) selaku fasilitator sidang.',
      susunan_acara: [
        { waktu: '19.00 - 19.30', agenda: 'Registrasi & Presensi QR Kehadiran Pengurus', pengisi: 'Sekretaris' },
        { waktu: '19.30 - 19.50', agenda: 'Pembukaan & Pengarahan Umum Ketua', pengisi: 'Ketua Pimpinan' },
        { waktu: '19.50 - 20.50', agenda: 'Pemaparan Rencana Program per Departemen/Lembaga', pengisi: 'Masing-masing Bidang' },
        { waktu: '20.50 - 21.30', agenda: 'Sinkronisasi Jadwal, Anggaran & Keputusan Rapat', pengisi: 'Pimpinan Rapat & Bendahara' },
        { waktu: '21.30 - 22.00', agenda: 'Penetapan Notulensi, Tindak Lanjut & Doa Penutup', pengisi: 'Notulis & Ketua' },
      ],
      rincian_anggaran: [
        { uraian: 'Konsumsi Rapat Pengurus', volume: '30 kotak', nominal: 300000 },
        { uraian: 'Penggandaan Draf Matriks Proker', volume: '1 paket', nominal: 100000 },
      ],
    },
  },
  {
    id: 'seminar_diskusi',
    label: 'Seminar / Diskusi Publik / Pelatihan',
    subtitle: 'Edukasi tematik, literasi digital, atau talkshow pelajar',
    suggestedTitle: 'Seminar Pelajar & Diskusi Publik',
    tor: {
      latar_belakang:
        'Pelajar masa kini menghadapi tantangan literasi digital, penguatan karakter, dan kesiapan karier. Diperlukan forum edukatif yang mempertemukan pelajar dengan narasumber kompeten secara dialogis.',
      tema: 'Pelajar Berdaya di Era Digital: Cerdas Literasi, Tangguh Berorganisasi',
      tujuan:
        '1. Memberikan wawasan praktis sesuai tema kegiatan kepada pelajar.\n2. Memperluas partisipasi pelajar/komisariat dalam ruang diskusi produktif.\n3. Melahirkan tindak lanjut komunitas atau publikasi kader.',
      sasaran_peserta: 'Delegasi PK/PR, pelajar umum, mahasiswa, dan aktivis organisasi kepemudaan (target 100 peserta).',
      metode_pelaksanaan: 'Keynote speech, paparan panel narasumber, tanya jawab interaktif, dan evaluasi pasca-acara.',
      indikator_keberhasilan:
        'Kehadiran minimal 80% dari target peserta serta terselenggaranya dokumentasi dan publikasi resmi lembaga.',
      panitia_pelaksana: 'Departemen/Lembaga Pengampu bersama Tim Media & Publikasi.',
      susunan_acara: [
        { waktu: '08.00 - 08.45', agenda: 'Registrasi Peserta & Presensi QR', pengisi: 'Tim Kesekretariatan' },
        { waktu: '08.45 - 09.15', agenda: 'Pembukaan, Menyanyikan Lagu Kebangsaan & Mars', pengisi: 'MC & Dirigen' },
        { waktu: '09.15 - 10.45', agenda: 'Penyampaian Materi Utama & Diskusi Panel', pengisi: 'Narasumber & Moderator' },
        { waktu: '10.45 - 11.30', agenda: 'Sesi Tanya Jawab & Kesimpulan', pengisi: 'Moderator' },
        { waktu: '11.30 - 12.00', agenda: 'Penyerahan Cinderamata, Foto Bersama & Penutupan', pengisi: 'Panitia' },
      ],
      rincian_anggaran: [
        { uraian: 'Honorarium / Transport Narasumber', volume: '2 orang', nominal: 600000 },
        { uraian: 'Konsumsi Peserta & Tamu', volume: '100 paket', nominal: 1000000 },
        { uraian: 'Spanduk, Sertifikat & Publikasi', volume: '1 paket', nominal: 300000 },
      ],
    },
  },
  {
    id: 'phbi_baksos',
    label: 'PHBI / Harlah / Bakti Sosial',
    subtitle: 'Peringatan hari besar Islam, Harlah, & aksi sosial',
    suggestedTitle: 'Peringatan Hari Besar & Bakti Sosial Pelajar',
    tor: {
      latar_belakang:
        'Momentum hari besar keagamaan dan harlah organisasi menjadi sarana mempererat ukhuwah pelajar sekaligus menghadirkan manfaat nyata bagi masyarakat sekitar melalui kegiatan sosial dan keagamaan.',
      tema: 'Menebar Manfaat, Merawat Tradisi Keagamaan dan Kepedulian Sosial Pelajar',
      tujuan:
        '1. Menghidupkan syiar Islam Ahlussunnah wal Jamaah di kalangan pelajar.\n2. Menumbuhkan kepekaan sosial kader terhadap warga sekitar.\n3. Menguatkan soliditas antar-ranting, komisariat, dan masyarakat.',
      sasaran_peserta: 'Kader IPNU-IPPNU, tokoh masyarakat, banom NU setempat, dan penerima manfaat sosial.',
      metode_pelaksanaan: 'Istighotsah/sholawat bersama, tausiyah singkat, penyaluran santunan/paket sosial, dan ramah tamah.',
      indikator_keberhasilan:
        'Tersalurnya seluruh paket sosial tepat sasaran dan terselenggaranya rangkaian acara dengan tertib.',
      panitia_pelaksana: 'Departemen Dakwah & Pengabdian Masyarakat bersama CBP-KPP sebagai tim pengamanan dan logistik.',
      susunan_acara: [
        { waktu: '15.30 - 16.00', agenda: 'Persiapan Lokasi & Penataan Paket Sosial', pengisi: 'Sie Logistik & CBP-KPP' },
        { waktu: '16.00 - 16.45', agenda: 'Pembukaan, Tahlil / Istighotsah & Pembacaan Sholawat', pengisi: 'Sie Keagamaan' },
        { waktu: '16.45 - 17.30', agenda: 'Penyerahan Santunan / Aksi Sosial secara Simbolis', pengisi: 'Pimpinan & Panitia' },
        { waktu: '17.30 - 18.15', agenda: 'Doa Penutup & Ramah Tamah', pengisi: 'Seluruh Peserta' },
      ],
      rincian_anggaran: [
        { uraian: 'Paket Santunan / Sembako Sosial', volume: '40 paket', nominal: 2000000 },
        { uraian: 'Konsumsi & Air Mineral', volume: '60 paket', nominal: 450000 },
        { uraian: 'Perlengkapan & Spanduk Acara', volume: '1 paket', nominal: 250000 },
      ],
    },
  },
];

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function normalizeRundownItems(raw: unknown): TorRundownItem[] {
  if (!Array.isArray(raw)) return [];
  const items: TorRundownItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const waktu = clampString(item.waktu, TOR_LIMITS.susunan_waktu);
    const agenda = clampString(item.agenda, TOR_LIMITS.susunan_agenda);
    const pengisi = clampString(item.pengisi, TOR_LIMITS.susunan_pengisi);
    if (!waktu && !agenda && !pengisi) continue;
    const normalized: TorRundownItem = {
      waktu: waktu || '-',
      agenda: agenda || '-',
    };
    if (pengisi) normalized.pengisi = pengisi;
    items.push(normalized);
    if (items.length >= TOR_LIMITS.susunan_max_items) break;
  }
  return items;
}

export function normalizeRabItems(raw: unknown): TorRabItem[] {
  if (!Array.isArray(raw)) return [];
  const items: TorRabItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const uraian = clampString(item.uraian, TOR_LIMITS.rab_uraian);
    const volume = clampString(item.volume, TOR_LIMITS.rab_volume);
    const nominalNum = Number(item.nominal);
    const nominal = Number.isFinite(nominalNum) && nominalNum >= 0 ? Math.round(nominalNum) : 0;
    if (!uraian && !volume && nominal === 0) continue;
    const normalized: TorRabItem = {
      uraian: uraian || 'Kebutuhan Kegiatan',
      nominal,
    };
    if (volume) normalized.volume = volume;
    items.push(normalized);
    if (items.length >= TOR_LIMITS.rab_max_items) break;
  }
  return items;
}

export function hasTorContent(tor?: Partial<ActivityTor> | null): boolean {
  if (!tor || typeof tor !== 'object') return false;
  if (clampString(tor.latar_belakang, TOR_LIMITS.latar_belakang)) return true;
  if (clampString(tor.tema, TOR_LIMITS.tema)) return true;
  if (clampString(tor.tujuan, TOR_LIMITS.tujuan)) return true;
  if (clampString(tor.sasaran_peserta, TOR_LIMITS.sasaran_peserta)) return true;
  if (clampString(tor.metode_pelaksanaan, TOR_LIMITS.metode_pelaksanaan)) return true;
  if (clampString(tor.indikator_keberhasilan, TOR_LIMITS.indikator_keberhasilan)) return true;
  if (clampString(tor.panitia_pelaksana, TOR_LIMITS.panitia_pelaksana)) return true;
  if (normalizeRundownItems(tor.susunan_acara).length > 0) return true;
  if (normalizeRabItems(tor.rincian_anggaran).length > 0) return true;
  return false;
}

/**
 * Returns a clean, bounded ActivityTor object with zero undefined values,
 * matching Firestore security rules validation. Returns undefined if empty.
 */
export function sanitizeTorPayload(tor?: Partial<ActivityTor> | null): ActivityTor | undefined {
  if (!hasTorContent(tor)) return undefined;
  const source = tor || {};
  const cleaned: ActivityTor = {
    latar_belakang: clampString(source.latar_belakang, TOR_LIMITS.latar_belakang),
    tujuan: clampString(source.tujuan, TOR_LIMITS.tujuan),
    sasaran_peserta: clampString(source.sasaran_peserta, TOR_LIMITS.sasaran_peserta),
    susunan_acara: normalizeRundownItems(source.susunan_acara),
  };

  const tema = clampString(source.tema, TOR_LIMITS.tema);
  if (tema) cleaned.tema = tema;

  const metode = clampString(source.metode_pelaksanaan, TOR_LIMITS.metode_pelaksanaan);
  if (metode) cleaned.metode_pelaksanaan = metode;

  const indikator = clampString(source.indikator_keberhasilan, TOR_LIMITS.indikator_keberhasilan);
  if (indikator) cleaned.indikator_keberhasilan = indikator;

  const panitia = clampString(source.panitia_pelaksana, TOR_LIMITS.panitia_pelaksana);
  if (panitia) cleaned.panitia_pelaksana = panitia;

  const rab = normalizeRabItems(source.rincian_anggaran);
  if (rab.length > 0) cleaned.rincian_anggaran = rab;

  return cleaned;
}

export function computeTorRabTotal(tor?: Partial<ActivityTor> | null): number {
  if (!tor?.rincian_anggaran?.length) return 0;
  return normalizeRabItems(tor.rincian_anggaran).reduce((sum, item) => sum + item.nominal, 0);
}

export function formatRupiahTor(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);
}

export interface TorSummaryMeta {
  title: string;
  categoryLabel?: string;
  organizer?: string;
  unitBidang?: string;
  tanggalLabel?: string;
  waktuLabel?: string;
  tempat?: string;
  pjName?: string;
  estimasiBiaya?: number;
}

export function formatTorPlainText(meta: TorSummaryMeta, tor: ActivityTor): string {
  const lines: string[] = [
    `*KERANGKA ACUAN KERJA (TOR)*`,
    `*${meta.title.toUpperCase()}*`,
  ];
  if (meta.organizer) lines.push(`Penyelenggara: ${meta.organizer}`);
  if (meta.unitBidang) lines.push(`Bidang/Unit: ${meta.unitBidang}`);
  if (meta.tanggalLabel) lines.push(`Tanggal: ${meta.tanggalLabel}`);
  if (meta.waktuLabel) lines.push(`Waktu: ${meta.waktuLabel}`);
  if (meta.tempat) lines.push(`Tempat: ${meta.tempat}`);
  if (meta.pjName) lines.push(`Penanggung Jawab: ${meta.pjName}`);
  lines.push('');

  if (tor.tema) lines.push(`*Tema:* ${tor.tema}\n`);
  if (tor.latar_belakang) lines.push(`*A. Latar Belakang*\n${tor.latar_belakang}\n`);
  if (tor.tujuan) lines.push(`*B. Tujuan Kegiatan*\n${tor.tujuan}\n`);
  if (tor.sasaran_peserta) lines.push(`*C. Sasaran Peserta*\n${tor.sasaran_peserta}\n`);
  if (tor.metode_pelaksanaan) lines.push(`*D. Metode Pelaksanaan*\n${tor.metode_pelaksanaan}\n`);
  if (tor.indikator_keberhasilan) lines.push(`*E. Indikator Keberhasilan*\n${tor.indikator_keberhasilan}\n`);
  if (tor.panitia_pelaksana) lines.push(`*F. Kepanitiaan / Pelaksana*\n${tor.panitia_pelaksana}\n`);

  const rundown = normalizeRundownItems(tor.susunan_acara);
  if (rundown.length > 0) {
    lines.push(`*G. Susunan Acara (Rundown)*`);
    rundown.forEach((row, idx) => {
      lines.push(`${idx + 1}. [${row.waktu}] ${row.agenda}${row.pengisi ? ` — ${row.pengisi}` : ''}`);
    });
    lines.push('');
  }

  const rab = normalizeRabItems(tor.rincian_anggaran);
  if (rab.length > 0) {
    lines.push(`*H. Rencana Anggaran Biaya (RAB)*`);
    rab.forEach((row, idx) => {
      lines.push(
        `${idx + 1}. ${row.uraian}${row.volume ? ` (${row.volume})` : ''}: ${formatRupiahTor(row.nominal)}`
      );
    });
    lines.push(`*Total RAB:* ${formatRupiahTor(computeTorRabTotal(tor))}`);
  } else if (meta.estimasiBiaya && meta.estimasiBiaya > 0) {
    lines.push(`*Estimasi Anggaran:* ${formatRupiahTor(meta.estimasiBiaya)}`);
  }

  return lines.join('\n').trim();
}
