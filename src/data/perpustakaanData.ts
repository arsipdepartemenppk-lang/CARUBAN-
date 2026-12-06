import { EXTERNAL_BOOKS_META } from './externalBooksManifest';

export type BookCategory =
  | 'Pedoman IPNU'
  | 'Pedoman IPPNU'
  | 'Khazanah Aswaja'
  | 'Sejarah & Tokoh NU'
  | 'Fikih, Akhlak & Pendidikan'
  | 'Sejarah Nasional & Nusantara'
  | 'Sejarah Islam & Peradaban'
  | 'Sejarah Dunia & Peradaban'
  | 'Kitab Pesantren'
  | 'Perbandingan Madzhab'
  | "Sejarah Kenabian & Isra'iliyyat"
  | 'Pemikiran Filsuf Islam'
  | 'Sains, Sastra & Literasi Umum'
  | 'Koleksi Google Drive';

export interface DigitalBook {
  id: string;
  title: string;
  subtitle?: string;
  category: BookCategory;
  shelf: string;
  coverImage: string;
  author: string;
  publisher: string;
  sourceUrl: string;
  pdfUrl: string;
  coverGradient: string;
  badgeColor: string;
  description: string;
  chapters: { title: string; subtitle?: string; pageNumber: number; content: string }[];
  samplePrompt: string;
  sourceType?: 'local' | 'gdrive';
  driveFileId?: string;
  driveFileName?: string;
  driveMimeType?: string;
  driveFileSize?: string;
  driveModifiedTime?: string;
  driveWebViewLink?: string;
  archiveId?: string;
  remotePdfUrl?: string;
}

const CORE_DIGITAL_BOOKS: DigitalBook[] = [
  {
    id: 'buku-pedoman-ipnu-pusat',
    title: 'Hasil Kongres XX IPNU (PD/PRT & Program Kerja)',
    subtitle: 'Keputusan Resmi Kongres XX Ikatan Pelajar Nahdlatul Ulama Jakarta 2022 (112 Hal.)',
    category: 'Pedoman IPNU',
    shelf: 'Rak Pedoman Organisasi',
    coverImage: '/books/covers/buku-pedoman-ipnu-pusat.png',
    author: 'Pimpinan Pusat IPNU',
    publisher: 'PP IPNU Jakarta (Januari 2023)',
    sourceUrl: 'https://pelajarnukaranganyar.or.id/hukum-ipnu',
    pdfUrl: '/books/buku-pedoman-ipnu-pusat.pdf',
    coverGradient: 'from-emerald-900 via-emerald-950 to-zinc-950 border-emerald-500/40',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Naskah lengkap hasil-hasil Kongres XX IPNU di Asrama Haji Pondok Gede Jakarta Timur (12–15 Agustus 2022), memuat Mars IPNU, Tata Tertib, Peraturan Dasar (PD), Peraturan Rumah Tangga (PRT), Prinsip Perjuangan, GBPP, Rekomendasi, hingga Penetapan Ketua Umum PP IPNU.',
    samplePrompt:
      'Jelaskan pokok isi Peraturan Dasar, Peraturan Rumah Tangga, dan Prinsip Perjuangan IPNU hasil Kongres XX tahun 2022.',
    chapters: [
      {
        title: 'Kata Pengantar & Daftar Isi',
        subtitle: 'Pengantar Editor & Susunan Naskah Resmi Kongres XX',
        pageNumber: 6,
        content: `Hasil-Hasil Kongres XX Ikatan Pelajar Nahdlatul Ulama (IPNU) Asrama Haji Pondok Gede Jakarta Timur pada tanggal 12–15 Agustus 2022. Diterbitkan Januari 2023 oleh Pimpinan Pusat IPNU.`,
      },
      {
        title: 'Tata Tertib Kongres XX IPNU',
        subtitle: 'Bab I–VI Penyelenggaraan Permusyawaratan Tertinggi',
        pageNumber: 11,
        content: `Naskah Tata Tertib Kongres XX IPNU Asrama Haji Pondok Gede Jakarta Timur 12–15 Agustus 2022, mengatur ketentuan umum, kuorum, acara persidangan pleno dan komisi, serta hak dan kewajiban peserta.`,
      },
      {
        title: 'Peraturan Dasar (PD) IPNU',
        subtitle: 'Mukaddimah, Nama, Asas, Akidah, Tujuan, Tri Panji & Kepengurusan',
        pageNumber: 20,
        content: `Peraturan Dasar Ikatan Pelajar Nahdlatul Ulama memuat Mukaddimah, nama dan kedudukan organisasi, hari lahir 20 Jumadil Akhir 1373 H / 24 Februari 1954 M, asas Pancasila, akidah Islam Ahlussunnah wal Jama'ah An-Nahdliyah, sifat keterpelajaran-kekaderan-kemasyarakatan-kebangsaan-keagamaan, serta Tri Panji Belajar, Berjuang, Bertaqwa.`,
      },
      {
        title: 'Peraturan Rumah Tangga (PRT) IPNU',
        subtitle: 'Keanggotaan, Kader, Hak-Kewajiban, Struktur & Permusyawaratan',
        pageNumber: 29,
        content: `Peraturan Rumah Tangga Kongres XX IPNU mengatur kategori keanggotaan (Anggota, Kader, Anggota Kehormatan), jenjang kepengurusan PP, PW, PC, PCI, PAC, PR, PK, dan PKPT, permusyawaratan, departemen, lembaga, serta ketentuan atribut resmi IPNU.`,
      },
      {
        title: 'Prinsip Perjuangan IPNU',
        subtitle: 'Mukadimah & Wawasan Keislaman-Kebangsaan Pelajar NU',
        pageNumber: 49,
        content: `Prinsip Perjuangan IPNU merumuskan kedudukan manusia sebagai hamba Allah (abdullah, QS. 51:56) sekaligus khalifatullah fil ardh (QS. 2:31), nilai dasar kader IPNU dalam berilmu, beramal, dan mengawal transformasi pelajar Indonesia.`,
      },
      {
        title: 'Garis-Garis Besar Program Perjuangan (GBPP)',
        subtitle: 'Analisis Strategis & Arah Pengembangan Periode 2022–2025',
        pageNumber: 67,
        content: `Garis-Garis Besar Program Perjuangan dan Pengembangan (GBPP) IPNU sebagai landasan berpikir, bertindak, berperilaku, dan merencanakan program kerja di seluruh tingkatan pimpinan.`,
      },
      {
        title: 'Rekomendasi & Penetapan Ketua Umum PP IPNU',
        subtitle: 'Surat Keputusan Kongres XX No. 05–08/Kongres XX/IPNU/VIII/2022',
        pageNumber: 86,
        content: `Rekomendasi Kongres XX IPNU bidang pendidikan, keagamaan, kebangsaan, digitalisasi, serta Surat Keputusan Pengesahan Ketua Umum dan Formatur PP IPNU Masa Khidmat 2022–2025.`,
      },
    ],
  },
  {
    id: 'buku-pedoman-ippnu-pusat',
    title: 'Hasil Kongres XIX IPPNU (PD/PRT & GBPPP)',
    subtitle: 'Keputusan Resmi Kongres XIX Ikatan Pelajar Putri NU (115 Hal.)',
    category: 'Pedoman IPPNU',
    shelf: 'Rak Pedoman Organisasi',
    coverImage: '/books/covers/buku-pedoman-ippnu-pusat.png',
    author: 'Pimpinan Pusat IPPNU',
    publisher: 'PP IPPNU Jakarta (2023)',
    sourceUrl: 'https://pelajarnukaranganyar.or.id/hukum-ippnu',
    pdfUrl: '/books/buku-pedoman-ippnu-pusat.pdf',
    coverGradient: 'from-teal-900 via-emerald-950 to-amber-950 border-amber-500/40',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    description:
      'Naskah utuh Hasil Kongres XIX Ikatan Pelajar Putri Nahdlatul Ulama (Jakarta, 12–15 Agustus 2022), diterbitkan PP IPPNU tahun 2023, berisi Keputusan Tata Tertib, PD/PRT IPPNU, GBPPP 2022–2025, Rekomendasi, dan Penetapan Ketua Umum.',
    samplePrompt:
      'Jelaskan isi PD/PRT IPPNU, makna lambang segitiga sama sisi, serta GBPPP dan rekomendasi hasil Kongres XIX IPPNU.',
    chapters: [
      {
        title: 'Kata Pengantar & Daftar Isi',
        subtitle: 'Pengantar Pimpinan Pusat IPPNU & Indeks Dokumen Kongres XIX',
        pageNumber: 4,
        content: `Kata Pengantar PP IPPNU Gedung PBNU Lt. 6 Jakarta Pusat. Kongres XIX IPPNU Tahun 2022 di Asrama Haji Pondok Gede menetapkan ketentuan pokok PD/PRT dan arah perjuangan IPPNU tiga tahun ke depan.`,
      },
      {
        title: 'Tata Tertib Kongres XIX IPPNU',
        subtitle: 'Keputusan No. 01/IPPNU/KONGRES XIX/VIII/2022',
        pageNumber: 9,
        content: `Tata Tertib Kongres XIX IPPNU Tahun 2022 sebagai forum permusyawaratan tertinggi Ikatan Pelajar Putri Nahdlatul Ulama tanggal 12–15 Agustus 2022.`,
      },
      {
        title: 'Peraturan Dasar (PD) IPPNU',
        subtitle: 'Mukaddimah & Konstitusi Pokok Pelajar Putri NU',
        pageNumber: 22,
        content: `Peraturan Dasar Ikatan Pelajar Putri Nahdlatul Ulama (PD IPPNU), meliputi Mukaddimah, nama organisasi, hari lahir 8 Rajab 1374 H / 2 Maret 1955 M, asas Pancasila, akidah Aswaja, tujuan, dan kedaulatan anggota.`,
      },
      {
        title: 'Peraturan Rumah Tangga (PRT) IPPNU',
        subtitle: 'Atribut Lambang, Keanggotaan Putri, Kepengurusan & KPP',
        pageNumber: 31,
        content: `Peraturan Rumah Tangga IPPNU mencakup ketentuan lambang segitiga sama sisi berbingkai kuning-putih dengan sembilan bintang, dua helai bulu bersilang di atas kitab putih, dan dua bunga melati; serta syarat keanggotaan pelajar putri dan struktur kepemimpinan.`,
      },
      {
        title: 'Garis Besar Program Perjuangan & Pengembangan (GBPPP)',
        subtitle: 'Arah Kebijakan Nasional PP IPPNU Periode 2022–2025',
        pageNumber: 70,
        content: `Garis Besar Program Perjuangan dan Pengembangan IPPNU Periode 2022–2025 tentang penguatan pelajar putri di bidang pendidikan, kepemimpinan perempuan muda, literasi, serta kemandirian kader.`,
      },
      {
        title: 'Rekomendasi & Penetapan Ketua Umum Kongres XIX',
        subtitle: 'Pernyataan Sikap & Mandataris Kongres XIX IPPNU',
        pageNumber: 86,
        content: `Rekomendasi Kongres XIX IPPNU Tahun 2022 serta Keputusan Penetapan Ketua Umum dan Tim Formatur PP IPPNU masa khidmat 2022–2025.`,
      },
    ],
  },
  {
    id: 'pedoman-administrasi-ipnu',
    title: 'Keputusan Konbes II & Rapimnas IPNU (PO, PA & Kaderisasi)',
    subtitle: 'Peraturan Organisasi, Peraturan Administrasi, & Sistem Kaderisasi PP IPNU (229 Hal.)',
    category: 'Pedoman IPNU',
    shelf: 'Rak Pedoman Organisasi',
    coverImage: '/books/covers/pedoman-administrasi-ipnu.png',
    author: 'Pimpinan Pusat IPNU (Muh Agil Nuruzzaman dkk.)',
    publisher: 'Sekretariat PP IPNU Jakarta (Nov 2024)',
    sourceUrl: 'https://pelajarnukaranganyar.or.id/hukum-ipnu',
    pdfUrl: '/books/pedoman-administrasi-ipnu.pdf',
    coverGradient: 'from-zinc-800 via-zinc-900 to-zinc-950 border-zinc-700',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Buku lengkap hasil Konferensi Besar II & Rapimnas PP IPNU di Makassar (12–14 November 2024), mencakup 10 Peraturan Organisasi (termasuk Akreditasi, Klasterisasi, Digitalisasi, KTA), Peraturan Administrasi (PA), Mekanisme Pengesahan Kepengurusan (SP), serta Sistem Kaderisasi IPNU.',
    samplePrompt:
      'Jelaskan Peraturan Administrasi Umum IPNU, mekanisme pengajuan Surat Pengesahan (SP), akreditasi, serta sistem digitalisasi dalam Keputusan Konbes II IPNU.',
    chapters: [
      {
        title: 'Daftar Isi & Kata Pengantar PP IPNU',
        subtitle: 'Pengesahan Konbes II & Rapimnas Makassar 12–14 November 2024',
        pageNumber: 5,
        content: `Diterbitkan oleh Sekretariat Pimpinan Pusat IPNU Gedung PBNU Lt. 5 Jakarta Pusat. Memuat himpunan lengkap PO Tentang Syarat Menjadi Pengurus, Wewenang & Tusi, Mekanisme Organisasi, Persidangan & Rapat, Tata Aturan, Identitas, Akreditasi, Klasterisasi, Digitalisasi, KTA, Peraturan Administrasi, Mekanisme Pengesahan, serta Sistem Kaderisasi.`,
      },
      {
        title: 'PO Syarat Pengurus & Tusi Pengurus',
        subtitle: 'SK No. 01–02/Konbes/IPNU/XI/2024 (Hal. 5–26)',
        pageNumber: 7,
        content: `Peraturan Organisasi tentang Syarat Menjadi Pengurus serta Wewenang, Tugas Pokok, dan Fungsi Pengurus IPNU mulai dari Pimpinan Pusat hingga Ranting dan Komisariat.`,
      },
      {
        title: 'PO Mekanisme Organisasi, Persidangan & Identitas',
        subtitle: 'SK No. 03–06/Konbes/IPNU/XI/2024 (Hal. 27–80)',
        pageNumber: 28,
        content: `Ketentuan mekanisme permusyawaratan, tata persidangan & rapat, tata urutan peraturan organisasi, serta aturan identitas resmi (logo, bendera, jas, PSH, dan atribut IPNU).`,
      },
      {
        title: 'PO Akreditasi, Klasterisasi, Digitalisasi & KTA',
        subtitle: 'SK No. 07–10/Konbes/IPNU/XI/2024 (Hal. 81–147)',
        pageNumber: 83,
        content: `Pengaturan akreditasi dan klasterisasi organisasi PW/PC/PAC, transformasi tata kelola digitalisasi organisasi, serta standar pengadaan Kartu Tanda Anggota (KTA) IPNU.`,
      },
      {
        title: 'Peraturan Administrasi (PA) IPNU',
        subtitle: 'SK No. 11/Konbes/IPNU/XI/2024: Tata Persuratan, Penomoran & Laporan',
        pageNumber: 149,
        content: `Peraturan Administrasi Umum IPNU memuat ketentuan jenis surat, komponen peraturan, instruksi, siaran, penomoran indeks surat resmi, kop surat, stempel, laporan pertanggungjawaban, dan laporan perjalanan.`,
      },
      {
        title: 'Mekanisme Pengesahan Kepengurusan (SP) & Sistem Kaderisasi',
        subtitle: 'SK No. 12–13/Konbes/IPNU/XI/2024 & Hasil Rapimnas',
        pageNumber: 184,
        content: `Mengatur syarat dan alur pengajuan Surat Pengesahan (SP) kepengurusan PW, PC, PAC, PR, PK, serta SK No. 13/Konbes/IPNU/XI/2024 tentang Sistem Kaderisasi IPNU (Makesta, Lakmud, Lakut, Latin) dan Hasil-Hasil Rapimnas 2024.`,
      },
    ],
  },
  {
    id: 'pedoman-administrasi-ippnu',
    title: 'Hasil Konbes IPPNU 2024 (Citra Diri, PO, PA & PK)',
    subtitle: 'Himpunan Lengkap Citra Diri, Peraturan Organisasi, Administrasi & Kaderisasi PP IPPNU (395 Hal.)',
    category: 'Pedoman IPPNU',
    shelf: 'Rak Pedoman Organisasi',
    coverImage: '/books/covers/pedoman-administrasi-ippnu.png',
    author: 'Pimpinan Pusat IPPNU',
    publisher: 'PP IPPNU Jakarta (Oktober 2024)',
    sourceUrl: 'https://pelajarnukaranganyar.or.id/hukum-ippnu',
    pdfUrl: '/books/pedoman-administrasi-ippnu.pdf',
    coverGradient: 'from-zinc-800 via-teal-950 to-zinc-950 border-zinc-700',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    description:
      'Kitab pedoman induk terbaru Pimpinan Pusat IPPNU hasil Konferensi Besar 2024 (395 halaman utuh), mencakup Tata Tertib Konbes, 9 Citra Diri Kader IPPNU, Peraturan Organisasi (PO), Peraturan Administrasi (PA) persuratan 7455 & kearsipan, serta Peraturan Kaderisasi (PK).',
    samplePrompt:
      'Jelaskan 9 Citra Diri Kader IPPNU serta ketentuan jenis surat, kode 7455, dan sistem kaderisasi dalam Hasil Konbes IPPNU 2024.',
    chapters: [
      {
        title: 'Kata Pengantar & Tata Tertib Konbes IPPNU 2024',
        subtitle: 'SK No. 01/IPPNU/KONBES/X/2024 Jakarta',
        pageNumber: 3,
        content: `Kata Pengantar PP IPPNU (Gedung PBNU Lantai 6) dan Keputusan Tata Tertib Konferensi Besar IPPNU Tahun 2024 di Jakarta pada tanggal 25 Oktober 2024.`,
      },
      {
        title: 'Citra Diri Kader IPPNU',
        subtitle: 'SK No. 02/KONBES/IPPNU/X/2024: Landasan Filosofis & 9 Citra Diri',
        pageNumber: 18,
        content: `Rumusan Citra Diri Ikatan Pelajar Putri Nahdlatul Ulama: landasan filosofis Abdullah & Khalifatullah, reorientasi visi kepelajaran Konperensi Panca Daerah Solo 1955, serta 9 Citra Diri Kader IPPNU.`,
      },
      {
        title: 'Peraturan Organisasi (PO) IPPNU',
        subtitle: 'SK No. 03/KONBES/IPPNU/X/2024: Struktur, Tusi & Tata Kerja Pimpinan',
        pageNumber: 42,
        content: `Peraturan Organisasi IPPNU yang mengatur tata kerja PP hingga PR/PK, daerah teritorial, domisili pengurus harian, departemen-departemen (Organisasi, Kaderisasi, Dakwah, Seni Budaya & Olahraga), dan hubungan antarlembaga.`,
      },
      {
        title: 'Peraturan Administrasi (PA) IPPNU',
        subtitle: 'SK No. 04/KONBES/IPPNU/X/2024: Tata Surat 7455, Kearsipan & SP',
        pageNumber: 216,
        content: `Peraturan Administrasi Ikatan Pelajar Putri Nahdlatul Ulama mencakup 16 macam jenis surat (Surat Keputusan, Surat Pengesahan, Surat Tugas, Surat Rekomendasi, Surat Instruksi, dll.), penomoran kode indeks 7455, tata kop & stempel, serta aturan surat bersama.`,
      },
      {
        title: 'Peraturan Kaderisasi (PK) IPPNU',
        subtitle: 'SK No. 05/KONBES/IPPNU/X/2024: Kurikulum & Standar Pelatihan Putri',
        pageNumber: 276,
        content: `Peraturan Kaderisasi Ikatan Pelajar Putri Nahdlatul Ulama tentang sistem kaderisasi formal (Makesta, Lakmud, Lakut), kaderisasi fungsional (Latpel), Korps Pelajar Putri (KPP), serta evaluasi RTL kader.`,
      },
    ],
  },
  {
    id: 'modul-kaderisasi-pelajar-nu',
    title: 'Buku Panduan Kaderisasi IPNU–IPPNU (MAKESTA & LAKMUD)',
    subtitle: 'SOP Penyelenggaraan, Silabus Lengkap, Screening & Instrumen Penilaian (98 Hal.)',
    category: 'Pedoman IPNU',
    shelf: 'Rak Pedoman Organisasi',
    coverImage: '/books/covers/modul-kaderisasi-pelajar-nu.png',
    author: 'Departemen Kaderisasi PC IPNU–IPPNU Bojonegoro',
    publisher: 'Arsip Pustaka Pelajar NU (2020)',
    sourceUrl: 'https://archive.org/details/ipnu-ippnu-pc-bojonegoro-panduan-kaderisasi-ipnu-ippnu-cabang-bojonegoro-2020',
    pdfUrl: '/books/modul-kaderisasi-pelajar-nu.pdf',
    coverGradient: 'from-emerald-900 via-zinc-900 to-zinc-950 border-emerald-700',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Buku panduan teknis kaderisasi pelajar Nahdlatul Ulama lengkap (98 halaman), mencakup Kata Pengantar PW IPNU Jawa Timur, Pendahuluan, SOP persiapan-pelaksanaan-follow up MAKESTA dan LAKMUD, silabus terperinci setiap materi, jadwal kegiatan, instrumen pretest/posttest, SOP pengajuan sertifikat, serta format lembar penilaian.',
    samplePrompt:
      'Uraikan SOP penyelenggaraan, daftar materi silabus wajib, teknis screening, dan lembar penilaian pada pelaksanaan MAKESTA dan LAKMUD di buku panduan kaderisasi ini.',
    chapters: [
      {
        title: 'Kata Pengantar, Daftar Isi & Pendahuluan',
        subtitle: 'Sambutan PW IPNU Jawa Timur & Landasan Ideologis Kaderisasi',
        pageNumber: 2,
        content: `Kata Pengantar M. Fakhrul Irfan Syah (Ketua PW IPNU Jawa Timur), Daftar Isi (hlm. ix–x), dan Pendahuluan tujuan kaderisasi pelajar IPNU-IPPNU dalam aspek Iman, Islam, dan Ihsan.`,
      },
      {
        title: 'A. Panduan Pelaksanaan MAKESTA (Masa Kesetiaan Anggota)',
        subtitle: 'Pengertian, Tujuan, SOP Panitia, Persiapan & Kultur NU',
        pageNumber: 13,
        content: `Panduan lengkap MAKESTA meliputi SOP penyelenggara, SOP materi dan pemateri, kelengkapan persiapan forum, teknis registrasi, pembukaan, review materi oleh instruktur, kultur sholat berjamaah-tahlil-yasin-istighotsah, hingga rencana tindak lanjut (follow up).`,
      },
      {
        title: 'Silabus Materi & Jadwal Kegiatan MAKESTA',
        subtitle: 'Ke-Aswaja-an I, Ke-NU-an I, Ke-IPNU-IPPNU-an I, Keindonesiaan, Organisasi & Kepemimpinan',
        pageNumber: 25,
        content: `Rincian silabus resmi MAKESTA lengkap dengan pokok bahasan, metode pembelajaran (ceramah, diskusi kelompok, resitasi), media pelatihan, durasi menit per sesi, dan contoh matriks jadwal kegiatan.`,
      },
      {
        title: 'B. Panduan Pelaksanaan LAKMUD (Latihan Kader Muda)',
        subtitle: 'Persyaratan Peserta, SOP Tim Instruktur & Follow Up Lanjutan',
        pageNumber: 35,
        content: `Panduan Pelaksanaan Latihan Kader Muda (LAKMUD) untuk membekali kader lanjutan di PAC/PC tentang analisis sosial, manajemen konflik, scientific problem solving (SPS), dan kepemimpinan strategis.`,
      },
      {
        title: 'Silabus & Jadwal Materi Inti LAKMUD',
        subtitle: 'Ke-Aswaja-an II, Ke-IPNU-IPPNU-an II, SPS, Studi Problematika Pendidikan & Jadwal',
        pageNumber: 47,
        content: `Silabus resmi 15 materi LAKMUD mencakup peta pemikiran Islam kontemporer, sejarah kongres ke kongres, Scientific Problem Solving (SPS), studi problematika pendidikan di Indonesia, serta jadwal lengkap forum 3 hari.`,
      },
      {
        title: 'C. SOP Sertifikat, Bank Soal Pretest/Posttest & Format Penilaian',
        subtitle: 'Acuan Pertanyaan Screening, Penilaian Peserta, Pemateri & Instruktur',
        pageNumber: 64,
        content: `SOP pengajuan sertifikat kaderisasi, bank soal acuan pretest & posttest MAKESTA/LAKMUD, lembar observasi proses peserta, penilaian hafalan Mars IPNU-IPPNU, serta format penilaian pemateri dan instruktur.`,
      },
    ],
  },
  {
    id: 'risalah-aswaja-annahdliyah',
    title: 'Terjemah Risalah Ahlussunnah wal Jama’ah KH. Hasyim Asy’ari',
    subtitle: 'Edisi Lengkap LTMNU PBNU: Sunnah-Bid’ah, Madzhab, Qanun Asasi, Khittah & Amaliah NU (221 Hal.)',
    category: 'Khazanah Aswaja',
    shelf: 'Rak Khazanah Aswaja',
    coverImage: '/books/covers/risalah-aswaja-annahdliyah.png',
    author: 'Hadratussyaikh KH. Muhammad Hasyim Asy’ari',
    publisher: 'LTM-PBNU Jakarta (Terjemah Resmi)',
    sourceUrl: 'https://archive.org/details/TerjemahRisalahAhlussunnahWalJamaahKH.HasyimAsyariVersiLTMNUPusat_201604',
    pdfUrl: '/books/risalah-aswaja-annahdliyah.pdf',
    coverGradient: 'from-zinc-900 via-neutral-950 to-black border-amber-500/20',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Terjemah lengkap kitab monumental Risalah Ahl al-Sunah wa al-Jamaah karya Hadratussyaikh KH. Hasyim Asy’ari versi resmi Lembaga Ta’mir Masjid PBNU (221 halaman), mencakup 10 Pasal tentang Sunnah & Bid’ah, Madzhab Empat, 73 Golongan, Tanda Kiamat, Kondisi Ruh, serta lampiran Mukadimah Qanun Asasi, Khittah NU, dan Dalil Amaliah Warga NU.',
    samplePrompt:
      'Jelaskan penjelasan KH. Hasyim Asy’ari tentang Sunnah dan Bid’ah, konsep Sawadul A’dzam, serta lampiran Khittah NU dan dalil tahlil dalam kitab Risalah Ahlussunnah wal Jama’ah ini.',
    chapters: [
      {
        title: 'Daftar Isi & Mukadimah Hadratussyaikh KH. Hasyim Asy’ari',
        subtitle: 'Pengantar Kitab Risalah Ahl al-Sunah wa al-Jamaah',
        pageNumber: 4,
        content: `Terjemah Resmi LTM-PBNU (Penerjemah: Ngabdurrohman al-Jawi, Tashih: KH. Abdul Manan). Memuat Daftar Isi lengkap Pasal I–X serta lampiran amaliah Nahdliyah.`,
      },
      {
        title: 'Pasal I–II: Pengertian Sunnah & Bid’ah serta Madzhab Nusantara',
        subtitle: 'Pembagian Sunnah-Bid’ah & Tradisi Keislaman Ulama Nusantara',
        pageNumber: 9,
        content: `Penjelasan mendalam makna Sunnah secara bahasa dan syara', hukum mengada-adakan bid'ah, serta uraian sejarah masyarakat Muslim Nusantara yang berpegang pada Madzhab Syafi'i dalam fikih dan Imam Abu Hasan al-Asy'ari dalam akidah.`,
      },
      {
        title: 'Pasal III–IV: Khithah Salaf Shalih, Sawadul A’dzam & Kewajiban Bermadzhab',
        subtitle: 'Hujjah Mengikuti Empat Madzhab & Hukum Taqlid bagi Non-Mujtahid',
        pageNumber: 29,
        content: `Penjelasan tentang Sawadul A'dzam (mayoritas ulama salaf dan umat Islam sedunia), pentingnya menganut salah satu dari Empat Madzhab yang muktabar, dan kewajiban taqlid bagi yang belum mencapai derajat mujtahid.`,
      },
      {
        title: 'Pasal V–VII: Kehati-hatian Mengambil Ilmu Agama & Sanad Keilmuan',
        subtitle: 'Menjaga Kemurnian Agama di Tengah Fitnah Ahli Bid’ah',
        pageNumber: 37,
        content: `Pasal V–VII menguraikan pesan Nabi agar berhati-hati memilih guru agama, hadits tentang dicabutnya ilmu dan mewabahnya kebodohan di akhir zaman, serta peringatan tegas terhadap kesesatan.`,
      },
      {
        title: 'Pasal VIII–X: 73 Golongan, Tanda Kiamat & Keadaan Ruh Setelah Wafat',
        subtitle: 'Firqah Najiyah Ahlussunnah wal Jama’ah & Dalil Mendengarnya Ahli Kubur',
        pageNumber: 54,
        content: `Pembahasan hadits terpecahnya umat Islam menjadi 73 golongan, ciri golongan yang selamat (Ahlussunnah wal Jama'ah), tanda-tanda hari kiamat, serta dalil-dalil bahwa ruh mayit dapat mendengar dan mengetahui ziarah orang hidup.`,
      },
      {
        title: 'Mukadimah Qanun Asasi NU, Khittah NU & Pedoman Berpolitik',
        subtitle: 'Naskah Terjemah Qanun Asasi & Khittah Muktamar Situbondo',
        pageNumber: 90,
        content: `Lampiran resmi Mukadimah Qanun Asasi Rais Akbar Jam'iyyah Nahdlatul Ulama KH. M. Hasyim Asy'ari (hlm. 84) dilanjutkan dengan naskah lengkap Khitthah Nahdlatul Ulama (hlm. 112) dan Pedoman Berpolitik Warga NU (hlm. 125).`,
      },
      {
        title: 'Dalil Tahlilan, Maulid, Istighotsah, Ratib al-Hadad & Wirid Amaliah NU',
        subtitle: 'Panduan Lengkap Amaliah Ibadah Warga Nahdlatul Ulama',
        pageNumber: 134,
        content: `Menghimpun Dalil-Dalil Tahlilan (hlm. 128), Susunan Acara Lailatul Ijtima' (hlm. 134), Shalawat Badar, Maulid Diba'i dan Barzanji, Wirid & Doa Setelah Sholat Fardhu, Talqin Mayit, Istighotsah, Ratib al-Hadad, Surah Yasin, al-Waqiah, al-Mulk, dan Tahlil Lengkap.`,
      },
    ],
  },
  {
    id: 'khazanah-amaliah-nahdliyah',
    title: 'Aswaja An-Nahdliyah: Tipologi & Amaliyah Ahlussunnah wal Jama’ah',
    subtitle: 'Kajian Akademik Firqah Islam, Bermadzhab, Wasathiyah & Praktik Amaliah Aswaja (184 Hal.)',
    category: 'Khazanah Aswaja',
    shelf: 'Rak Khazanah Aswaja',
    coverImage: '/books/covers/khazanah-amaliah-nahdliyah.png',
    author: 'Denden Somantri, Aden Yibni Fahrizal, Abdul Azis Hakim, dkk.',
    publisher: 'Penerbit Litruss & Universitas Islam Depok (2024)',
    sourceUrl: 'https://archive.org/details/chairul-lutfi-dkk.-2024-aswaja-an-nahdliyah-tipologi-amaliyah-ahlus-sunnah-wal-jamaah-an-nahdliyah',
    pdfUrl: '/books/khazanah-amaliah-nahdliyah.pdf',
    coverGradient: 'from-stone-900 via-slate-900 to-zinc-950 border-stone-500/30',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    description:
      'Buku terbitan resmi tahun 2024 setebal 184 halaman (dilengkapi 68 bookmark navigasi bab & sub-bab), mengulas tuntas Aswaja dan Firqah-Firqah Islam, urgensi bermadzhab dalam fikih, konsep Islam Wasathiyah (Tawasuth, Tawazun, I’tidal, Tasamuh, Musawah), hujjah dan praktik amaliah Aswaja An-Nahdliyah, serta sejarah kelahiran tokoh pendiri NU.',
    samplePrompt:
      'Jelaskan urgensi bermadzhab dalam Islam, konsep Wasathiyah Aswaja An-Nahdliyah, serta hujjah dan praktik tradisi amaliah Aswaja menurut buku terbitan 2024 ini.',
    chapters: [
      {
        title: 'Kata Pengantar, Pengantar Editor & Daftar Isi',
        subtitle: 'Pengantar Akademik Mata Kuliah Keaswajaan (2024)',
        pageNumber: 5,
        content: `Kata Pengantar dan Pengantar Editor mengenai kompilasi kajian Aswaja An-Nahdliyah tentang toleransi, harmoni sosial, serta dalil-dalil tradisi keagamaan Ahlussunnah wal Jama'ah.`,
      },
      {
        title: 'Aswaja dan Firqah-Firqah dalam Islam',
        subtitle: 'Pengertian Firqah, Peta Golongan Teologi & Keunggulan Manhaj Aswaja',
        pageNumber: 15,
        content: `Menguraikan pengertian firqah, sejarah kemunculan firqah-firqah teologi Islam pasca-sahabat, serta perbandingan langsung akidah Asy'ariyah-Maturidiyah dengan golongan lainnya.`,
      },
      {
        title: 'Pentingnya & Urgensi Bermadzhab dalam Agama Islam',
        subtitle: 'Metodologi Fikih Madzhab Empat & Jawaban atas Isu Anti-Madzhab',
        pageNumber: 49,
        content: `Analisis mendalam tentang makna bermadzhab, kewajiban menjaga otoritas sanad keilmuan dalam menafsirkan Al-Qur'an dan As-Sunnah, serta studi kasus kebutuhan bermadzhab dalam ibadah sehari-hari.`,
      },
      {
        title: 'Tipologi Aswaja An-Nahdliyah & Islam Wasathiyah',
        subtitle: 'Tawasuth, Tawazun, I’tidal, Tasamuh, Musawah, Syura & Budaya Nusantara',
        pageNumber: 77,
        content: `Pembahasan prinsip moderasi Islam (Wasathiyah) dan tipologi sikap kemasyarakatan warga Nahdliyin mencakup keadilan, kesetaraan, musyawarah, serta dialog tradisi budaya.`,
      },
      {
        title: 'Konsep Tradisi Amaliah Aswaja An-Nahdliyah',
        subtitle: 'Hujjah Dalil & Praktik Amaliah Tahlil, Maulid, Ziarah, & Qunut (Hlm. 111)',
        pageNumber: 125,
        content: `Mengupas dasar hujjah syar'i (Al-Qur'an, Hadits, dan pandangan ulama empat madzhab) serta praktik nyata tradisi amaliah warga NU di Indonesia.`,
      },
      {
        title: 'Sejarah Kelahiran & Tokoh Pendiri Nahdlatul Ulama',
        subtitle: 'KH. Hasyim Asy’ari, KH. Wahab Chasbullah & Kiprah Pesantren',
        pageNumber: 133,
        content: `Uraian sejarah kelahiran Nahdlatul Ulama tahun 1926, peran para ulama pendiri, dan kesinambungan dakwah moderat hingga generasi pelajar masa kini.`,
      },
    ],
  },
  {
    id: 'qanun-asasi-khittah-nu',
    title: 'Muqoddimah Qonun Asasi NU (Edisi 3 Bahasa PBNU)',
    subtitle: 'Naskah Arab Asli Hadratussyaikh KH. Hasyim Asy’ari, Terjemah Indonesia & Inggris (44 Hal.)',
    category: 'Khazanah Aswaja',
    shelf: 'Rak Khazanah Aswaja',
    coverImage: '/books/covers/qanun-asasi-khittah-nu.png',
    author: 'Hadratussyaikh KH. Muhammad Hasyim Asy’ari',
    publisher: 'Pengurus Besar Nahdlatul Ulama (PBNU)',
    sourceUrl: 'https://archive.org/details/hsmha-muqoddimah-qonun-asasi-nu-3-bahasa-a-5',
    pdfUrl: '/books/qanun-asasi-khittah-nu.pdf',
    coverGradient: 'from-zinc-900 via-zinc-950 to-black border-zinc-700',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Naskah klasik edisi 3 bahasa (Arab gundul/berharakat asli karya Hadratussyaikh KH. M. Hasyim Asy’ari 1926, Terjemahan Bahasa Indonesia oleh KH. A. Mustofa Bisri menjelang Muktamar NU ke-27, dan English Translation) terbitan resmi Pengurus Besar Nahdlatul Ulama (44 halaman penuh).',
    samplePrompt:
      'Terangkan pesan pokok ayat Al-Qur’an dan hadits persatuan yang dikutip Hadratussyaikh KH. Hasyim Asy’ari dalam Muqaddimah Qanun Asasi NU.',
    chapters: [
      {
        title: 'Naskah Arab Asli: Muqaddimah al-Qanun al-Asasi',
        subtitle: 'Teks Asli Hadratussyaikh KH. M. Hasyim Asy’ari (Hal. 1–12 Arab)',
        pageNumber: 3,
        content: `Naskah berbahasa Arab asli Muqaddimah al-Qoonun al-Asaasii li Jam'iyyah Nahdlotil 'Ulama karya Hadratussyaikh KH. Muhammad Hasyim Asy'ari Tebuireng Jombang (Rais Akbar NU 1926–1947).`,
      },
      {
        title: 'Terjemah Bahasa Indonesia (KH. A. Mustofa Bisri)',
        subtitle: 'Pembukaan, Ayat Al-Qur’an & Hadits Landasan Persatuan (Hal. 15–31)',
        pageNumber: 15,
        content: `Terjemahan Bahasa Indonesia oleh KH. A. Mustofa Bisri (Rembang) menjelang Muktamar NU ke-27: seruan dakwah bil hikmah (QS. 16:125), taat Allah dan Rasul serta kembali pada rujukan ketika berselisih (QS. 4:59), perintah tolong-menolong dalam kebaikan dan takwa (QS. 5:2), serta hadits persaudaraan muslim.`,
      },
      {
        title: 'Pesan Ulama Ahlussunnah & Kewajiban Menjaga Sanad Keilmuan',
        subtitle: 'Seruan Penutup kepada Ulama Madzhab Empat (Hal. 25–31)',
        pageNumber: 25,
        content: `Seruan Hadratussyaikh agar para ulama dan pemimpin Ahlussunnah wal Jama'ah pengikut empat madzhab bersatu menjaga ajaran salaf shalih, meneliti sanad ilmu ("Fandzuruu 'amman ta'khudzuuna diinakum"), serta menghindari perpecahan umat.`,
      },
      {
        title: 'English Translation: Fundamental Principles of NU',
        subtitle: 'Introduction to the Fundamental Principles (1926) (Hal. 32–44)',
        pageNumber: 32,
        content: `English translation of Mukaddimah Qanun Asasi (1926) by Kyai Haji Hasyim Asy'ari, complete with Qur'anic verses, Sahih Muslim narration on brotherhood, and the closing call to the scholars and leaders of Ahlussunnah wal Jama'ah.`,
      },
    ],
  },
  {
    id: 'biografi-tokoh-ippnu',
    title: 'Idealisme Sang Kiai-Intelektual: Biografi KH. Moh. Tolchah Mansoer',
    subtitle: 'Biografi Gerakan & Pemikiran Pendiri IPNU Prof. Dr. KH. Moh. Tolchah Mansoer, S.H. (304 Hal.)',
    category: 'Sejarah & Tokoh NU',
    shelf: 'Rak Khazanah Aswaja',
    coverImage: '/books/covers/biografi-tokoh-ippnu.png',
    author: 'Caswiyono Rusydie Cakrawangsa dkk.',
    publisher: 'PC IPNU Kab. Batang & Nusahada Press (Des 2022)',
    sourceUrl: 'https://archive.org/details/caswiyono-rusydie-cakrawangsa-dkk.-idealisme-sang-kiai-intelektual-biografi-gera',
    pdfUrl: '/books/biografi-tokoh-ippnu.pdf',
    coverGradient: 'from-emerald-950 via-stone-900 to-zinc-950 border-zinc-700',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    description:
      'Buku biografi historis setebal 304 halaman tentang Prof. Dr. KH. Mohammad Tolchah Mansoer, S.H. (Pendiri dan Ketua Umum pertama PP IPNU, sekaligus suami Nyai Hj. Umroh Machfudzoh pendiri PP IPPNU), lengkap dengan pengantar Prof. Dr. KH. Moh. Tholhah Hasan, kisah kelahiran IPNU 1954 & PMII 1960, serta peran kunci pemulihan Khittah NU 1926.',
    samplePrompt:
      'Ceritakan perjuangan Prof. Dr. KH. Moh. Tolchah Mansoer merintis berdirinya IPNU tahun 1954, keterkaitannya dengan IPPNU & PMII, serta pemikirannya tentang Khittah NU dan Hukum Tata Negara.',
    chapters: [
      {
        title: 'Pengantar Penulis, Menyelami Sang Intelektual Kiai & Daftar Isi',
        subtitle: 'Pengantar Prof. Dr. KH. Moh. Tholhah Hasan & Metodologi Riset',
        pageNumber: 5,
        content: `Pengantar Penerbit, Pengantar Penulis tentang wawancara saksi sejarah penggerak IPNU awal, serta tulisan Prof. Dr. KH. Moh. Tholhah Hasan mengenai sosok Tolchah Mansoer sebagai prototipe kiai-intelektual Nahdliyin.`,
      },
      {
        title: 'Bab I: Pendahuluan',
        subtitle: 'Landasan Pemikiran, Memahami Sang Tokoh & Sistematika Penulisan',
        pageNumber: 29,
        content: `Mengulas kontribusi kunci KH. Moh. Tolchah Mansoer dari masa remaja pelajar hingga perdebatan mendalam dalam Munas Alim Ulama 1983 dan Muktamar Situbondo ke-27 mengenai pemulihan Khittah NU 1926 serta penerimaan asas Pancasila.`,
      },
      {
        title: 'Bab II: Jalan Panjang yang Terukur',
        subtitle: 'Kelahiran di Malang, Jagalan, Yogyakarta & Dedikasi Keluarga Pendidik',
        pageNumber: 47,
        content: `Perjalanan masa kecil Tolchah Mansoer bersama kedua orang tua, pendidikan dasar-pesantren, pernikahan dengan Nyai Hj. Umroh Machfudzoh (Ketua Umum pertama PP IPPNU), ritme belajar disiplin, hingga rintisan Pondok Pesantren As-Sunny Darussalam Yogyakarta.`,
      },
      {
        title: 'Bab III: Menapaki Dunia Gerakan Sosial-Politik (IPNU, IPPNU & PMII)',
        subtitle: 'Merintis Organisasi Pelajar NU 1954, Fenomena Colombo 21 & Khittah Situbondo',
        pageNumber: 77,
        content: `Catatan rinci pendirian Ikatan Moerid Nahdlatoel Oelama (1945), Konperensi Semarang 24 Februari 1954 yang melahirkan IPNU dengan Tolchah Mansoer sebagai Ketua Umum pertama, kelahiran PMII 1960, hingga rumah bersejarah Kompleks Colombo 21 Yogyakarta.`,
      },
      {
        title: 'Bab IV: Intelektual Sejuta Khasanah',
        subtitle: 'Hukum Tata Negara, Demokrasi, Konstitusi, Pancasila, HAM & Pesantren',
        pageNumber: 164,
        content: `Pemikiran Prof. Dr. KH. Moh. Tolchah Mansoer sebagai pakar Hukum Tata Negara Indonesia generasi kedua tentang negara hukum, pembagian kekuasaan eksekutif-legislatif-yudikatif, hubungan Islam dan Pancasila, HAM, serta pendidikan pesantren.`,
      },
      {
        title: 'Bab V & Penutup: Potret Ideal Generasi Bangsa',
        subtitle: 'Kiai Nan Cendekia, Pencinta Burdah & Daftar Sumber (Hlm. 209–272)',
        pageNumber: 237,
        content: `Refleksi keteladanan Moh. Tolchah Mansoer sebagai santri, akademisi UGM/IAIN Sunan Kalijaga, politisi bersih, pencinta Qasidah Burdah, dan pelopor gerakan pelajar NU Indonesia.`,
      },
    ],
  },
];

const normalizeBookStyle = (cls: string): string =>
  cls
    .replace(/indigo-950/g, 'stone-900')
    .replace(/indigo-600/g, 'teal-600')
    .replace(/indigo-500/g, 'teal-500')
    .replace(/indigo-300/g, 'teal-300')
    .replace(/purple-950/g, 'amber-950')
    .replace(/purple-600/g, 'amber-600')
    .replace(/purple-500/g, 'amber-500')
    .replace(/purple-300/g, 'amber-300');

const LOCAL_EXTERNAL_COVER_IDS = new Set([
  'konbes-rakernas-ipnu-2023',
  'pedoman-kaderisasi-ippnu',
  'modul-lakmud-ipnu-ippnu-sleman',
  'panduan-administrasi-pac-ipnu-ippnu',
  'pd-prt-po-gp-ansor-nu',
  'modul-lkd-fatayat-nu',
  'juklak-kaderisasi-ippnu-jatim',
  'pedoman-mop-ipnu-ippnu-jatim',
  'modul-makesta-ipnu-ippnu-2022',
  'hasil-kongres-ippnu-17',
  'modul-diklat-persidangan-ipnu-ippnu',
  'pengabdian-kiai-hasyim-asyari',
  'biografi-ulama-pendiri-nu',
  'ensiklopedia-ulama-pesantren-nusantara',
  'moderasi-islam-ala-gus-mus',
  'islam-wasathiyah-ulama-nusantara',
  'buku-pintar-aswaja',
  'terjemah-bidayatul-hidayah',
  'fiqih-praktis-puasa-buya-yahya',
  'seri-tafsir-tematik-kemenag',
  'ulumul-quran-naqiyah',
  'ulumul-hadis-marhumah',
  'muqaddimah-ibnu-khaldun',
  'perlawanan-kolonial-jawa-barat',
  'sejarah-hukum-islam-nusantara',
  'sejarah-kebudayaan-islam-bakri',
  'sejarah-turki-utsmani-palestina',
  'sejarah-palestina-4000-tahun',
  'daulah-bani-umayyah-syria',
  'sains-perpustakaan-peradaban-islam',
  'sejarah-pemikiran-ekonomi-islam',
  'terjemah-nashaihul-ibad',
  'terjemah-sullamut-taufiq',
  'fikih-haji-umrah-empat-mazhab',
  'wawasan-mazhab-syafiiy',
  'fikih-sholat-lintas-mazhab',
  'menggagas-fiqh-ikhtilaf-cirebon',
  'pidana-peradilan-perbandingan-madzhab',
  'sejarah-kenabian-tafsir-nuzuli',
  'sirah-nabawiyah-ibnu-hisyam',
  'kisah-nabi-pra-ibrahim',
  'al-kindi-filsafat-pertama',
  'epistemologi-al-farabi-khudori',
]);

function resolveExternalCoverImage(item: {
  id: string;
  coverImage?: string;
  sourceUrl: string;
}): string {
  if (item.coverImage) return item.coverImage;
  if (LOCAL_EXTERNAL_COVER_IDS.has(item.id)) {
    return `/books/covers/${item.id}.png`;
  }
  const archiveMatch = item.sourceUrl.match(/archive\.org\/details\/([^/?#]+)/i);
  if (archiveMatch?.[1]) {
    return `https://archive.org/services/img/${encodeURIComponent(decodeURIComponent(archiveMatch[1]))}`;
  }
  return '';
}

function extractArchiveIdFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const m = url.match(/archive\.org\/(?:details|download|embed)\/([^/?#]+)/i);
  if (!m?.[1]) return undefined;
  try {
    return decodeURIComponent(m[1]).trim() || undefined;
  } catch {
    return m[1].trim() || undefined;
  }
}

const EXTRA_CATALOG_BOOKS: DigitalBook[] = EXTERNAL_BOOKS_META.map((item) => ({
  id: item.id,
  title: item.title,
  subtitle: item.subtitle,
  category: item.category,
  shelf: item.shelf,
  coverImage: resolveExternalCoverImage(item),
  author: item.author,
  publisher: item.publisher,
  sourceUrl: item.sourceUrl,
  pdfUrl: `/api/external-books/pdf/${item.id}`,
  archiveId: extractArchiveIdFromUrl(item.sourceUrl) || extractArchiveIdFromUrl(item.remotePdfUrl),
  remotePdfUrl: item.remotePdfUrl,
  coverGradient: normalizeBookStyle(item.coverGradient),
  badgeColor: normalizeBookStyle(item.badgeColor),
  description: item.description,
  chapters: [],
  samplePrompt: item.samplePrompt,
  sourceType: 'local',
}));

export const DIGITAL_BOOKS: DigitalBook[] = [...CORE_DIGITAL_BOOKS, ...EXTRA_CATALOG_BOOKS];

const STYLE_BY_CATEGORY: Record<string, { coverGradient: string; badgeColor: string }> = {
  'Pedoman IPNU': {
    coverGradient: 'from-emerald-900 via-emerald-950 to-zinc-950 border-emerald-500/40',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  },
  'Pedoman IPPNU': {
    coverGradient: 'from-teal-900 via-emerald-950 to-amber-950 border-amber-500/40',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  'Khazanah Aswaja': {
    coverGradient: 'from-zinc-900 via-neutral-950 to-black border-amber-500/20',
    badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  },
  'Sejarah & Tokoh NU': {
    coverGradient: 'from-emerald-950 via-stone-900 to-zinc-950 border-zinc-700',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  },
  'Fikih, Akhlak & Pendidikan': {
    coverGradient: 'from-amber-950 via-stone-900 to-zinc-950 border-amber-700/40',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  'Sejarah Nasional & Nusantara': {
    coverGradient: 'from-red-950 via-stone-900 to-zinc-950 border-red-700/40',
    badgeColor: 'bg-red-500/20 text-red-300 border-red-500/30',
  },
  'Sejarah Islam & Peradaban': {
    coverGradient: 'from-sky-950 via-zinc-900 to-zinc-950 border-sky-700/40',
    badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
  },
  'Sejarah Dunia & Peradaban': {
    coverGradient: 'from-stone-900 via-slate-900 to-zinc-950 border-slate-600/40',
    badgeColor: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  },
  'Kitab Pesantren': {
    coverGradient: 'from-amber-950 via-stone-900 to-zinc-950 border-amber-600/40',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  'Perbandingan Madzhab': {
    coverGradient: 'from-emerald-950 via-teal-950 to-zinc-950 border-teal-600/40',
    badgeColor: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
  },
  "Sejarah Kenabian & Isra'iliyyat": {
    coverGradient: 'from-yellow-950 via-amber-950 to-zinc-950 border-yellow-600/40',
    badgeColor: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30',
  },
  'Pemikiran Filsuf Islam': {
    coverGradient: 'from-stone-900 via-amber-950 to-zinc-950 border-amber-600/40',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  'Sains, Sastra & Literasi Umum': {
    coverGradient: 'from-cyan-950 via-slate-900 to-zinc-950 border-cyan-600/40',
    badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  },
};

interface CompactPublicBookRecord {
  id: string;
  aid: string;
  t: string;
  a: string;
  p: string;
  c: BookCategory;
  s: string;
  l: string;
  y?: string;
}

let cachedPublic10kPromise: Promise<DigitalBook[]> | null = null;

export function fetchPublic10kBooks(): Promise<DigitalBook[]> {
  if (cachedPublic10kPromise) return cachedPublic10kPromise;

  cachedPublic10kPromise = fetch('/data/public-ebooks-10k.json')
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = (await res.json()) as CompactPublicBookRecord[];
      if (!Array.isArray(raw)) return [];

      return raw.map((item): DigitalBook => {
        const style =
          STYLE_BY_CATEGORY[item.c] || STYLE_BY_CATEGORY['Sains, Sastra & Literasi Umum'];
        return {
          id: item.id,
          title: item.t,
          subtitle: `${item.l}${item.y ? ` · ${item.y}` : ''} · ${item.a}`,
          category: item.c,
          shelf: item.s,
          coverImage: `https://archive.org/services/img/${encodeURIComponent(item.aid)}`,
          author: item.a,
          publisher: item.p,
          sourceUrl: `https://archive.org/details/${encodeURIComponent(item.aid)}`,
          pdfUrl: `/api/external-books/pdf/${encodeURIComponent(item.id)}`,
          archiveId: item.aid,
          coverGradient: style.coverGradient,
          badgeColor: style.badgeColor,
          description: `Naskah lengkap "${item.t}" oleh ${item.a} (${item.p} · ${item.l}). Tersedia bebas untuk dibaca penuh dalam platform.`,
          chapters: [],
          samplePrompt: `Jelaskan pokok pembahasan utama dari buku "${item.t}" karya ${item.a}.`,
          sourceType: 'local',
        };
      });
    })
    .catch((err) => {
      cachedPublic10kPromise = null;
      throw err;
    });

  return cachedPublic10kPromise;
}
