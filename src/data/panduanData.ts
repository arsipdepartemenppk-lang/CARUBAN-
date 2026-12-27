import { Role } from '../types';
import { getInjectedBuildInfo } from '../utils/panduanAutoSync';
import {
  ADMINISTRATION_ROLES,
  ADMIN_ONLY_ROLES,
  ALL_AUTHENTICATED_ROLES,
  CORE_REPORTING_ROLES,
  NON_USER_ROLES,
  PIMPINAN_DIRECTORY_ROLES,
} from '../utils/rbac';

export interface RoleGuideItem {
  id: string;
  title: string;
  rolesIncluded: string;
  accent: 'red' | 'sky' | 'blue' | 'emerald' | 'cyan' | 'amber' | 'zinc';
  description: string;
  menus: string[];
  access: string[];
}

export interface MenuFeatureDetail {
  name: string;
  detail: string;
}

export interface MenuDetailSection {
  heading: string;
  points: string[];
}

export interface MenuGuideItem {
  id: string;
  title: string;
  route: string;
  category: 'utama' | 'ibadah' | 'administrasi' | 'manajemen';
  rolesLabel: string;
  allowedRoles: Role[];
  summary: string;
  overview: string;
  steps: string[];
  features: MenuFeatureDetail[];
  sections?: MenuDetailSection[];
  tips?: string;
  relatedCategories?: string[];
}

export interface FormGuideItem {
  title: string;
  route: string;
  description: string;
  fields: { name: string; instruction: string }[];
}

export interface NotificationGuideMapping {
  menuId: string;
  menuTitle: string;
  route: string;
  note: string;
}

export const HANDBOOK_LAST_UPDATED = getInjectedBuildInfo().editionLabel;

export const LOGIN_REGISTER_STEPS = [
  {
    step: '01',
    title: 'Masuk Akun (Tab Masuk)',
    description:
      'Masukkan alamat Email dan Kata Sandi terdaftar (kebijakan 1 email hanya untuk 1 akun). Centang "Ingat Saya" agar email tersimpan di perangkat, gunakan ikon mata untuk mengecek ketikan sandi, atau klik "Lupa Kata Sandi?" untuk mengirim tautan reset ke email Anda.',
  },
  {
    step: '02',
    title: 'Pendaftaran Akun Baru (Tab Daftar)',
    description:
      'Isi Nama Lengkap resmi, Nomor Telepon / WhatsApp aktif (9–15 digit angka), alamat Email aktif yang belum terdaftar di akun lain, serta Kata Sandi kuat (minimal 8 karakter dengan kombinasi huruf besar, angka, dan karakter khusus).',
  },
  {
    step: '03',
    title: 'Pilih Banom, Tingkatan & Asal Pimpinan',
    description:
      'Pilih Banom (IPNU atau IPPNU) serta Tingkatan (PC, PAC, PK, atau PR). Untuk PAC pilih kecamatan; untuk PK pilih kecamatan lalu saring & pilih sekolah SLTP/SLTA Negeri atau Swasta; untuk PR pilih kecamatan lalu pilih desa/kelurahan se-Kabupaten Cirebon.',
  },
  {
    step: '04',
    title: 'Verifikasi NIA & Keamanan Akun',
    description:
      'Jika sudah terdata di database anggota, centang "Sudah mengisi database anggota" lalu masukkan NIA Anda untuk menautkan KTA secara otomatis. Sistem menerapkan kunci sementara anti-brute-force jika gagal masuk 5 kali berturut-turut, menjaga keunikan 1 email per akun, dan Admin dapat menyamakan role resmi Anda melalui panel Hak Akses.',
  },
];

export const ROLE_GUIDES: RoleGuideItem[] = [
  {
    id: 'admin',
    title: 'Administrator & Developer',
    rolesIncluded: 'admin · developer',
    accent: 'red',
    description:
      'Kontrol penuh atas seluruh modul, database Firestore, persetujuan role pengguna, konsolidasi 1 email = 1 akun, moderasi ruang kerja, pengaturan saluran pembayaran Marketplace, uji SMTP email, dan audit keamanan.',
    menus: [
      'Semua Menu Utama, Layanan & Ibadah (termasuk Linktree Kaderisasi & Marketplace Pimpinan), Administrasi, dan Manajemen',
      'Ruang Kerja Kepengurusan (/ruang-kerja) & Penerbitan/Aktivasi SP Pimpinan',
      'Panel Admin, Hak Akses & Moderasi (/admin/users, /admin/roles, /admin/hak-akses)',
      'Manajemen Master PK (/pk-management & /admin/pk)',
      'Security Health Check, Konfigurasi/Uji SMTP Email & Audit Enkripsi AES-256 + WAF',
    ],
    access: [
      'Menambah, mengedit, menyinkronkan, dan menghapus data pada seluruh database (Anggota, Master PK, Pimpinan, Visitasi, Surat, Agenda, Beasiswa, Linktree Kaderisasi, & Marketplace).',
      'Menerbitkan/mengunggah PDF SP Kepengurusan tervalidasi untuk mengaktifkan Ruang Kerja Pimpinan, melakukan Reshuffle/PAW, dan mengakses Kokpit Koorzon.',
      'Menjaga prinsip 1 email hanya untuk 1 akun lewat deteksi & konsolidasi akun duplikat, melihat asal PC/PAC/PK/PR serta Banom IPNU/IPPNU, dan menyamakan role RBAC resmi.',
      'Mengatur saluran pembayaran resmi Marketplace (QRIS, Rekening Bank, E-Wallet, COD/Tunai, gateway Xendit/Midtrans), komisi Kas Aplikasi, memverifikasi pesanan, serta menguji koneksi Email SMTP & WAF keamanan.',
    ],
  },
  {
    id: 'pc',
    title: 'Pimpinan Cabang (PC)',
    rolesIncluded: 'PC',
    accent: 'sky',
    description:
      'Pengurus tingkat Kabupaten Cirebon untuk koordinasi seluruh PAC, PK, PR, persuratan cabang (termasuk SP), Ruang Kerja Cabang, dan evaluasi CORE.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — beralih lewat Workspace Switcher',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda serta template surat wewenang PC, PAC, PK, dan PR (termasuk kategori SP / kode khusus SP).',
      'Sekretaris/Sekjen PC berwenang menerbitkan & mengunggah PDF SP Kepengurusan untuk mengaktifkan Ruang Kerja PC/PAC/PK/PR/PAR.',
      'Akun Koordinator Zona (Koorzon) PC memperoleh akses khusus ke tab Kokpit Koorzon & Wilayah di Ruang Kerja.',
      'Memverifikasi laporan evaluasi 5 Pilar CORE PK untuk mengunci Grade A–D di Leaderboard.',
    ],
  },
  {
    id: 'pac',
    title: 'Pimpinan Anak Cabang (PAC)',
    rolesIncluded: 'PAC',
    accent: 'blue',
    description:
      'Pengurus tingkat Kecamatan yang mengelola administrasi, agenda, Ruang Kerja PAC, dan monitoring PK/PR di wilayah kecamatannya.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — jika SP PAC aktif & akun tertaut',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda dan template surat sesuai wewenang PAC, PK, dan PR (tidak termasuk penerbitan SP Pengesahan).',
      'Mengelola Program Kerja, Log Kebijakan, Buku Notulensi & Kesekretariatan, Kebendaharaan, dan LPJ di Ruang Kerja PAC sesuai peran SP.',
      'Memantau hasil visitasi, laporan organisasi, serta kelengkapan data PK/PR di kecamatannya (Kokpit Koorzon tetap khusus Koorzon PC, Admin & Developer).',
    ],
  },
  {
    id: 'pk',
    title: 'Pimpinan Komisariat (PK)',
    rolesIncluded: 'PK',
    accent: 'emerald',
    description:
      'Pengurus tingkat sekolah, madrasah, pesantren, atau perguruan tinggi untuk kaderisasi, administrasi komisariat, dan Ruang Kerja PK (masa khidmat 1 tahun).',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — masa khidmat 1 tahun sesuai SP PK',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Mengajukan Laporan Evaluasi Mandiri 5 Pilar CORE, pelaporan komisariat, dan memeriksa catatan bimbingan Koorzon.',
      'Mengoperasikan Ruang Kerja PK (Profil & Sinkronisasi Master PK, QR SP, Data Kepengurusan Dual-NIA, Proker, Kas, Notulensi & Surat, LPJ Otomatis) setelah SP disahkan PC.',
      'Membuat agenda kegiatan sekolah/pesantren, template surat wewenang PK/PR (termasuk SRP permohonan SP), serta tautan presensi QR publik.',
    ],
  },
  {
    id: 'pr',
    title: 'Pimpinan Ranting (PR)',
    rolesIncluded: 'PR',
    accent: 'cyan',
    description:
      'Pengurus tingkat desa/kelurahan untuk pengelolaan agenda ranting, presensi, persuratan tingkat ranting, dan Ruang Kerja PR.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — jika SP PR aktif & akun tertaut',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan)',
      'Layanan & Ibadah, Tata Aturan CORE (/core-rules), Leaderboard CORE (/leaderboard), Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda kegiatan tingkat PR (otomatis mengirim notifikasi agenda baru ke pengguna).',
      'Mengelola Ruang Kerja PR sesuai jabatan SP aktif (masa khidmat 2 tahun), mencatat notulensi rapat, dan menerbitkan surat resmi tingkat PR.',
      'Melihat Database Pimpinan, Leaderboard CORE, dan Tata Aturan CORE.',
    ],
  },
  {
    id: 'pengurus',
    title: 'Pengurus',
    rolesIncluded: 'Pengurus',
    accent: 'amber',
    description:
      'Fungsionaris pengurus yang memerlukan akses direktori pimpinan, Ruang Kerja sesuai SP, agenda, presensi, dan layanan organisasi.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — bila tercantum dalam SP kepengurusan aktif',
      'Database Pimpinan (/database-pimpinan)',
      'Agenda (/agenda), Presensi QR (/presensi)',
      'Layanan & Ibadah, Tata Aturan CORE (/core-rules), Leaderboard CORE (/leaderboard), Panduan (/panduan)',
    ],
    access: [
      'Melihat Database Pimpinan serta mengakses Ruang Kerja kepengurusan sesuai jabatan pada SP aktif (Ketua/Sekretaris/Bendahara/Departemen/Anggota).',
      'Mengikuti seluruh agenda, mengisi presensi QR, melihat notulensi rapat ruang kerja, dan mengakses Perpustakaan Digital & AI.',
      'Melihat Leaderboard dan Tata Aturan CORE (tanpa akses modul persuratan/visitasi di luar Ruang Kerja).',
    ],
  },
  {
    id: 'anggota',
    title: 'Anggota & Pengguna Baru',
    rolesIncluded: 'Anggota · user',
    accent: 'zinc',
    description:
      'Kader terdaftar maupun pengguna yang baru mendaftar akun sebelum dinaikkan rolenya oleh Admin.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Layanan & Ibadah (Al-Qur\'an, Amaliah, Perpustakaan AI, Kaderisasi khusus selain User, Beasiswa, Marketplace Pimpinan)',
      'Agenda (/agenda), Presensi QR (/presensi), Pindai QR Cepat',
      'Tata Aturan CORE, Leaderboard CORE, Profil Pengguna (/profile), Pengaturan (/pengaturan), Panduan (/panduan)',
    ],
    access: [
      'Melengkapi Banom (IPNU/IPPNU), Tingkatan (PC/PAC/PK/PR), dan Asal Pimpinan di Profil Pengguna.',
      'Menggunakan KTA Digital & QR Code pribadi untuk check-in presensi kegiatan.',
      'Mengakses Al-Qur\'an, Amaliah, Perpustakaan AI, Kaderisasi, Beasiswa, serta memperbarui profil & login biometrik.',
    ],
  },
];

export const MENU_GUIDES: MenuGuideItem[] = [
  {
    id: 'beranda',
    title: 'Beranda — Pustaka & Mimbar Pelajar',
    route: '/',
    category: 'utama',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Halaman utama bertema Pustaka & Mimbar Pelajar dengan statistik real-time (Anggota, Master PK, Agenda, Surat Aktif), pintasan Marketplace Pimpinan, jadwal sholat berikutnya, komposer & feed karya sastra pelajar (Cerpen, Puisi, Pantun, Artikel, Esai, Resensi, Tanggapan), antologi bawaan, fitur Kutip (sitasi) & Utas, panel samping Penulis / Simpan (Item Berbintang) / Aktivitas, serta sinkronisasi offline.',
    overview:
      'Menu Beranda (/) merupakan ruang literasi dan komando pembuka setelah masuk: memantau statistik organisasi terkini, mengakses Marketplace Pimpinan, sekaligus membaca, menulis, mengutip, dan menyimpan karya tulis pelajar se-Kabupaten Cirebon (menggantikan konsep linimasa lama dengan Pustaka & Mimbar Pelajar).',
    steps: [
      'Buka Beranda (/) untuk memantau sapaan personal, jadwal Sholat berikutnya (WIB), dan 4 kartu KPI ringkas di bagian atas (Anggota Terdata, Lembaga Master PK, Agenda Mendatang, serta Surat Aktif atau Visitasi & Zona sesuai role)—klik kartu mana saja untuk langsung menuju modulnya.',
      'Klik kartu pintasan "Marketplace Pimpinan" tepat di bawah kartu KPI untuk langsung menuju katalog produk, pesanan, komisi kas, dan dompet unit.',
      'Klik tombol "Tulis Karya" di kanan atas atau ketuk kolom komposer ("Tulis cerpen, berbagai macam puisi, pantun, atau gagasan pelajar..." beserta tombol cepat Cerpen & Puisi) untuk menerbitkan karya baru: pilih Kategori, Jenis Cerpen / Macam Puisi, isi Judul & Naskah, tambah lanjutan via "Tambah Utas", kutip karya lain, lampirkan "Ilustrasi" gambar & tagar #topik, cek "Pratinjau", lalu klik "Terbitkan" (Admin/Developer dapat memilih "Jadwalkan").',
      'Saring karya di Pustaka & Mimbar Pelajar memakai kotak pencarian (judul, isi, penulis, jenis karya, atau #topik), pengurutan (Terbaru, Paling Banyak Dikutip, Paling Populer), tombol "Karya Saya", tab utama (Semua, Cerpen, Puisi, Pantun, Artikel, Esai), dropdown "Lainnya..." (Resensi, Tanggapan, Kegiatan, Informasi, Tersimpan, Terjadwal), serta sub-filter Jenis Cerpen / Macam Puisi.',
      'Pada setiap kartu karya (termasuk Antologi Pustaka Pelajar), klik "Baca" / "Baca Cerpen" untuk membuka modal pembaca penuh, beri tanda Suka, tulis Komentar, klik "Kutip" untuk mengutip karya kader lain (otomatis menambah hitungan sitasi penulis), klik ikon Simpan (bookmark), atau Bagikan tautannya.',
      'Gunakan panel samping kanan untuk melihat "Agenda Mendatang" (klik "Semua" ke /agenda) dan berpindah 3 tab panel terpadu: "Penulis" (indeks penulis & ringkasan Karya Anda), "Simpan" (daftar Item Berbintang dari Surat Masuk, Surat Keluar, Template Surat, & Perpustakaan dengan tautan langsung ?open= dan Pratinjau), serta "Aktivitas" sistem terbaru. Jika muncul banner antrean offline saat koneksi pulih, klik "Sinkronkan".',
    ],
    features: [
      {
        name: 'Kartu KPI Organisasi Live & Pintasan Marketplace',
        detail:
          'Menampilkan angka real-time Anggota Terdata, Lembaga Master PK, Agenda Mendatang, dan Surat Aktif / Visitasi yang langsung tertaut ke menunya, ditambah kartu akses cepat Marketplace Pimpinan.',
      },
      {
        name: 'Pustaka & Mimbar Pelajar (Komposer, Jenis Cerpen/Puisi & Utas)',
        detail:
          'Mendukung penulisan 9 kategori (Cerpen, Puisi, Pantun, Artikel, Esai, Resensi, Tanggapan, Kegiatan, Informasi), pilihan Jenis Cerpen & Macam Puisi, utas berseri, ilustrasi gambar terkompresi, pratinjau draf, serta penjadwalan tayang khusus Admin/Developer.',
      },
      {
        name: 'Antologi Pustaka, Fitur Kutip (Sitasi) & Indeks Penulis',
        detail:
          'Menyajikan karya antologi kurasi plus karya kader real-time lengkap dengan penghitung Dibaca & Dikutip, tombol Kutip untuk merespons karya lain, serta papan peringkat Penulis di panel kanan.',
      },
      {
        name: 'Panel Simpan (Item Berbintang) & Aktivitas Terpadu',
        detail:
          'Mengumpulkan item berbintang dari Surat Masuk, Surat Keluar, Template Surat, dan Perpustakaan pada tab "Simpan" lengkap dengan tombol Buka Langsung (?open=id) dan Pratinjau, berdampingan dengan tab "Penulis" dan "Aktivitas".',
      },
      {
        name: 'Jadwal Sholat, Agenda Mendatang & Antrean Offline',
        detail:
          'Menampilkan waktu sholat terdekat di header, 3 agenda terdekat di panel kanan, serta banner Sinkronkan otomatis apabila ada perubahan lokal saat offline.',
      },
    ],
    sections: [
      {
        heading: 'Mekanisme Kategori, Sitasi & Item Berbintang',
        points: [
          'Karya yang diterbitkan atau dibintangi dapat disaring cepat lewat tab kategori, tombol "Karya Saya", maupun kategori "Tersimpan" di dropdown Lainnya.',
          'Item berbintang dari Surat Masuk, Surat Keluar, Template Surat, dan Perpustakaan di tab "Simpan" akan langsung membuka modal pratinjau atau halaman aslinya saat diklik.',
        ],
      },
      {
        heading: 'Tips Penggunaan Harian',
        points: [
          'Klik tagar #topik atau nama penulis pada kartu karya maupun tab Penulis untuk menyaring seluruh portofolio karya penulis atau topik tersebut.',
          'Gunakan tombol "Kutip" saat ingin menanggapi atau mengulas cerpen, puisi, maupun esai kader lain agar rekam jejak sitasi tetap terhubung.',
        ],
      },
    ],
    tips: 'Klik item berbintang pada tab "Simpan" di panel kanan Beranda untuk langsung melompat ke modal pratinjau dokumen atau editor template surat tujuan.',
    relatedCategories: ['AGENDA', 'PERSURATAN', 'DATABASE', 'KOORDINASI_ORGANISASI'],
  },
  {
    id: 'anggota',
    title: 'Data Anggota & KTA',
    route: '/anggota',
    category: 'utama',
    rolesLabel: 'Semua Role (Kelola DB: Admin/Dev)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Direktori database kader IPNU & IPPNU Kabupaten Cirebon terenkripsi AES-256 lengkap dengan Dual-NIA (NIA Kab. Cirebon otomatis Caruban Core + NIA Pusat opsional), upload & validasi ketat Sertifikat Pengkaderan per jenjang, KTA Digital + QR, Peta Sebaran, mode offline, dan ekspor Excel.',
    overview:
      'Modul ini menjadi induk data individu kader se-Kabupaten Cirebon yang menyuplai KTA Digital di Profil Pengguna, pencocokan akun pada SP Ruang Kerja, serta pengkaderan berjenjang dengan bukti sertifikat resmi yang divalidasi langsung oleh sistem.',
    steps: [
      'Buka Data Anggota (/anggota) dan gunakan kotak pencarian (nama, NIA Kab. Cirebon / NIA Pusat, asal sekolah/komisariat, kecamatan) serta filter Banom & Tingkatan di bagian atas.',
      'Klik tombol "Peta Sebaran" untuk beralih antara tampilan tabel direktori dan visualisasi koordinat sebaran anggota di wilayah Cirebon.',
      'Klik baris atau kartu salah satu kader untuk membuka panel Detail Anggota, lalu telusuri tab "Profil", tab "KTA" (kartu identitas digital + QR Code), dan riwayat pengkaderan beserta bukti sertifikatnya.',
      'Pada panel KTA, klik "Perbesar QR" untuk menampilkan QR Code presensi resolusi tinggi atau unduh KTA untuk kebutuhan check-in kegiatan.',
      'Khusus pengelola/Admin saat menambah atau mengedit anggota melalui formulir kader: lengkapi NIA Cabang (Kab. Cirebon otomatis Caruban Core) dan NIA Pusat (jika sudah terbit dari PP), lalu pada bagian "Riwayat Pengkaderan" centang jenjang (Makesta, Lakmud, Lakut, Laknas/Latin) dan klik "Upload Sertifikat" untuk melampirkan bukti PDF/JPG/PNG/WEBP per jenjang.',
      'Gunakan tombol "Lihat" pada sertifikat yang terunggah untuk membukanya di modal pratinjau tanpa mengunduh ulang, atau gunakan tombol "Import Excel" / "Export Excel" & mode "Simpan Offline" saat hendak turun visitasi.',
    ],
    features: [
      {
        name: 'Dual-NIA Kader (NIA Kab. Cirebon & NIA Pusat)',
        detail:
          'Mendukung pencatatan NIA Kabupaten Cirebon yang dibuat otomatis oleh aplikasi Caruban Core sekaligus kolom terpisah NIA Pusat yang diterbitkan oleh Pimpinan Pusat (PP IPNU/IPPNU).',
      },
      {
        name: 'Upload Sertifikat Pengkaderan Tervalidasi Ketat',
        detail:
          'Setiap jenjang kaderisasi (Makesta, Lakmud, Lakut, Laknas) memiliki unggahan bukti sertifikat masing-masing. Sistem menolak file non-sertifikat seperti KTP, SP kepengurusan, kwitansi/invoice, foto selfie beresolusi rendah, file Word/ZIP, atau sertifikat yang berbeda jenjang.',
      },
      {
        name: 'KTA Digital & Modal QR Resolusi Tinggi',
        detail:
          'Menghasilkan kartu anggota digital resmi dengan foto, NIA, banom, komisariat/ranting, serta QR Code yang terbaca oleh kamera Global QR & Presensi QR.',
      },
      {
        name: 'Peta Sebaran & Mode Simpan Offline',
        detail:
          'Menampilkan sebaran geografis anggota serta menyimpan cache direktori secara lokal (PWA) untuk wilayah minim sinyal.',
      },
      {
        name: 'Impor & Ekspor Excel (.xlsx) & Enkripsi AES-256',
        detail:
          'Mendukung impor massal spreadsheet kader dan ekspor data terfilter ke Excel, sementara data sensitif disimpan terenkripsi AES-256 di Firestore.',
      },
    ],
    sections: [
      {
        heading: 'Aturan Validasi Upload Sertifikat Pengkaderan',
        points: [
          'Format yang diizinkan hanya PDF (.pdf maks. 10 MB, 1–4 halaman) atau gambar asli JPEG/PNG/WEBP (minimal 5 KB, resolusi sisi terpanjang >= 380px dan sisi terpendek >= 240px).',
          'Sistem memeriksa signature biner file (magic bytes) sehingga file Word/HTML atau gambar yang sekadar diganti ekstensinya menjadi .pdf otomatis ditolak.',
          'Sistem memeriksa nama file dan isi teks PDF: dokumen yang terdeteksi sebagai SP Kepengurusan, Proposal, LPJ, Kwitansi, Invoice, atau KTP ditolak; begitu pula sertifikat Lakmud tidak dapat diunggah ke kolom Makesta dan sebaliknya.',
        ],
      },
      {
        heading: 'Keterkaitan ke Profil & Ruang Kerja',
        points: [
          'Jika NIA Anda sudah tercatat di Data Anggota, tautkan pada menu Profil Pengguna (/profile) agar KTA Digital & riwayat kaderisasi Anda ikut terhubung.',
          'Data NIA dan kaderisasi anggota otomatis muncul ketika pengurus tersebut dicantumkan dalam Ruang Kerja Kepengurusan (/ruang-kerja).',
        ],
      },
    ],
    tips: 'Saat memfoto sertifikat fisik untuk diunggah, posisikan kamera tegak lurus dengan pencahayaan cukup serta beri nama file yang jelas (misal: Sertifikat_Makesta_Nama.jpg).',
    relatedCategories: ['DATABASE'],
  },
  {
    id: 'master-pk',
    title: 'Master PK',
    route: '/master-pk',
    category: 'utama',
    rolesLabel: 'Semua Role (Kelola/Sinkron: Admin, Pengurus Ruang Kerja)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Direktori resmi Pimpinan Komisariat (PK) di sekolah, madrasah, dan pondok pesantren se-Kabupaten Cirebon yang terhubung dua arah dengan Ruang Kerja Kepengurusan PK, lengkap dengan pembacaan khusus struktur kepengurusan (tanpa konsideran), unggah & Pratinjau SP, Skor Kelengkapan Data (%), dan tombol sinkronisasi.',
    overview:
      'Master PK menjadi rujukan tunggal lembaga komisariat yang terhubung langsung ke Ruang Kerja Kepengurusan PK, Modul CORE, Data Anggota, Peta Wilayah, dan Leaderboard CORE—sehingga tidak ada lagi data ganda dan susunan pengurus tiap PK tampil bersih tanpa bercampur teks konsideran surat.',
    steps: [
      'Buka menu Master PK (/master-pk) untuk melihat seluruh daftar SLTP/SLTA, madrasah, dan pesantren yang memiliki atau menjadi target PK.',
      'Gunakan kolom pencarian, filter Zona Koorzon (Zona 1–7), filter Jenjang, dan Status Keaktifan untuk menyaring daftar lembaga.',
      'Klik salah satu kartu PK untuk melihat detail lembaga serta susunan pengurus yang sudah difilter otomatis hanya membaca struktur kepengurusan saja (mengabaikan teks konsideran seperti Menimbang, Mengingat, Memperhatikan, Menetapkan, dan Mengetahui).',
      'Jika berkas Surat Pengesahan (SP) telah diunggah (PDF/DOCX/gambar scan maksimal 15 MB), klik tombol "Pratinjau SP" pada kartu detail atau modal edit PK untuk membaca dokumen SP langsung di jendela pratinjau tanpa mengunduh ulang.',
      'Perhatikan indikator "Skor Kelengkapan Data (%)" serta klik tombol "Ruang Kerja" pada PK ber-SP aktif (/ruang-kerja?workspaceId=...) atau "Buat SP / Ruang Kerja" jika belum terbentuk.',
      'Jika berada dalam mode Ruang Kerja Pimpinan dan mengubah data Master PK, pengajuan masuk ke antrean Moderasi Admin Utama; Admin/Pengelola juga dapat memakai tombol "Sinkronkan Semua" untuk menyelaraskan jumlah kader, Ruang Kerja PK ↔ Master PK, dan Database Pimpinan.',
    ],
    features: [
      {
        name: 'Pratinjau SP Terintegrasi & Unggah Multi-Format',
        detail:
          'Menampilkan berkas SP Kepengurusan (PDF, dokumen, atau scan gambar) langsung di modal Pratinjau SP dengan dukungan unggah dan penggantian file yang stabil.',
      },
      {
        name: 'Parser Struktur Kepengurusan Bebas Konsideran',
        detail:
          'Kartu dan daftar detail PK (termasuk saat impor atau baca SP seperti PK SMA IT Akmala Sabila) secara cerdas hanya membaca susunan pengurus inti dan bidang, tanpa ikut menampilkan klausul konsideran Menimbang, Mengingat, Memperhatikan, maupun Mengetahui.',
      },
      {
        name: 'Sinkronisasi 2 Arah Master PK ↔ Ruang Kerja PK',
        detail:
          'Menyatukan data lembaga dari Master PK (alamat, kecamatan, zona, pembina, koordinat) dengan data operasional dari Ruang Kerja PK (SP aktif, sekretaris, email, PDF SP, struktur pengurus).',
      },
      {
        name: 'Auditor & Skor Kelengkapan Data PK (%)',
        detail:
          'Menilai otomatis persentase kelengkapan setiap PK beserta daftar spesifik kekurangan yang harus dilengkapi pengurus maupun tim Koorzon.',
      },
      {
        name: 'Tautan Langsung Buka / Buat Ruang Kerja & Moderasi',
        detail:
          'Tombol kontekstual di setiap baris/kartu PK untuk melompat ke Ruang Kerja aktif atau memulai penerbitan SP, disertai antrean moderasi Admin Utama untuk menjaga kebersihan database induk.',
      },
    ],
    sections: [
      {
        heading: 'Checklist Kelengkapan Gabungan Master PK & Ruang Kerja',
        points: [
          'Identitas Komisariat: Nama Sekolah/Ponpes, Banom, Kecamatan, Zona Koorzon, Nama Pembina/Kepala Sekolah.',
          'Kontak & Lokasi: Email Komisariat, Nama Sekretaris PK, serta titik koordinat Latitude/Longitude GPS yang valid di Kabupaten Cirebon.',
          'Legalitas & Kader: Keberadaan Ruang Kerja SP Aktif, berkas SP Kepengurusan yang dapat dibuka via Pratinjau SP, susunan kepengurusan bersih tanpa konsideran, serta keterhubungan jumlah anggota terdaftar.',
        ],
      },
      {
        heading: 'Alur Kerja Terbaik Pengurus PK & Koorzon',
        points: [
          'Lengkapi data fisik lembaga dan koordinat GPS di Master PK terlebih dahulu, unggah berkas SP agar dapat dicek melalui Pratinjau SP, lalu sinkronkan dengan Ruang Kerja agar skor kelengkapan mencapai 100%.',
        ],
      },
    ],
    relatedCategories: ['DATABASE'],
  },
  {
    id: 'pk-management',
    title: 'Manajemen Master PK',
    route: '/pk-management',
    category: 'utama',
    rolesLabel: 'Khusus Admin & Developer',
    allowedRoles: ADMIN_ONLY_ROLES,
    summary:
      'Panel otoritatif khusus Admin & Developer untuk menambah, mengedit, memvalidasi koordinat peta, menyelaraskan data lintas modul, dan menghapus entitas lembaga Master PK.',
    overview:
      'Digunakan oleh pengelola sistem untuk menjaga keakuratan database induk lembaga komisariat agar Peta Wilayah, formulir Pendaftaran Akun, Modul CORE, Ruang Kerja PK, dan Leaderboard selalu memakai referensi yang sama.',
    steps: [
      'Masuk ke /pk-management melalui akun Admin atau Developer, lalu cari lembaga PK yang hendak ditambah atau diperbarui.',
      'Klik "Tambah PK Baru" atau ikon "Edit" pada baris lembaga untuk melengkapi nama resmi lembaga, jenjang (SLTP/SLTA/Ponpes), kecamatan, zona Koorzon, nama pembina, email komisariat, dan status keaktifan.',
      'Tentukan titik koordinat Latitude & Longitude secara presisi menggunakan pemilih peta interaktif (Map Picker) atau tombol sinkronisasi koordinat dari alamat.',
      'Simpan perubahan; data induk langsung terdistribusi ke menu Master PK, pilihan asal PK di Login/Daftar, Peta Wilayah, Modul CORE, dan Ruang Kerja PK.',
    ],
    features: [
      {
        name: 'CRUD Lembaga Komisariat Induk',
        detail:
          'Form tambah, ubah, dan hapus permanen dokumen Master PK dengan validasi kecamatan, jenjang, dan banom Kabupaten Cirebon.',
      },
      {
        name: 'Map Picker Koordinat & Geocoding Alamat',
        detail:
          'Menempatkan pin GPS sekolah/pesantren secara akurat agar fitur navigasi rute pada Peta Wilayah mengarah ke lokasi sebenarnya.',
      },
      {
        name: 'Kontrol Status Kepengurusan & Pembinaan',
        detail:
          'Mengatur status Aktif, Non Aktif, atau Belum Ada Kepengurusan serta catatan tindak lanjut pembinaan cabang.',
      },
    ],
    sections: [
      {
        heading: 'Dampak Perubahan Data Induk',
        points: [
          'Perubahan nama/kecamatan/zona di Manajemen Master PK langsung memengaruhi pemetaan titik pada menu Peta, opsi dropdown Pendaftaran Akun baru, dan profil Ruang Kerja PK yang terhubung.',
        ],
      },
    ],
    relatedCategories: ['DATABASE'],
  },
  {
    id: 'maps',
    title: 'Peta Wilayah & Zona Koorzon',
    route: '/maps',
    category: 'utama',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Peta interaktif MapLibre GL JS (2D/3D) dengan gaya Positron, Dark, & Satelit, pemisahan resmi PC IPNU (7 Zona) & PC IPPNU (6 Zona), klaster wilayah/akreditasi, filter jenjang & status, serta Floating Route Bar navigasi.',
    overview:
      'Menu Peta memvisualisasikan sebaran sekretariat PC, PAC Kecamatan, Pimpinan Ranting (Desa), dan Pimpinan Komisariat (Sekolah/Ponpes) se-Kabupaten Cirebon lengkap dengan pembagian wilayah kerja masing-masing Koordinator Zona (Koorzon).',
    steps: [
      'Buka menu Peta (/maps) lalu pilih tab cabang organisasi di bagian atas: PC IPNU (terbagi menjadi 7 Zona Koorzon) atau PC IPPNU (terbagi menjadi 6 Zona Koorzon).',
      'Klik kartu Zona tertentu atau gunakan tab jenjang (Semua, PAC, Ranting, PK) serta filter status kepengurusan (Aktif, Non Aktif, Belum Ada) dan pencarian teks untuk memfokuskan peta pada wilayah sasaran.',
      'Gunakan tombol kontrol mengambang di pojok kanan peta untuk mengganti tampilan dasar peta (Positron Terang, Dark Mode, atau Citra Satelit), beralih sudut pandang 2D/3D gedung, zoom, atau Reset View.',
      'Klik salah satu marker bercahaya di peta atau item di panel daftar untuk membuka kartu ringkas lembaga (nama, tingkatan, ketua/pembina, status kepengurusan, grade akreditasi CORE).',
      'Klik tombol "Rute" pada detail lokasi untuk menggambar jalur navigasi dari posisi GPS Anda / Kantor PC ke titik tujuan, pilih moda perjalanan (Mobil, Motor, atau Jalan Kaki), lalu pantau jarak & estimasi waktu melalui Floating Route Bar ringkas tanpa menutupi peta.',
    ],
    features: [
      {
        name: 'Switch Gaya Peta & Ekstrusi 2D/3D',
        detail:
          'Pilihan visual Positron, Dark Mode, dan Satelit lengkap dengan kemiringan kamera 3D serta tombol Reset View satu klik.',
      },
      {
        name: 'Pemisahan Resmi Zona PC IPNU (7 Zona) & PC IPPNU (6 Zona)',
        detail:
          'Memuat cakupan kecamatan tiap Koorzon sesuai struktur cabang masing-masing banom IPNU dan IPPNU Kabupaten Cirebon.',
      },
      {
        name: 'Mode Klaster Wilayah & Akreditasi CORE',
        detail:
          'Mengelompokkan titik Ranting dan PK berdasarkan kecamatan maupun grade akreditasi CORE (A–D) agar peta tetap ringan dan mudah dibaca.',
      },
      {
        name: 'Floating Route Bar (Mobil, Motor, Jalan Kaki)',
        detail:
          'Menghitung jalur rute lapangan untuk tim Koorzon/Visitasi dengan panel informasi ringkas di tepi layar.',
      },
      {
        name: 'Edit Koordinat & Status Langsung (Admin)',
        detail:
          'Admin/Developer dapat memperbarui koordinat dan status keaktifan suatu titik langsung dari panel detail marker peta.',
      },
    ],
    sections: [
      {
        heading: 'Tips Akurasi GPS & Navigasi Lapangan',
        points: [
          'Izinkan akses lokasi (GPS) pada browser HP/laptop Anda agar fitur "Rute" dapat menghitung titik berangkat langsung dari posisi Anda.',
          'Jika lokasi PK terlihat melenceng di peta, Admin dapat memperbaikinya langsung lewat panel Edit di Peta atau melalui Manajemen Master PK.',
        ],
      },
    ],
    tips: 'Gunakan tema Satelit saat melakukan visitasi lapangan ke pesantren atau sekolah di area pedesaan untuk mengenali gerbang dan akses jalan masuk.',
    relatedCategories: ['KOORDINASI_ORGANISASI'],
  },
  {
    id: 'visitasi',
    title: 'Data Visitasi',
    route: '/visitasi',
    category: 'utama',
    rolesLabel: 'Admin, Dev, PC, PAC, PK',
    allowedRoles: CORE_REPORTING_ROLES,
    summary:
      'Pencatatan jadwal, dokumentasi foto terkompresi, penilaian multi-aspek kunjungan supervisi PC/PAC/Koorzon ke lembaga komisariat dan ranting, serta ekspor laporan PDF.',
    overview:
      'Data Visitasi mendokumentasikan hasil turun lapangan tim Koorzon atau Departemen PPK dalam menilai kesiapan administrasi, kaderisasi, keuangan, dan program kerja lembaga sasaran.',
    steps: [
      'Buka menu Data Visitasi (/visitasi) dan gunakan kolom pencarian atau filter status untuk melihat kunjungan yang dijadwalkan maupun yang sudah selesai.',
      'Klik salah satu kartu/baris visitasi untuk membaca rincian skor per aspek, nama petugas peninjau, tanggal kunjungan, catatan pembinaan, dan foto dokumentasi lapangan.',
      'Untuk mencatat visitasi baru (role berwenang): klik Tambah Data Visitasi, pilih lembaga PK/PR sasaran, isi tanggal, petugas, skor setiap aspek, catatan rekomendasi, serta unggah foto bukti kunjungan.',
      'Simpan dan finalisasi visitasi; skor rata-rata otomatis menyambung ke kartu lembaga di Master PK, Peta Wilayah, dan perhitungan peringkat di Modul CORE & Leaderboard.',
      'Klik tombol Unduh PDF untuk mengekspor rekap tabel Data Visitasi sebagai bahan rapat evaluasi zona.',
    ],
    features: [
      {
        name: 'Penilaian Multi-Aspek Terstruktur',
        detail:
          'Mengukur aspek legalitas/administrasi, kaderisasi, kebendaharaan, program kerja, dan inovasi lembaga secara konsisten.',
      },
      {
        name: 'Dokumentasi Foto Lapangan Terkompresi',
        detail:
          'Menyimpan bukti foto kegiatan kunjungan agar progres pembinaan terdokumentasi secara autentik.',
      },
      {
        name: 'Ekspor PDF & Sinkronisasi ke CORE / Master PK',
        detail:
          'Nilai akhir visitasi otomatis menjadi salah satu indikator evaluasi pada Modul CORE dan profil PK serta dapat dicetak ke PDF.',
      },
    ],
    sections: [
      {
        heading: 'Hak Akses Visitasi Dalam Mode Ruang Kerja',
        points: [
          'Ketika membuka menu Visitasi dalam mode Ruang Kerja Pimpinan, akses input dibatasi sesuai kemampuan jabatan SP (Tim PPK / Koorzon / Pengurus Inti terkait).',
        ],
      },
    ],
    relatedCategories: ['KOORDINASI_ORGANISASI'],
  },
  {
    id: 'laporan',
    title: 'Pelaporan & Analitik',
    route: '/laporan',
    category: 'utama',
    rolesLabel: 'Admin, Dev, PC, PAC, PK',
    allowedRoles: CORE_REPORTING_ROLES,
    summary:
      'Dashboard analitik grafik pertumbuhan kader, perbandingan administrasi surat, statistik visitasi, peringkat CORE, serta ekspor laporan PDF multi-tabel & Excel untuk rapat kerja.',
    overview:
      'Menyajikan ringkasan statistik lintas modul secara visual dan numerik guna membantu pimpinan membaca tren organisasi, kesenjangan zona, serta menyusun bahan Rapat Kerja atau LPJ.',
    steps: [
      'Buka halaman Pelaporan & Analitik (/laporan) lalu sesuaikan filter rentang waktu, Banom (IPNU/IPPNU), atau wilayah kecamatan/zona yang ingin ditinjau.',
      'Periksa grafik Recharts sebaran kader per kecamatan, tren arus surat masuk dan surat keluar, serta distribusi pencapaian akreditasi CORE PK.',
      'Tinjau tabel rekapitulasi terpadu di bagian bawah (Rekap Organisasi, Tabel Leaderboard, dan Statistik Visitasi) untuk melihat angka perbandingan secara akurat.',
      'Klik tombol "Unduh PDF" untuk menghasilkan laporan PDF multi-tabel terformat rapi atau "Export Excel" untuk mengolah angka mentah lebih lanjut.',
    ],
    features: [
      {
        name: 'Grafik Analitik Interaktif Lintas Modul',
        detail:
          'Visualisasi data anggota, surat, agenda, visitasi, dan akreditasi CORE secara real-time dalam satu dashboard terpadu.',
      },
      {
        name: 'Filter Dinamis Per Wilayah, Banom & Periode',
        detail:
          'Memudahkan perbandingan performa antar PAC, sekolah/PK, atau Zona Koorzon pada rentang tanggal tertentu.',
      },
      {
        name: 'Generator Laporan PDF Multi-Tabel & Excel',
        detail:
          'Menyusun tabel rekap anggota, leaderboard CORE, dan statistik visitasi ke dalam satu berkas PDF siap cetak maupun spreadsheet Excel.',
      },
    ],
    sections: [
      {
        heading: 'Kegunaan Saat Raker & Konferensi',
        points: [
          'Gunakan hasil ekspor PDF sebagai lampiran data kuantitatif pada laporan pertanggungjawaban pengurus maupun evaluasi tengah periode.',
        ],
      },
    ],
  },
  {
    id: 'alquran',
    title: "Al-Qur'an Digital & Mushaf",
    route: '/alquran',
    category: 'ibadah',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      "Al-Qur'an 30 Juz standar Kemenag RI / Rasm Utsmani dengan mode List & Mushaf Full Layar, Tajwid warna, Audio 12 Qari + Auto-Sync, Asbabun Nuzul, cache offline, serta QR Code & Pemindai Ayat.",
    overview:
      "Dirancang untuk tadarus kader, mujahadah, dan kajian keagamaan dengan dukungan unduh offline per surah, pemutar audio 12 Qari pilihan, penandaan Tajwid, dan rujukan Asbabun Nuzul.",
    steps: [
      'Pada halaman indeks 114 Surah, cari surah berdasarkan nama Arab/Latin, nomor surah, atau juz, atau klik "Unduh Offline" pada surah tertentu agar tetap bisa dibaca tanpa internet.',
      'Setelah membuka surah, gunakan tombol alih di bilah atas untuk memilih tampilan "List" (ayat per baris + transliterasi Latin + terjemahan Indonesia) atau "Mushaf" (lembar Rasm Utsmani bersambung).',
      'Pada mode Mushaf, atur ukuran huruf Arab (+/-), aktifkan atau matikan penandaan warna Tajwid, lalu klik "Perbesar Full Layar" (tekan ESC untuk keluar) agar lembar mushaf tampil utuh di layar.',
      'Ketuk ayat mana saja pada mode Mushaf untuk memutar audio ayat tersebut dan membuka kotak terjemahan cepat lengkap dengan tombol "Asbabun Nuzul".',
      'Buka ikon Pengaturan untuk memilih salah satu dari 12 Qari internasional, mengatur kecepatan putar (0.5x–2x), mode pengulangan (Per Ayat / Per Surah), serta fitur Auto-Sync pengguliran layar mengikuti bacaan Qari.',
      'Klik ikon QR pada ayat atau surah untuk membagikan tautan QR ayat kepada peserta kajian, atau pindai QR ayat melalui Global QR Scanner agar langsung melompat ke ayat tujuan.',
    ],
    features: [
      {
        name: 'Mode List & Mode Mushaf Full Layar',
        detail:
          'Fleksibilitas membaca per baris dengan terjemahan maupun lembar mushaf Rasm Utsmani penuh layar dengan kontrol zoom huruf.',
      },
      {
        name: 'Penandaan Tajwid Berwarna & Legenda',
        detail:
          'Menyorot hukum bacaan (Ghunnah, Ikhfa, Idgham, Iqlab, Qalqalah, Madda) langsung pada teks Arab agar tadarus lebih presisi.',
      },
      {
        name: 'Audio Murottal 12 Qari & Auto-Sync Gulir',
        detail:
          'Mendukung 12 qari qiraah muktabar, kontrol tempo 0.5x–2x, mode ulang, dan sorotan otomatis pada ayat yang sedang dilantunkan.',
      },
      {
        name: 'Asbabun Nuzul & Salin Ayat',
        detail:
          'Menyajikan riwayat latar belakang turunnya ayat merujuk Lubabun Nuqul As-Suyuti & Kemenag RI lengkap dengan tombol salin.',
      },
      {
        name: 'Unduh Offline & QR Code Ayat',
        detail:
          'Menyimpan teks surah ke penyimpanan browser serta menghasilkan QR ayat untuk dibagikan saat kajian kader.',
      },
    ],
    sections: [
      {
        heading: 'Mode Offline Saat Tadarus Lapangan',
        points: [
          'Unduh surah pilihan (seperti Yasin, Al-Kahfi, Al-Waqiah, Al-Mulk) sebelum kegiatan Makesta/Lakmud di area pegunungan agar teks tetap dapat diakses tanpa sinyal.',
        ],
      },
    ],
  },
  {
    id: 'amaliah',
    title: 'Amaliah NU & Tasbih Digital',
    route: '/amaliah',
    category: 'ibadah',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      "Buku saku digital amaliah Ahlussunnah wal Jamaah An-Nahdliyah: Tuntunan Sholat & Wirid, Yasin & Tahlil, Maulid Al-Barzanji & Ad-Diba'i, Qasidah & Sholawat, Doa Harian, serta Tasbih Digital.",
    overview:
      'Memandu kegiatan rutin keagamaan kader IPNU-IPPNU seperti Lailatul Ijtima, istighotsah pelajar, pembacaan maulid malam Jumat, hingga ziarah muassis.',
    steps: [
      'Buka menu Amaliah NU (/amaliah) dan pilih kategori/kitab bacaan yang diinginkan (Tuntunan Sholat & Wirid, Yasin & Tahlil, Maulid Barzanji, Maulid Diba, Sholawat, atau Doa Harian).',
      'Gunakan Daftar Isi atau tombol navigasi bagian untuk langsung menuju fasal atau doa tertentu (misalnya bagian Mahalul Qiyam atau Doa Arwah).',
      'Sesuaikan tampilan bacaan lewat tombol tampilkan/sembunyikan teks Latin dan Terjemahan Indonesia serta tombol pengaturan ukuran font Arab.',
      'Saat membaca rangkaian wirid/dzikir, gunakan panel Tasbih Digital di halaman untuk menghitung ketukan dzikir dengan tombol Reset ketika memulai sesi baru.',
    ],
    features: [
      {
        name: 'Koleksi Kitab Amaliah An-Nahdliyah',
        detail:
          "Menyajikan Tuntunan Sholat & Wirid Bakda Sholat, Yasin & Tahlil Lengkap, Maulid Al-Barzanji, Maulid Ad-Diba'i, Sholawat/Qasidah, dan Doa Sehari-hari.",
      },
      {
        name: 'Kontrol Font, Teks Latin & Terjemahan',
        detail:
          'Memudahkan kader pemula membaca lewat transliterasi Latin ataupun menampilkan teks Arab bersih saja.',
      },
      {
        name: 'Penghitung Tasbih Digital Terintegrasi',
        detail:
          'Menghitung jumlah bacaan tasbih, tahmid, takbir, dan sholawat secara real-time di dalam modul bacaan.',
      },
    ],
  },
  {
    id: 'perpustakaan',
    title: 'Perpustakaan Digital & AI',
    route: '/perpustakaan',
    category: 'ibadah',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Pusat literasi digital IPNU-IPPNU: tab Koleksi Pedoman (PD/PRT, PO, Juklak, Arsip Google Drive, pembaca PDF/pratinjau modal, dan Bintang Favorit langsung buka) serta tab Asisten Riset "Rekan AI".',
    overview:
      'Menggabungkan rak e-book pedoman resmi organisasi dan integrasi tautan Google Drive/Docs dalam satu tempat, dipadukan dengan asisten pustakawan AI untuk membantu memahami pasal peraturan dan materi kaderisasi.',
    steps: [
      'Pilih tab "Koleksi Buku & Pedoman" atau tab "Rekan AI" di bagian atas halaman Perpustakaan (/perpustakaan).',
      'Di tab Koleksi, ketik kata kunci pada kotak pencarian, saring kategori dokumen (Semua, PD/PRT & PO, Modul Kaderisasi, Sejarah/Ke-NU-an, atau filter "Favorite"), lalu pilih buku atau dokumen arsip yang dicari.',
      'Klik kartu dokumen untuk membukanya langsung di pembaca PDF / Modal Pratinjau internal (juga mendukung dokumen eksternal seperti tautan Google Drive/Google Docs agar tampil rapi).',
      'Klik ikon Bintang pada sampul buku atau dokumen penting agar masuk daftar Koleksi Favorite Anda dan otomatis muncul di panel Beranda untuk akses cepat satu klik (?open=id).',
      'Untuk bertanya atau merangkum isi pedoman, beralih ke tab "Rekan AI", ketik pertanyaan organisasi (misalnya aturan penomoran surat Konbes 2024 atau tata cara SP), lalu kirim untuk menerima jawaban terstruktur secara streaming.',
    ],
    features: [
      {
        name: 'Rak Pedoman Resmi & Pratinjau Multi-Sumber',
        detail:
          'Memuat dokumen PD/PRT, Peraturan Organisasi, modul Makesta/Lakmud/Lakut, serta mendukung pratinjau PDF lokal maupun tautan Google Drive/Docs di dalam modal tanpa error tampilan.',
      },
      {
        name: 'Bookmark Bintang Favorit & Buka Langsung',
        detail:
          'Menandai buku prioritas ke daftar Favorit per akun sehingga dapat langsung dibuka dari filter Favorite di Perpustakaan maupun langsung dari Beranda.',
      },
      {
        name: 'Asisten Pustakawan "Rekan AI" Streaming',
        detail:
          'Membantu kader merangkum topik kaderisasi, sejarah Aswaja/NU, dan pencarian rujukan pedoman administrasi secara interaktif.',
      },
    ],
    sections: [
      {
        heading: 'Jika Dokumen Berbintang Dibuka Dari Beranda',
        points: [
          'Mengklik buku perpustakaan yang dibintangi di Beranda akan membawa Anda ke /perpustakaan?open=... dan langsung membuka modal baca dokumen tersebut.',
        ],
      },
    ],
  },
  {
    id: 'kaderisasi',
    title: 'Pengembangan Kader',
    route: '/kaderisasi',
    category: 'ibadah',
    rolesLabel: 'Selain User (Anggota–Admin)',
    allowedRoles: NON_USER_ROLES,
    summary:
      'Pusat pengembangan kaderisasi berjenjang dengan 5 tab terkolaborasi (Statistik & Jenjang, Manajemen Diklat, Kelulusan & Syahadah, Penugasan & Follow-Up/RTL, serta Hub Linktree Kaderisasi yang terhubung ke seluruh tab).',
    overview:
      'Modul ini mendampingi kader sejak masa pra-Makesta hingga tindak lanjut pasca-diklat (RTL) serta mengkolaborasikan Hub Linktree Kaderisasi langsung ke setiap tab: filter tautan per jenjang di Statistik, penerbitan tautan diklat 1 klik di Manajemen Diklat, saluran dokumen/kontak di Syahadah & RTL, hingga QR Hub dan siaran WhatsApp.',
    steps: [
      'Buka menu Kaderisasi (/kaderisasi) — Anda juga dapat langsung menuju Hub Linktree via pintasan ikon Linktree di header kanan atas atau tautan /kaderisasi?tab=linktree.',
      'Pada tab "Statistik & Jenjang Kader", klik kartu jenjang (MAKESTA, LAKMUD, LAKUT, LAKNAS) untuk memfilter tabel kader sekaligus memunculkan tautan Linktree relevan pada panel "Linktree Terkait" di sebelah kanan.',
      'Pada tab "Manajemen Diklat & Pelatihan", kelola daftar kegiatan diklat dan peserta. Admin/Developer dapat menekan "Terbitkan ke Linktree" pada detail diklat untuk mempublikasikan form pendaftaran atau link Presensi QR Agenda ke Hub Linktree, serta klik "Info WA" untuk menyalin pengumuman lengkap.',
      'Pada tab "Kelulusan & Syahadah" maupun "Penugasan & Follow-Up Kader", gunakan bilah "Saluran Informasi Linktree" di bagian bawah untuk mengakses cepat panduan syahadah, formulir RTL, grup alumni, atau menyalin pesan informasi ke WhatsApp.',
      'Pada tab "Linktree Kaderisasi", gunakan filter kategori dan filter jenjang (Semua Jenjang, MAKESTA, LAKMUD, LAKUT, LAKNAS) untuk mencari tautan, klik "QR Hub" untuk mengunduh gambar QR poster, atau klik "Buka Detail ..." pada kartu tautan diklat internal untuk langsung kembali ke detail kegiatan.',
      'Khusus Admin/Developer di tab "Linktree Kaderisasi": masukkan URL Linktree resmi (https://linktr.ee/...) lalu klik "Tarik Isi Linktree", atau tekan "Tarik Diklat & Agenda Internal" untuk menyinkronkan otomatis kegiatan diklat & agenda kaderisasi internal lalu klik Simpan.',
    ],
    features: [
      {
        name: 'Kolaborasi Lintas-Tab Linktree & Diklat',
        detail:
          'Setiap diklat dapat diterbitkan langsung ke Linktree dengan tombol "Terbitkan ke Linktree", sedangkan tab Statistik, Syahadah, dan Follow-Up RTL otomatis menampilkan tautan Linktree yang relevan sesuai jenjang.',
      },
      {
        name: 'Tarik Diklat & Agenda Internal + Tarik Isi Linktree',
        detail:
          'Menyatukan impor otomatis dari URL linktr.ee eksternal sekaligus sinkronisasi satu klik dari jadwal Diklat & Agenda Presensi QR internal Caruban CORE.',
      },
      {
        name: 'QR Hub PNG & Salin Info WhatsApp',
        detail:
          'Menyediakan generator QR Code Hub Linktree siap unduh PNG untuk pamflet kegiatan serta format pesan WhatsApp siap tempel yang menggabungkan info diklat dan tautan resmi.',
      },
      {
        name: 'Kelulusan, Syahadah PDF & Penugasan RTL',
        detail:
          'Mencatat status kelulusan, menerbitkan Syahadah PDF otomatis, dan memantau proyeksi penugasan kader pasca-diklat.',
      },
    ],
    tips: 'Gunakan tombol "Terbitkan ke Linktree" di tab Manajemen Diklat saat membuka pendaftaran diklat baru agar formulir pendaftaran langsung muncul baik di detail diklat maupun di Hub Linktree dan Statistik Jenjang.',
  },
  {
    id: 'beasiswa',
    title: 'Program Beasiswa',
    route: '/beasiswa',
    category: 'ibadah',
    rolesLabel: 'Semua Role (Publik: /beasiswa/daftar)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Katalog program beasiswa pendidikan kader & pelajar dengan 2 tab utama (Daftar Program dan Data Pendaftar/Roster), tautan pendaftaran publik tanpa wajib login, serta verifikasi seleksi.',
    overview:
      'Memfasilitasi penyebaran informasi bantuan pendidikan PC IPNU-IPPNU Kabupaten Cirebon dan manajemen calon penerima beasiswa secara transparan dari tingkat SLTP, SLTA, hingga perguruan tinggi.',
    steps: [
      'Buka menu Beasiswa (/beasiswa) dan jelajahi tab "Daftar Program" untuk melihat beasiswa yang masih dibuka beserta kuota, batas pendaftaran, sasaran jenjang, dan persyaratannya.',
      'Klik tombol salin tautan pendaftaran publik (/beasiswa/daftar/:beasiswaId) pada kartu program bila ingin membagikan link pendaftaran ke siswa sekolah atau santri pesantren tanpa harus membuat akun Caruban Core.',
      'Klik "Daftar Sekarang" untuk mengisi formulir pengajuan beasiswa langsung (identitas pelajar, asal sekolah/komisariat, serta tautan/dokumen syarat).',
      'Beralih ke tab "Data Pendaftar / Roster" (khusus pengelola/Admin) untuk melihat tabel maupun daftar pendaftar, memeriksa berkas pengajuan, memperbarui status seleksi (Menunggu, Lolos, Ditolak), serta mengekspor daftar pendaftar.',
    ],
    features: [
      {
        name: 'Katalog Program Beasiswa & Salin Link Publik',
        detail:
          'Menampilkan deskripsi program, persyaratan, dan URL pendaftaran publik (/beasiswa/daftar) yang mudah disebarkan ke media sosial.',
      },
      {
        name: 'Halaman Daftar Publik Tanpa Login',
        detail:
          'Memungkinkan pelajar maupun santri baru mendaftar beasiswa langsung dari tautan browser HP tanpa hambatan registrasi akun.',
      },
      {
        name: 'Tab Roster Pendaftar & Seleksi Pengelola',
        detail:
          'Menyediakan tampilan tabel/daftar pendaftar lengkap dengan alat verifikasi status seleksi dan ekspor rekap.',
      },
    ],
  },
  {
    id: 'marketplace',
    title: 'Marketplace Pimpinan',
    route: '/marketplace',
    category: 'ibadah',
    rolesLabel: 'Semua Role (Jual: PR+ · Pengaturan Pembayaran & Kas: Admin/Dev)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Ekosistem niaga unit usaha PC, PAC, PK, dan PR IPNU–IPPNU Kabupaten Cirebon dengan 5 tab (Katalog Produk, Pesanan Saya, Pesanan Masuk, Dompet Unit, Kas & Payout), keranjang belanja & kode promo, checkout multi-pembayaran (QRIS, Rekening Bank, E-Wallet, COD/Tunai saat Ambil, Xendit/Midtrans), verifikasi pembayaran manual, serta Nota Digital Siap LPJ.',
    overview:
      'Mendukung kemandirian ekonomi kader dan pimpinan dengan alur transaksi lengkap dari etalase toko resmi hingga pencatatan keuangan yang rapi—termasuk metode pembayaran manual (QRIS, Transfer Bank, E-Wallet, COD/Tunai) maupun otomatis, komisi kas organisasi transparan, serta kwitansi digital siap lampiran LPJ.',
    steps: [
      'Buka menu Marketplace Pimpinan (/marketplace) pada tab "Katalog Produk". Telusuri toko resmi atau katalog item, saring berdasarkan Kategori, Tingkatan (PC/PAC/PK/PR), Banom, atau kata kunci, dan klik kartu produk untuk memilih varian harga serta melihat etalase web toko.',
      'Klik "Beli / Checkout" atau masukkan ke keranjang toko, lalu pada modal Checkout isi Nama Pembeli, No. WhatsApp, Metode Pengambilan/Pengiriman (Ambil di Sekretariat, Kurir Lokal, atau Pre-Order/Kirim), catatan/kode promo bila ada.',
      'Pilih Metode Pembayaran sesuai kanal yang aktif: QRIS (scan QR statis/dinamis), Transfer Bank (lihat daftar rekening resmi), E-Wallet (DANA/OVO/GoPay/ShopeePay), COD / Bayar di Tempat, Bayar Tunai saat Ambil, atau gateway otomatis (Xendit / Midtrans bila dikonfigurasi server), lalu klik "Buat Tagihan & Bayar".',
      'Untuk pembayaran manual (QRIS/Transfer/E-Wallet), lihat instruksi pada modal Invoice/Pembayaran lalu kirim bukti atau minta verifikasi; untuk transaksi Tunai/COD, serahkan pembayaran saat pengambilan/pengantaran.',
      'Pantau status pesanan Anda di tab "Pesanan Saya" (edit catatan/ubah sebelum diproses, batalkan, atau cetak Nota Digital Siap LPJ). Penjual (PR ke atas) dan Admin/Developer memantau tab "Pesanan Masuk" untuk menandai pembayaran Lunas/Terverifikasi, memperbarui status pengiriman/pengambilan, dan mencetak Nota LPJ.',
      'Penjual/unit usaha dapat memantau saldo bersih dan riwayat mutasi di tab "Dompet Unit". Khusus Admin & Developer: buka tab "Kas & Payout" untuk melihat komisi kas Caruban CORE, atau klik tombol "Pengaturan Pembayaran" di header untuk menambah/mengedit QRIS merchant, daftar Rekening Bank, daftar E-Wallet, status COD/Tunai, aturan komisi (%), dan memeriksa koneksi Xendit/Midtrans.',
    ],
    features: [
      {
        name: 'Katalog Multi-Toko, Varian Harga & Keranjang Promo',
        detail:
          'Menyatukan etalase toko resmi pimpinan lengkap dengan galeri produk, pilihan varian, keranjang per toko, dan dukungan kode promo.',
      },
      {
        name: 'Multi-Metode Pembayaran (QRIS, Transfer Bank, E-Wallet, COD/Tunai & Gateway)',
        detail:
          'Pembeli dapat membayar lewat QRIS, Rekening Bank, E-Wallet, COD, Bayar Tunai saat Ambil, maupun Xendit/Midtrans dengan perlindungan validasi izin yang aman.',
      },
      {
        name: 'Verifikasi Pesanan, Edit/Batal & Nota Digital Siap LPJ',
        detail:
          'Penjual, Admin, dan Developer dapat memverifikasi bukti pembayaran manual (QRIS, Bank, E-Wallet, Tunai), melacak progres pesanan, dan menghasilkan Nota/Kwitansi Digital resmi siap cetak PDF untuk LPJ.',
      },
      {
        name: 'Pengaturan Pembayaran Terpusat (Khusus Admin & Developer)',
        detail:
          'Modal khusus untuk mengatur QRIS merchant, daftar Rekening Bank, daftar E-Wallet, toggle COD/Tunai, instruksi pembayaran, dan aturan komisi Kas Aplikasi.',
      },
      {
        name: 'Integrasi Link Toko Online (Shopee, Tokopedia, TikTok Shop, Lazada, Bukalapak, Blibli & Lainnya)',
        detail:
          'Mendukung tautan toko maupun tautan pendek (shortlink) dari Shopee, Tokopedia, TikTok Shop, Lazada, Bukalapak, Blibli, Instagram, Linktree, serta website toko mandiri. Saat platform membatasi pembacaan otomatis, sistem menyiapkan info dasar dari tautan agar mudah dilengkapi manual, dan pada tab "Web Toko Asli" menampilkan kartu aman dengan tombol buka langsung ke platform terkait.',
      },
      {
        name: 'Dompet Unit & Kas Payout Caruban CORE',
        detail:
          'Menghitung otomatis bagi hasil unit usaha dan kontribusi kas aplikasi dari setiap transaksi terverifikasi beserta riwayat mutasinya.',
      },
    ],
    sections: [
      {
        heading: 'Jika Pilihan QRIS, E-Wallet, Rekening Bank, atau Tunai Belum Muncul / Gagal Checkout',
        points: [
          'Pastikan Admin atau Developer telah mengisi daftar Rekening Bank, akun E-Wallet, payload/nama merchant QRIS, dan mengaktifkan opsi COD/Tunai melalui tombol "Pengaturan Pembayaran" di header Marketplace.',
          'Jika memilih Kurir Lokal (Pesan-Antar), estimasi ongkir toko dan potongan kode promo ongkir (seperti ONGKIRGRATIS) otomatis dihitung sebelum tagihan dibuat. Jika sesi login sempat kedaluwarsa di WebView/PWA, sistem akan menyegarkan token otomatis; bila masih gagal, periksa kelengkapan data pembeli dan muat ulang aplikasi.',
        ],
      },
      {
        heading: 'Tips Memasukkan Link Shopee, Tokopedia, TikTok Shop, & Toko Online Lain',
        points: [
          'Anda dapat menempelkan tautan produk/toko langsung maupun teks bagikan (share text) berisi link pendek; sistem otomatis merapikan tautannya.',
          'Platform besar seperti Shopee, Tokopedia, TikTok Shop, Lazada, Bukalapak, dan Blibli membatasi pengambilan data & penyematan halaman langsung demi keamanan, sehingga info dasar tautan akan diisi otomatis dan tombol "Buka di [Platform]" tersedia pada pratinjau toko.',
        ],
      },
    ],
    tips: 'Setiap transaksi yang sudah lunas langsung memiliki tombol Cetak Nota LPJ di tab Pesanan Saya maupun Pesanan Masuk untuk mempermudah pertanggungjawaban bendahara.',
  },
  {
    id: 'agenda',
    title: 'Buku Agenda & Kalender',
    route: '/agenda',
    category: 'administrasi',
    rolesLabel: 'Lihat: Semua · Tambah Agenda: PR, PK, PAC, PC, Admin',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Manajemen jadwal kegiatan dengan input manual, Penyusun Draf Rundown (AI) 1–7 hari, opsi "Susun Manual Sendiri", editor sesi lengkap (duplikat/geser/urutkan jam/salin WA), ekspor .ICS & Google Calendar, alarm 30 menit, serta QR Presensi dinamis.',
    overview:
      'Pusat penjadwalan kegiatan resmi dari tingkat Ranting hingga Cabang. Setiap agenda yang disimpan langsung menghasilkan identitas acara yang terhubung ke Presensi QR, Buku Notulensi di Ruang Kerja, dan notifikasi broadcast AGENDA_BARU.',
    steps: [
      'Buka menu Agenda (/agenda), lalu gunakan pencarian atau filter kategori (Semua, Kaderisasi, Rapat, PHBI, Konferensi) untuk memantau agenda aktif.',
      'Untuk menambah satu kegiatan tunggal: klik "+ Tambah Manual", isi Judul, Kategori, Tingkatan penyelenggara (PR/PK/PAC/PC), Tanggal, Jam Mulai–Selesai, Venue/Lokasi, dan Deskripsi, lalu klik Simpan Agenda.',
      'Untuk menyusun jadwal acara multi-sesi / multi-hari secara cepat: klik "Susun Draf Rundown (AI)", pilih preset resmi (MAKESTA, LAKMUD, DIKLATAMA, KONFERANCAB, RAKER, PELANTIKAN, HARLAH, atau Kustom), atur wilayah serta durasi 1–7 hari, lalu klik "Susun Draf Rundown (AI)" — atau klik "Susun Manual Sendiri" bila ingin merangkai sesi dari nol tanpa bantuan AI.',
      'Di dalam Editor Rundown, sesuaikan tiap sesi (klik Edit untuk ubah jam/judul/pemateri/lokasi, geser atas-bawah, duplikat atau tambah sesi, klik Urutkan Jam, Salin Teks ke WhatsApp, atau Ekspor .ICS), lalu klik "Simpan Semua" agar seluruh sesi masuk ke kalender agenda & mengirim notifikasi.',
      'Pada setiap kartu agenda yang sudah tayang, klik "QR Dinamis" untuk membuka QR absensi acara, klik "+ Google Calendar" atau ikon Unduh .ICS untuk menyimpan ke kalender pribadi, aktifkan tombol "Ingatkan" untuk alarm 30 menit sebelum acara, atau klik Bagikan.',
    ],
    features: [
      {
        name: 'Penyusun Draf Rundown (AI) & Susun Manual Sendiri',
        detail:
          'Menyusun kerangka rundown kaderisasi 1–7 hari secara otomatis dari preset organisasi maupun mode manual mandiri dari kerangka awal.',
      },
      {
        name: 'Editor Sesi Penuh & Salin WhatsApp',
        detail:
          'Mendukung ubah jam, narasumber, venue, pindah urutan sesi, duplikasi, pengurutan jam otomatis, dan format salin rapi siap tempel ke grup WhatsApp panitia.',
      },
      {
        name: 'Ekspor .ICS & Sinkron Google Calendar',
        detail:
          'Mendukung ekspor per agenda maupun kalender massal ke file .ics serta tautan langsung tambah acara ke Google Calendar.',
      },
      {
        name: 'QR Presensi Dinamis & Notifikasi Otomatis',
        detail:
          'Terhubung langsung ke sistem absensi (/presensi) serta menyiarkan notifikasi agenda baru saat agenda resmi disimpan.',
      },
    ],
    sections: [
      {
        heading: 'Keterhubungan Dengan Ruang Kerja & Presensi',
        points: [
          'Agenda yang tersimpan otomatis muncul pada pilihan dropdown "Agenda Terkait" saat Sekretaris mencatat Notulensi Rapat di Ruang Kerja Kepengurusan.',
          'Tombol "QR Dinamis" pada kartu agenda langsung membuka kode QR absensi yang juga bisa dipindai melalui Global QR Scanner.',
        ],
      },
    ],
    tips: 'Gunakan fitur "Salin WhatsApp" setelah menyempurnakan draf rundown agar panitia dan pemateri langsung mendapatkan rundown terformat rapi.',
    relatedCategories: ['AGENDA'],
  },
  {
    id: 'presensi',
    title: 'Presensi QR & Kehadiran',
    route: '/presensi',
    category: 'administrasi',
    rolesLabel: 'Semua Role (Publik: /presensi/public/:agendaId)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Sistem absensi digital dengan 4 tab terpadu (Pemindai QR, Tamu/Publik, Analitik, Riwayat), scan QR KTA kader maupun QR acara, tautan presensi publik tanpa wajib login, serta ekspor daftar hadir Excel & PDF.',
    overview:
      'Menggantikan buku tamu kertas dengan pencatatan kehadiran real-time per agenda. Panitia cukup memilih agenda dan memilih metode absen lewat kamera meja registrasi atau tautan publik.',
    steps: [
      'Buka menu Presensi QR (/presensi) dan pilih Agenda Kegiatan aktif pada pemilih acara di bagian atas.',
      'Pada tab "Pemindai QR", aktifkan kamera untuk memindai QR Code pada KTA Digital kader di meja registrasi, atau tampilkan QR Acara di proyektor agar peserta memindai dengan HP mereka.',
      'Pada tab "Tamu / Publik", salin atau bagikan URL Publik (/presensi/public/:agendaId) agar peserta tanpa akun maupun tamu undangan (MWCNU, Banom, Sekolah, Kepala Madrasah) dapat melakukan check-in langsung dari browser HP.',
      'Pantau tab "Analitik" untuk melihat statistik tingkat kehadiran, distribusi delegasi/instansi, dan grafik waktu kedatangan secara live.',
      'Buka tab "Riwayat" untuk memeriksa arsip daftar hadir kegiatan terdahulu, membuka halaman Ringkasan Acara (/event-summary/:agendaId), atau klik "Export Excel" / "Cetak PDF" untuk lampiran LPJ panitia.',
    ],
    features: [
      {
        name: '4 Tab Terintegrasi (Scanner, Tamu, Analitik, Riwayat)',
        detail:
          'Memisahkan operasional meja scan panitia, link tamu tanpa login, grafik kehadiran, dan arsip rekap agar tertib saat acara ramai.',
      },
      {
        name: 'Tautan Presensi Publik Tanpa Login',
        detail:
          'Memudahkan peserta baru (seperti peserta Makesta atau tamu undangan umum) mengisi hadir dan tanda tangan digital dari ponsel masing-masing.',
      },
      {
        name: 'Ringkasan Acara & Ekspor Daftar Hadir',
        detail:
          'Mencetak daftar hadir resmi berurutan jam masuk ke Excel (.xlsx) maupun PDF siap lampirkan ke LPJ.',
      },
    ],
    relatedCategories: ['AGENDA'],
  },
  {
    id: 'scan-qr',
    title: 'Pindai QR Cepat (Global Scanner)',
    route: '/presensi',
    category: 'administrasi',
    rolesLabel: 'Semua Role (Tombol Header Atas & Sidebar Kiri)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Pemindai kamera QR serbaguna yang selalu tersedia di header atas dan sidebar kiri untuk memindai QR Presensi Acara, QR KTA Anggota, QR Ayat Al-Qur\'an, dan QR Verifikasi Surat maupun SP Kepengurusan.',
    overview:
      'Global QR Scanner menghilangkan keharusan membuka menu tertentu terlebih dahulu. Dari halaman mana pun Anda berada, cukup tekan tombol Scan QR untuk memindai dan langsung diarahkan ke tujuan yang tepat.',
    steps: [
      'Klik tombol "Scan QR" di pojok kanan atas header atau tombol "Pindai QR" di bagian atas sidebar kiri.',
      'Berikan izin penggunaan kamera browser pada perangkat HP atau laptop Anda saat diminta.',
      'Arahkan kotak bidik ke QR Code yang ingin diperiksa: QR KTA Kader, QR Presensi Agenda, QR Verifikasi Surat Keluar, QR SP Kepengurusan di Ruang Kerja, atau QR Ayat Al-Qur\'an.',
      'Sistem mengenali pola tautan/muatan QR secara otomatis dan langsung membuka halaman validasi surat/SP (/verify), proses check-in presensi, profil anggota, atau surah/ayat tujuan.',
    ],
    features: [
      {
        name: 'Tersedia Di Seluruh Halaman Aplikasi',
        detail:
          'Terpasang permanen di header dan menu samping agar dapat dipakai cepat saat rapat, registrasi acara, maupun pemeriksaan keabsahan SP.',
      },
      {
        name: 'Pengenalan Otomatis Multi-Tipe QR',
        detail:
          'Mendeteksi apakah QR berisi tautan absensi kegiatan, ID KTA anggota, tautan /verify surat & SP kepengurusan, atau rujukan ayat Al-Qur\'an.',
      },
    ],
    relatedCategories: ['AGENDA', 'PERSURATAN'],
  },
  {
    id: 'templates',
    title: 'Template Surat Resmi',
    route: '/templates',
    category: 'administrasi',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR',
    allowedRoles: ADMINISTRATION_ROLES,
    summary:
      'Studio pembuat surat resmi berstandar Pedoman Administrasi Konbes 2024 IPNU-IPPNU dengan tata letak 2 kolom (Wizard 4-Langkah & Pratinjau Langsung Kertas A4/F4), Lampiran Tambahan & Multi-Halaman (6 preset tabel & lanjutan naskah), TTD Digital + Upload TTD transparan, Stempel, Log Audit, Simpan Template Kustom, serta QR Verifikasi.',
    overview:
      'Menu Template Surat (/templates) menggunakan layar kerja dua kolom: sebelah kiri adalah Editor Bertahap 4 Langkah (1. Draf, 2. Kop & No, 3. Isi, 4. TTD) dan sebelah kanan adalah Live Preview berlogo resmi yang menampilkan perubahan secara langsung di kertas standar organisasi lengkap dengan QR Verifikasi keaslian (/verify).',
    steps: [
      'Di bar atas, cek identitas peran Anda (Wewenang Tingkatan) serta tombol bantu seperti "Pedoman IPNU 2024", "Pedoman IPPNU 2024", "Log Audit", "Salin Teks", "Pratinjau", "Unduh PDF", "Cetak", dan "Simpan Template".',
      'Langkah 1 (1. Draf): Pilih jenis organisasi (IPNU, IPPNU, atau Bersama), cari nama/perihal surat, saring kategori (Semua, Rapat, Internal A, Eksternal B, NU & Banom C, Panitia, Berita Acara, atau Favorit), dan filter tingkatan. Klik salah satu template lalu klik "Lanjut: Kop & Nomor" (klik ikon bintang untuk menandai draf favorit Anda).',
      'Langkah 2 (2. Kop & No): Pilih Tingkatan Kop (PC, PAC, PK, PR) sesuai batas wewenang role Anda—atau jika membuka dari Ruang Kerja aktif, kop otomatis terkunci agar konsisten. Pilih Kecamatan / Desa Ranting / Sekolah Komisariat asal, periksa Masa Khidmat otomatis (1 tahun PK/PAR; 2 tahun PC/PAC/PR), pilih Mode Penomoran Umum (A / B / C — tanpa kategori D sesuai Konbes II 2024) atau Kode Indeks Khusus (SP, SM, ST, SE, SRP, SPt, SKt, SPm, SR, SB, dll.), atau aktifkan Mode Panitia (Pan-[ACARA]) dan Tanggal Hijriyah otomatis/manual.',
      'Langkah 3 (3. Isi): Isi Perihal, Lampiran, Penerima/Pihak Terkait, Alamat Tujuan, Hari/Tanggal/Waktu/Tempat Kegiatan, NIA & Jabatan pihak terkait, serta edit paragraf isi surat (placeholder seperti [NOMOR_LENGKAP], [HARI_TANGGAL], [TEMPAT], [NIA], [MASA_KHIDMAT] otomatis terisi di pratinjau).',
      'Menambah Lampiran & Halaman Lebih Dari 1 Lembar (masih di Langkah 3): Pada bagian "Lampiran Tambahan & Multi-Halaman", lihat jenis lampiran yang direkomendasikan sistem untuk template Anda, pilih jenis lembar dari 6 pilihan (Susunan Pengurus/Kepanitiaan, Susunan/Rundown Acara, Daftar Peserta/Delegasi, Rincian Anggaran Biaya/RAB, Daftar Berkas Terlampir, atau Lembar Lanjutan Naskah Surat), lalu klik "Tambah Lembar". Edit kolom/baris tabel atau isi teks lanjutan, aktifkan centang blok TTD di lampiran bila perlu; field Lampiran surat utama otomatis diperbarui (mis. "1 Lembar", "2 Lembar") dan setiap lampiran otomatis menjadi halaman terpisah saat dicetak PDF.',
      'Langkah 4 (4. TTD): Isi Nama & NIA Penandatangan (Ketua & Sekretaris, atau ditambah Ketua & Sekretaris Panitia jika Mode Panitia aktif). Untuk masing-masing penandatangan, pilih "TTD Digital" (menggambar langsung di kanvas sentuh/mouse) ATAU "Upload TTD" (mengunggah foto/gambar TTD yang latar putihnya dibersihkan menjadi transparan otomatis), unggah Stempel Resmi, atur centang "MENGETAHUI," bila dibutuhkan, atau buka "Kirim Notifikasi Status Persuratan" (Disetujui / Revisi / Ditolak).',
      'Akhirnya, klik "Pratinjau" untuk inspeksi penuh atau klik "Unduh PDF" / "Cetak" (diikuti konfirmasi/pencatatan arsip & Log Audit apabila surat siap diterbitkan).',
    ],
    features: [
      {
        name: 'Wizard 4 Langkah & Live Preview Real-Time',
        detail:
          'Memecah pembuatan surat menjadi 4 tahap ringkas (Draf, Kop & No, Isi, TTD) sambil menampilkan hasil jadi kertas di sisi kanan secara instan.',
      },
      {
        name: 'Standar Kertas, Font & Penomoran Konbes 2024',
        detail:
          'Otomatis menyesuaikan ukuran kertas (A4 vs F4), jenis font (Arial 10.5pt untuk IPNU dan Times New Roman 11pt untuk IPPNU/Bersama), kode 7354 (IPNU) & 7455 (IPPNU), klasifikasi A/B/C tanpa D, serta rumus nomor panitia/bersama.',
      },
      {
        name: 'Lampiran Tambahan & Surat Multi-Halaman',
        detail:
          'Mendukung 6 jenis halaman lampiran lengkap dengan editor tabel dinamis (tambah/hapus baris & ubah nama kolom), lembar lanjutan narasi panjang, hitungan jumlah lembar otomatis, serta page-break rapi saat ekspor PDF.',
      },
      {
        name: 'Penjagaan Hierarki & Kunci Kop Workspace',
        detail:
          'Template SP Pengesahan dikunci mutlak hanya untuk PC/Admin/Dev. Jika PAC/PK/PR mencoba memilih SP, penerbitan otomatis diblokir dan tersedia tombol pintas "Alihkan ke SRP". Saat mode Ruang Kerja aktif, kop tingkatan otomatis terkunci.',
      },
      {
        name: 'TTD Digital, Upload TTD Transparan, Stempel & Audit Log',
        detail:
          'Mendukung tanda tangan langsung maupun unggah gambar TTD dengan penghapusan background putih otomatis, stempel PNG/JPG, frasa MENGETAHUI, simpan template kustom, bintang favorit (?open=), notifikasi status, dan Log Audit.',
      },
    ],
    sections: [
      {
        heading: 'Aturan Kertas, Font & Kode Indeks Otomatis (Konbes 2024)',
        points: [
          'Kertas F4/Folio (215 × 330 mm) otomatis dipakai pada surat legalitas/pengesahan seperti SP dan berita acara tertentu, sedangkan surat menyurat standar (Undangan, Tugas, Mandat, SRP, Edaran) menggunakan A4 (210 × 297 mm) sesuai pedoman.',
          'Rumus Penomoran Umum/Khusus IPNU memakai kode organisasi 7354 ([No]/[Tingkat]/[Kode]/[Periodisasi]/7354/[Bulan]/[2-Digit Tahun]), sedangkan PP IPPNU memakai 7455 ([No]/[Tingkat]/[Kode]/7455/[Periodisasi]/[Bulan]/[4-Digit Tahun]).',
          'Klasifikasi D ditiadakan mengacu Pedoman Administrasi Konbes II 2024; keperluan mandat/tugas/pengesahan/edaran dapat memakai tombol "Khusus (SP, SM, ST, SE, SRP, dll.)".',
        ],
      },
      {
        heading: 'Cara Kerja Lampiran Multi-Halaman',
        points: [
          'Setiap lembar lampiran yang ditambahkan di Langkah 3 otomatis memberi label "Lampiran I", "Lampiran II", dst., lengkap dengan header kop/nomor surat induk sehingga tetap sah bila terpisah.',
          'Saat PDF diunduh atau dicetak, surat utama berada di halaman pertama dan masing-masing lampiran dicetak mulai halaman baru dengan format tabel atau paragraf rapi.',
        ],
      },
      {
        heading: 'Pemecahan Kendala Umum',
        points: [
          'Jika tombol "Unduh PDF" berubah merah ("Penerbitan Diblokir"), artinya tingkatan kop yang dipilih belum sesuai wewenang draf tersebut (mis. SP dipilih sebagai PAC/PK/PR)—klik "Alihkan ke SRP" atau ganti ke tingkatan yang berwenang.',
          'Jika Upload TTD terlihat buram, gunakan foto tanda tangan bertinta hitam pekat di kertas HVS putih terang tanpa bayangan gelap.',
        ],
      },
    ],
    tips: 'Tandai template yang paling sering dipakai (seperti Undangan Rapat atau Surat Tugas) dengan ikon Bintang agar dapat dibuka langsung dari daftar Favorit maupun dari Beranda.',
    relatedCategories: ['PERSURATAN'],
  },
  {
    id: 'surat-masuk',
    title: 'Surat Masuk',
    route: '/surat-masuk',
    category: 'administrasi',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR',
    allowedRoles: ADMINISTRATION_ROLES,
    summary:
      'Buku agenda digital surat masuk dengan unggah scan PDF/DOCX/gambar, klasifikasi urgensi, filter Favorit (Bintang) langsung buka, alur disposisi/tinjauan (Diterima/Revisi/Ditolak), dan notifikasi pengirim otomatis.',
    overview:
      'Mengelola seluruh korespondensi masuk dari instansi luar maupun pimpinan tingkatan lain agar setiap surat memiliki berkas scan digital, jejak review yang jelas, dan pengingat tindak lanjut.',
    steps: [
      'Buka menu Surat Masuk (/surat-masuk) dan gunakan kotak pencarian (nomor surat, asal pengirim, perihal) atau filter tab "Semua" / "Favorite" serta tingkat urgensi (Biasa, Segera, Penting).',
      'Untuk mencatat surat baru: klik "+ Catat Surat Masuk", isi Nomor Surat fisik, Tanggal Terima, Asal Pengirim, Perihal, Klasifikasi Urgensi, serta unggah file scan PDF/gambar/DOCX (maks. 5 MB).',
      'Klik ikon Bintang pada surat penting agar masuk filter "Favorite" sekaligus muncul di Beranda; mengklik surat masuk berbintang dari Beranda akan langsung membuka dialog detail surat tersebut (/surat-masuk?open=...).',
      'Klik baris surat untuk membaca ringkasan isi dan membuka modal pratinjau/unduh file lampirannya.',
      'Khusus Admin/Peninjau berwenang: ubah status tinjauan menjadi Diterima, Revisi, atau Ditolak beserta catatan disposisi—sistem otomatis mengirim notifikasi ke pembuat/pengirim surat.',
    ],
    features: [
      {
        name: 'Buku Agenda & Filter Klasifikasi / Favorite',
        detail:
          'Menyaring surat masuk berdasarkan prioritas (Biasa/Segera/Penting), pencarian teks, maupun daftar surat berbintang.',
      },
      {
        name: 'Pratinjau & Simpan Lampiran Scan',
        detail:
          'Menyimpan salinan digital surat masuk (PDF/gambar/DOCX) sehingga dapat ditinjau lintas pengurus tanpa mencari berkas fisik.',
      },
      {
        name: 'Alur Review & Notifikasi Otomatis',
        detail:
          'Perubahan status tinjauan (Diterima/Revisi/Ditolak) disertai catatan disposisi dan langsung memicu pemberitahuan pada akun pengirim.',
      },
    ],
    relatedCategories: ['PERSURATAN'],
  },
  {
    id: 'surat-keluar',
    title: 'Surat Keluar & Verifikasi QR',
    route: '/surat-keluar',
    category: 'administrasi',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR (Verifikasi Publik: /verify)',
    allowedRoles: ADMINISTRATION_ROLES,
    summary:
      'Arsip terpusat seluruh surat keluar resmi dengan penomoran baku, filter Favorit (Bintang) langsung buka, kode QR verifikasi keaslian publik (/verify), cetak ulang PDF, serta Audit Trail lengkap.',
    overview:
      'Menjaga kerapian buku agenda surat keluar sekaligus memberikan jaminan otentikasi digital kepada sekolah, kampus, instansi pemerintah, dan MWCNU/PCNU yang menerima surat IPNU-IPPNU.',
    steps: [
      'Buka menu Surat Keluar (/surat-keluar) untuk melihat daftar surat yang telah diterbitkan atau dicatat beserta nomor surat, tanggal, tujuan, dan perihal.',
      'Gunakan pencarian nomor/perihal/tujuan atau tekan filter "Favorite" untuk menyaring surat yang telah Anda bintangi (mengklik surat keluar berbintang dari Beranda otomatis membuka pratinjau surat tersebut).',
      'Klik tombol "Lihat / Pratinjau" atau "Cetak PDF" untuk memeriksa atau mencetak ulang surat lengkap dengan kop resmi dan stempel/TTD.',
      'Klik ikon "QR Verifikasi" untuk menyalin atau membuka halaman validasi publik (/verify/:id) yang dapat diakses pihak eksternal tanpa perlu login.',
      'Gunakan tombol "Riwayat Audit" (Audit Trail) untuk memeriksa waktu pembuatan, penerbit, serta jejak perubahan surat.',
    ],
    features: [
      {
        name: 'Validasi Keaslian Publik (/verify)',
        detail:
          'Halaman verifikasi terbuka bagi instansi eksternal untuk memeriksa keabsahan nomor surat, perihal, pengirim, dan tanggal terbit lewat scan QR.',
      },
      {
        name: 'Bintang Favorit & Cetak Ulang PDF',
        detail:
          'Menandai arsip surat penting (seperti SP atau surat permohonan prioritas) agar langsung terbuka kapan pun dibutuhkan.',
      },
      {
        name: 'Audit Trail Administrasi',
        detail:
          'Merekam log pembuat dan riwayat aksi pada setiap dokumen surat guna akuntabilitas sekretaris.',
      },
    ],
    relatedCategories: ['PERSURATAN'],
  },
  {
    id: 'core',
    title: 'Modul CORE (Ekosistem PK Menyeluruh)',
    route: '/core',
    category: 'manajemen',
    rolesLabel: 'Kelola/Verifikasi: PC & Admin · Lapor Mandiri: PK · Pantau: PAC',
    allowedRoles: CORE_REPORTING_ROLES,
    summary:
      'Sistem pembinaan dan akreditasi Pimpinan Komisariat (PK) dengan 3 tab kerja (Ekosistem PK, Evaluasi 5 Pilar & Grade A–D, Catatan Bimbingan & RTL) yang tersinkron langsung ke Master PK, Anggota, Visitasi, dan Leaderboard.',
    overview:
      'CORE adalah mesin kendali mutu Departemen PPK untuk memantau kondisi tiap PK (SLTP/SLTA/Ponpes) secara objektif melalui pelaporan mandiri PK yang diverifikasi langsung oleh tim PC/Koorzon.',
    steps: [
      'Buka Modul CORE (/core) dan gunakan 3 tab utama di bagian atas: Kondisi & Ekosistem PK, Evaluasi & Laporan Mandiri, serta Catatan Bimbingan & RTL.',
      'Di tab 1 ("Ekosistem PK"), pantau status kesehatan seluruh lembaga komisariat (sudah SP atau belum, jumlah kader aktif, rating visitasi, dan grade terkini) tersinkron dari Master PK & Data Anggota.',
      'Untuk Pengurus PK: masuk ke tab 2 ("Evaluasi & Laporan Mandiri") atau klik "Ajukan Laporan Mandiri", isi skor 5 Pilar (Legalitas & SP, Kesekretariatan, Kaderisasi, Program Kerja, Pelaporan/Keuangan) beserta kendala lapangan di sekolah/pesantren, lalu kirim ajuan.',
      'Untuk PC, Koorzon & Admin: tinjau ajuan evaluasi PK pada tab 2, lakukan verifikasi nilai sesuai bukti lapangan/visitasi, lalu klik "Simpan & Verifikasi" agar status berubah menjadi Terverifikasi dan mengunci Grade (A, B, C, atau D) di Leaderboard CORE.',
      'Di tab 3 ("Catatan Bimbingan & RTL"), catat kendala utama lembaga (misal: izin kepala sekolah, kekurangan kader kelas X) beserta arahan Rencana Tindak Lanjut (RTL) dan tenggat pendampingan.',
    ],
    features: [
      {
        name: 'Tab 1 — Kondisi & Ekosistem PK Real-Time',
        detail:
          'Memadukan status Master PK, jumlah kader, kepemilikan SP Ruang Kerja, dan hasil visitasi ke dalam satu peta kondisi komisariat.',
      },
      {
        name: 'Tab 2 — Evaluasi 5 Pilar & Akreditasi Grade A–D',
        detail:
          'Alur bertingkat Draft → Diajukan PK → Terverifikasi PC/Admin yang otomatis menghitung bobot skor akhir dan menentukan predikat Grade.',
      },
      {
        name: 'Tab 3 — Catatan Bimbingan & Matriks RTL',
        detail:
          'Rekam jejak pembinaan Koorzon terhadap PK binaan lengkap dengan masalah prioritas dan target penyelesaiannya.',
      },
    ],
    sections: [
      {
        heading: 'Keterkaitan Skor CORE Dengan Visitasi & Leaderboard',
        points: [
          'Nilai akhir CORE hanya resmi masuk ke peringkat utama Leaderboard setelah melewati verifikasi PC/Admin.',
          'Jika membuka Modul CORE saat berada dalam mode Ruang Kerja, hak input verifikasi atau laporan mandiri mengikuti jabatan SP pada Ruang Kerja tersebut.',
        ],
      },
    ],
    tips: 'Pastikan Data Visitasi dan kelengkapan Master PK terisi mutakhir karena keduanya menjadi bahan rujukan silang utama tim evaluator PC.',
    relatedCategories: ['KOORDINASI_ORGANISASI'],
  },
  {
    id: 'core-rules',
    title: 'Tata Aturan CORE (Pedoman PK)',
    route: '/core-rules',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Kitab pedoman resmi 6 bagian Departemen PPK tentang standar pengelolaan Pimpinan Komisariat, bobot penilaian 5 Pilar, prosedur visitasi, matriks kendala & solusi lapangan, reward-punishment, serta tombol Unduh PDF siap cetak.',
    overview:
      'Menjadi acuan aturan baku agar pengurus PK, PAC, Koorzon, dan tim PC menilai dan membina komisariat berdasarkan standar organisasi yang seragam, transparan, dan mudah diunduh sebagai buku saku PDF offline.',
    steps: [
      'Buka Tata Aturan CORE (/core-rules); pada tampilan desktop, Sidebar Kiri otomatis memunculkan Daftar Isi 6 bagian aturan untuk melompat cepat antar pasal.',
      'Klik tombol "Unduh PDF Tata Aturan" di pojok kanan atas bilah navigasi halaman kapan saja untuk menyimpan dokumen PDF lengkap 6 bab (Tata_Aturan_CORE_Ekosistem_PK_2026.pdf) sebagai pedoman rapat atau arsip offline.',
      'Baca Bagian 1 dan 2 guna memahami syarat minimum legalitas SP PK (masa khidmat 1 tahun), standar kesekretariatan, dan bobot masing-masing dari 5 Pilar Akreditasi.',
      'Pelajari Bagian 3 dan 4 sebelum melakukan supervisi lapangan atau ketika menghadapi penolakan kegiatan di sekolah/pesantren melalui Matriks Kendala & Solusi Resmi.',
      'Rujuk Bagian 5 dan 6 untuk melihat pembagian tanggung jawab PK, PAC, Koorzon, dan PC beserta penghargaan bagi PK terbaik atau skema pembinaan khusus.',
    ],
    features: [
      {
        name: 'Unduh PDF Tata Aturan CORE Lengkap',
        detail:
          'Menghasilkan file PDF resmi berisi 6 bab pedoman, 25 indikator 5 Pilar CORE, matriks kendala-solusi, pembagian peran, hingga reward-sanksi dengan penomoran halaman otomatis seperti Manual Book Panduan.',
      },
      {
        name: 'Daftar Isi Otomatis Pada Sidebar Kiri',
        detail:
          'Memunculkan pintasan langsung ke 6 bab pedoman ketika Anda berada di halaman /core-rules tanpa menggulir panjang.',
      },
      {
        name: 'Matriks Kendala & Solusi Baku Lapangan',
        detail:
          'Memberikan langkah taktis menghadapi tantangan di sekolah negeri, swasta, madrasah, maupun pondok pesantren.',
      },
    ],
  },
  {
    id: 'leaderboard',
    title: 'Leaderboard CORE (PK & Zona)',
    route: '/leaderboard',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Papan peringkat performa Pimpinan Komisariat (PK) dan rata-rata capaian Zona Koorzon berdasarkan skor terverifikasi Modul CORE & Visitasi, mode urut Terbaik vs Prioritas Binaan, serta tab Poin Kader khusus Admin.',
    overview:
      'Mendorong semangat berorganisasi antarkomisariat dan zona sekaligus membantu pimpinan mengidentifikasi wilayah yang sudah unggul dan lembaga yang perlu diprioritaskan turun pendampingan.',
    steps: [
      'Buka Leaderboard CORE (/leaderboard) untuk menyaksikan podium 3 besar PK terbaik beserta daftar peringkat menyeluruh di bawahnya.',
      'Gunakan filter Zona Koorzon dan Banom (Semua, IPNU, IPPNU) untuk membandingkan kinerja antarkomisariat di satu wilayah tertentu.',
      'Ubah pengurutan menjadi "Prioritas Binaan" apabila Koorzon/PAC ingin langsung melihat daftar PK dengan skor terendah yang butuh supervisi cepat.',
      'Beralih ke tab Peringkat Zona untuk membandingkan rata-rata skor kolektif antar Zona 1–7, atau tab Poin Kader (khusus Admin) untuk meninjau peringkat keaktifan individu kader.',
    ],
    features: [
      {
        name: 'Peringkat PK & Rata-Rata Zona Real-Time',
        detail:
          'Terupdate otomatis setiap kali evaluator PC/Admin memverifikasi penilaian di Modul CORE atau menginput Data Visitasi.',
      },
      {
        name: 'Mode Urut Terbaik vs Prioritas Binaan',
        detail:
          'Membalik perspektif papan peringkat untuk mencari komisariat peraih penghargaan maupun target pendampingan darurat.',
      },
      {
        name: 'Tab Poin Keaktifan Kader (Khusus Admin)',
        detail:
          'Memantau akumulasi poin keaktifan pembelajaran kaderisasi dan kontribusi kader secara internal.',
      },
    ],
  },
  {
    id: 'ruang-kerja',
    title: 'Ruang Kerja Kepengurusan (Workspace SP)',
    route: '/ruang-kerja',
    category: 'manajemen',
    rolesLabel: 'Pengurus SP Aktif · Terbitkan SP: Admin, Dev, Sekretaris PC',
    allowedRoles: PIMPINAN_DIRECTORY_ROLES,
    summary:
      'Ruang kerja organisasi berbasis SP Kepengurusan untuk PC, PAC, PK, PR, dan PAR dengan 9 modul kerja lengkap: Profil & Koneksi Master PK + QR SP, Struktur & Reshuffle/PAW, Data Kepengurusan & Anggota (Dual-NIA vs Pelindung non-NIA), Log Kebijakan, Program Kerja, Kokpit Koorzon (khusus Koorzon/Admin/Dev), Kesekretariatan & Buku Notulensi Rapat, Kebendaharaan, serta Kompilasi LPJ Otomatis.',
    overview:
      'Setiap kepengurusan yang SP-nya telah diterbitkan dan diaktifkan bekerja di dalam Ruang Kerja khusus yang terpisah dari akun pribadi melalui Workspace Switcher. Seluruh masa khidmat, hitung mundur SP, kop surat, susunan pengurus QR SP, notulensi rapat, kas, hingga LPJ dikelola secara terintegrasi di 9 modul tab vertikal/menu.',
    steps: [
      'Aktivasi & Penerbitan SP Baru (khusus Admin, Developer, atau Sekretaris/Sekjen PC): klik "Terbitkan & Unggah SP Kepengurusan", pilih Banom (IPNU/IPPNU), Tingkatan (PC, PAC, PK, PR, atau PAR), Nama Lembaga/Wilayah, Nomor SP, Tanggal Mulai SP (Tanggal Berakhir dihitung otomatis: +1 tahun untuk PK/PAR dan +2 tahun untuk PC/PAC/PR), lalu unggah file PDF SP asli (wajib PDF SP tervalidasi—bukan sertifikat, gambar, atau dokumen non-SP) serta tempel daftar "Jabatan : Nama" agar akun dan NIA kader langsung tertaut.',
      'Masuk & Beralih Ruang Kerja: gunakan pemilih "Workspace Switcher" di bar atas atau sidebar untuk berpindah dari "Akun Personal" ke "Ruang Kerja Pimpinan" mana pun di mana akun Anda tercatat pada SP aktif.',
      '1. Tab Profil & Legalitas: pantau Hitung Mundur Masa Khidmat SP yang akurat (mis. PK/PAR 1 tahun), klik QR SP Kepengurusan untuk menyalin/mengunduh QR yang menampilkan data & PDF SP saat dipindai (/verify), unggah/ganti PDF SP resmi bila belum ada, dan khusus Ruang Kerja PK lihat panel "Koneksi Database Master PK & Kelengkapan Data" (% skor kelengkapan, daftar item yang masih kurang, serta tombol Sinkronkan Master PK ↔ Ruang Kerja).',
      '2. Tab Struktur & Reshuffle / PAW: kelola daftar Pengurus Harian, Departemen, Badan (CBP/KPP), Lembaga, serta Pelindung/Pembina. Gunakan fitur Reshuffle/PAW untuk mengganti personalia tanpa menghapus riwayat kerja pengurus sebelumnya (sk_version naik otomatis), dan klik tombol "Sinkronkan Susunan ke QR Code SP" agar pemindai QR menampilkan susunan terbaru.',
      '3. Tab Data Kepengurusan & Anggota: lihat seluruh personalia SP dan direktori kader terkait dengan pemisahan jelas antara Kader (menampilkan Dual-NIA: NIA Kab. Cirebon otomatis Caruban Core dan NIA Pusat opsional) serta unsur Pelindung (Kepala Sekolah / Pihak Pesantren / MWCNU tanpa kolom NIA IPNU/IPPNU), lengkap dengan ekspor Excel.',
      '4 & 5. Tab Log Kebijakan Pimpinan & Program Kerja: catat ketetapan rapat resmi (Rapat Harian, Pleno, Rapim, Raker, Konferensi) di Log Kebijakan serta kelola daftar proker, anggaran, progres realisasi, dan bukti foto di Program Kerja.',
      '6. Tab Kokpit Koorzon & Wilayah (hanya muncul untuk akun Koordinator Zona, Admin, dan Developer): pantau radar pembinaan komisariat/ranting per zona, agenda turun lapangan, dan capaian kelengkapan wilayah.',
      '7. Tab Kesekretariatan (Sekretaris): kelola dua sub-tab penting—(a) "Persuratan" untuk membuka Generator Template Surat dengan Kop & Tingkatan Terkunci sesuai Ruang Kerja serta pantau surat masuk/keluar, dan (b) "Buku Notulensi Rapat & Diskusi" untuk mencatat notulensi setiap rapat/diskusi lengkap dengan jenis rapat, pimpinan rapat, notulis, tautan Agenda terkait, daftar peserta hadir dari roster SP, pembahasan, poin keputusan, tabel Rencana Tindak Lanjut (RTL) ber-PIC & tenggat, status (Draft/Final), tombol Salin Ringkasan WhatsApp, dan Unduh PDF Notulensi resmi.',
      '8 & 9. Tab Kebendaharaan & Kas serta Kompilasi LPJ Otomatis: catat transaksi pemasukan/pengeluaran & saldo kas (Bendahara), lalu pada akhir masa khidmat kompilasi seluruh data profil, SP, arsip PAW, kebijakan, proker, surat, notulensi, dan kas menjadi draf LPJ terstruktur.',
    ],
    features: [
      {
        name: 'Validasi Ketat Upload PDF SP Kepengurusan',
        detail:
          'Menolak file yang bukan PDF asli (pengecekan magic bytes), file PDF kosong/rusak/terkunci password, dokumen > 45 halaman, serta file bernama atau berisi sertifikat, piagam, KTP, atau kwitansi.',
      },
      {
        name: 'QR Code Verifikasi SP & Hitung Mundur Akurat',
        detail:
          'QR Code pada Profil & Legalitas membuka halaman verifikasi SP (/verify?workspace=...&sk=...) yang menampilkan identitas kepengurusan, salinan susunan pengurus, dan tombol baca/unduh PDF SP asli. Hitung mundur SP mematuhi batas 1 tahun untuk PK/PAR dan 2 tahun untuk PC/PAC/PR.',
      },
      {
        name: 'Sinkronisasi 2 Arah Master PK & Skor Kelengkapan',
        detail:
          'Untuk Ruang Kerja tingkat PK, tab Profil & Legalitas terhubung langsung ke Master PK dengan tombol sinkronisasi otomatis serta indikator persentase dan item yang belum lengkap.',
      },
      {
        name: 'Dual-NIA Kader vs Data Pelindung Non-NIA',
        detail:
          'Memisahkan data Pelindung (Kepala Sekolah/Kyai/Pihak Sekolah atau Pesantren) tanpa mewajibkan NIA IPNU-IPPNU, sementara pengurus kader menampilkan NIA Kabupaten Cirebon dan NIA Pusat.',
      },
      {
        name: 'Buku Notulensi Rapat & Diskusi (Sub-Tab Sekretaris)',
        detail:
          'Mencatat seluruh pembahasan rapat BPH, Pleno, Panitia, hingga Koordinasi Zona, memilih peserta hadir langsung dari roster SP, menyimpan RTL ber-tenggat, menyalin ringkasan WhatsApp satu klik, dan mencetak PDF Notulensi.',
      },
      {
        name: 'Kokpit Koorzon Eksklusif & Moderasi Pengurus',
        detail:
          'Hanya akun Koorzon, Admin, dan Developer yang dapat melihat tab Kokpit Koorzon & Wilayah. Pengajuan perubahan dari ruang kerja masuk ke alur moderasi yang rapi bila diperlukan.',
      },
    ],
    sections: [
      {
        heading: 'Panduan Peran Jabatan Di Dalam Ruang Kerja',
        points: [
          'Ketua (VALIDATOR_KETUA): meninjau seluruh modul, memvalidasi kebijakan, proker, persuratan, notulensi, dan laporan LPJ.',
          'Sekretaris (SEKRETARIS_ADMIN): mengelola Surat dengan kop terkunci, menulis & memfinalisasi Buku Notulensi Rapat, memperbarui Profil & Upload SP, serta mengatur Log Kebijakan.',
          'Bendahara (BENDAHARA_KEUANGAN): mengelola Kebendaharaan, kas masuk/keluar, dan laporan realisasi anggaran.',
          'Departemen / Lembaga / Anggota SP: mengusulkan program kerja bidang, mengikuti rapat, melihat notulensi, dan memantau progres kompilasi LPJ.',
        ],
      },
      {
        heading: 'Jika Hitung Mundur SP PK Terlihat 2 Tahun Pada Data Lama',
        points: [
          'Buka tab Profil & Legalitas pada Ruang Kerja PK/PAR tersebut, lalu klik tombol sinkronisasi / koreksi tanggal baku masa khidmat 1 tahun agar hitung mundur langsung akurat sesuai pedoman organisasi.',
        ],
      },
    ],
    tips: 'Setiap selesai melaksanakan rapat BPH, Pleno, atau diskusi panitia, langsung catat di sub-tab "Buku Notulensi" dalam menu Kesekretariatan lalu bagikan ringkasannya lewat tombol "Salin WA" agar seluruh pengurus memiliki pegangan keputusan yang sama.',
    relatedCategories: ['KOORDINASI_ORGANISASI', 'PERSURATAN', 'DATABASE'],
  },
  {
    id: 'database-pimpinan',
    title: 'Database Pimpinan',
    route: '/database-pimpinan',
    category: 'manajemen',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR, Pengurus',
    allowedRoles: PIMPINAN_DIRECTORY_ROLES,
    summary:
      'Direktori struktur fungsionaris dan pengurus aktif tingkat PC, PAC, PK, dan PR se-Kabupaten Cirebon lengkap dengan masa khidmat, jabatan, keterhubungan SP Ruang Kerja, serta kontak terenkripsi.',
    overview:
      'Memudahkan koordinasi struktural lintas tingkatan pimpinan sehingga sekretaris, panitia, maupun tim Koorzon dapat langsung menemukan kontak resmi Ketua atau Sekretaris di wilayah tujuan.',
    steps: [
      'Buka Database Pimpinan (/database-pimpinan) menggunakan akun berstatus Pengurus ke atas.',
      'Gunakan kolom pencarian (nama pengurus, lembaga/desa/kecamatan, jabatan) serta filter Banom (IPNU/IPPNU), Tingkatan (PC/PAC/PK/PR), dan status Masa Khidmat.',
      'Klik kartu pimpinan untuk melihat rincian jabatan, periode masa khidmat, serta nomor kontak WhatsApp terenkripsi yang didekripsi otomatis pada sesi berwenang.',
      'Khusus Admin/Developer: tambah, perbarui, atau sinkronkan data pimpinan hasil konferensi, rapat anggota, maupun hasil sinkronisasi dari Master PK dan Ruang Kerja.',
    ],
    features: [
      {
        name: 'Direktori Pengurus Lintas Tingkatan',
        detail:
          'Menyatukan daftar fungsionaris dari Pimpinan Cabang, Anak Cabang, Komisariat, hingga Ranting di Kabupaten Cirebon.',
      },
      {
        name: 'Filter Jabatan, Banom & Masa Khidmat',
        detail:
          'Memastikan komunikasi diarahkan kepada pimpinan yang masa khidmatnya masih aktif berjalan.',
      },
      {
        name: 'Keamanan Enkripsi AES-256',
        detail:
          'Melindungi data kontak pribadi pimpinan di database agar tidak terbuka ke pihak yang tidak berhak.',
      },
    ],
    relatedCategories: ['DATABASE', 'KOORDINASI_ORGANISASI'],
  },
  {
    id: 'profil-pengguna',
    title: 'Profil Pengguna & Identitas PC/PAC/PK/PR',
    route: '/profile',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Halaman identitas pribadi kader: KTA Digital & QR Code presensi, identitas Banom & Tingkatan terkunci, penautan NIA otomatis, foto profil, kalender kontribusi, login biometrik perangkat, serta instalasi PWA.',
    overview:
      'Menjadi pusat identitas akun selama menggunakan Caruban Core sekaligus jembatan sinkronisasi antara akun login, KTA Digital pada Data Anggota, serta jabatan pada Ruang Kerja SP.',
    steps: [
      'Buka Profil Pengguna (/profile) melalui foto avatar di pojok kanan atas atau menu Manajemen & Akun di sidebar.',
      'Periksa nama lengkap, Role RBAC aktif, Banom (IPNU/IPPNU), Tingkatan (PC/PAC/PK/PR), dan Asal Pimpinan Anda.',
      'Jika KTA Digital belum tampil padahal Anda sudah terdata di Data Anggota, masukkan NIA Anda pada kolom "Tautkan NIA" lalu klik Hubungkan agar KTA Digital dan QR Code presensi langsung muncul.',
      'Klik "Perbesar QR" atau "Unduh KTA" untuk menyimpan kartu identitas kader Anda ke galeri perangkat.',
      'Perbarui foto profil, nomor WhatsApp, alamat, atau minat bakat lalu klik "Simpan Perubahan" (identitas Banom, Tingkatan & Asal Pimpinan terkunci setelah pengisian awal dan hanya dapat diubah oleh Admin).',
      'Aktifkan keamanan Login Biometrik (Sidik Jari / Face ID melalui WebAuthn) dan lihat panduan pasang aplikasi (PWA) ke layar utama HP/Desktop.',
    ],
    features: [
      {
        name: 'KTA Digital & Penautan NIA Otomatis',
        detail:
          'Menarik data resmi dari koleksi anggota berdasarkan NIA tertaut dan menyajikan QR Code check-in kegiatan.',
      },
      {
        name: 'Kunci Integritas Asal Pimpinan',
        detail:
          'Mencegah akun mengubah asal PC/PAC/PK/PR atau Banom sembarangan setelah mendaftar; penyesuaian resmi dilakukan melalui verifikasi Admin.',
      },
      {
        name: 'Login Biometrik (WebAuthn) & Instalasi PWA',
        detail:
          'Memungkinkan masuk cepat menggunakan sensor sidik jari/wajah perangkat serta memasang aplikasi Caruban Core sebagai ikon mandiri di layar utama.',
      },
      {
        name: 'Kalender Kontribusi Kader',
        detail:
          'Menampilkan visualisasi jejak keaktifan presensi, postingan, dan kaderisasi akun Anda.',
      },
    ],
  },
  {
    id: 'pengaturan-notifikasi',
    title: 'Pengaturan & Pemberitahuan',
    route: '/pengaturan',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Pusat preferensi antarmuka (Mode Terang/Gelap/Sistem), pilihan latar belakang seluruh halaman (Foto Pendiri NU, Motif Logo IPNU–IPPNU, atau Polos), Waktu Tenang notifikasi, manajer pengingat lokal, serta izin push browser.',
    overview:
      'Memungkinkan setiap pengguna menyesuaikan kenyamanan visual Caruban Core di siang maupun malam hari sekaligus mengatur kapan notifikasi pengingat deadline/visitasi boleh berbunyi.',
    steps: [
      'Buka menu Pengaturan (/pengaturan) dari bagian bawah sidebar kiri.',
      'Pilih Mode Tema tampilan (Terang, Gelap, atau Ikuti Pengaturan Sistem) serta Gaya Latar Belakang seluruh menu (Foto Muassis/Pendiri NU, Motif Logo IPNU–IPPNU, atau Polos Minimalis).',
      'Aktifkan izin Notifikasi Browser bila belum menyala, serta atur Jam Waktu Tenang (Quiet Hours) agar notifikasi tidak mengganggu pada jam istirahat.',
      'Tambahkan pengingat tugas lokal (misalnya batas kirim LPJ, deadline revisi surat, atau jadwal visitasi sekolah) pada daftar Pengingat Terjadwal agar aplikasi mengingatkan tepat waktu.',
    ],
    features: [
      {
        name: 'Kustomisasi Tema & Latar Seluruh Menu',
        detail:
          'Mengganti tema Terang/Gelap serta memilih backdrop heritage NU atau tampilan polos di seluruh halaman aplikasi.',
      },
      {
        name: 'Waktu Tenang & Kontrol Izin Notifikasi',
        detail:
          'Menguji notifikasi perangkat dan menunda bunyi pengingat selama rentang jam tenang pilihan pengguna.',
      },
      {
        name: 'Manajer Pengingat Jadwal Lokal',
        detail:
          'Mencatat tenggat waktu administrasi atau jadwal turun lapangan yang memicu toast dan notifikasi browser.',
      },
    ],
    relatedCategories: ['AGENDA', 'PERSURATAN', 'DATABASE', 'KOORDINASI_ORGANISASI'],
  },
  {
    id: 'panduan',
    title: 'Panduan Penggunaan (Auto-Sync)',
    route: '/panduan',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary:
      'Manual book hidup yang tersinkron otomatis dengan sistem APK: membaca versi build & rute modul aktif aplikasi, alur Login & Daftar, peta hak akses per role, panduan detail seluruh menu, standar pengisian formulir, FAQ, Pembaruan Otomatis real-time, serta ekspor PDF Manual Book terbaru.',
    overview:
      'Dokumentasi ini terhubung ganda dengan sistem APK: secara otomatis memperbarui edisi build & mendeteksi daftar rute/menu aktif setiap kali aplikasi diperbarui, serta menarik pengumuman/agenda Firestore secara real-time ke tab Pembaruan Otomatis, kartu menu terkait, dan PDF Manual Book.',
    steps: [
      'Periksa bilah "Auto-Sync Sistem & APK" di bagian atas halaman (/panduan) untuk melihat edisi rilis aplikasi aktif, jumlah modul & rute yang terpantau, serta waktu sinkronisasi live terakhir.',
      'Gunakan kolom pencarian di bagian atas untuk mencari menu, istilah teknis (misal: "cerpen", "kutip", "notulensi", "lampiran", "sertifikat", "qris", "linktree", "7354"), role, formulir, atau FAQ.',
      'Telusuri 6 tab utama: Login & Daftar, Role & Hak Akses, Semua Menu (dilengkapi Daftar Isi Cepat & filter Kategori serta Filter Role Masuk), Panduan Form, Pembaruan Otomatis, dan Bantuan (FAQ).',
      'Pada tab "Semua Menu", beralih antara Mode Detail Penuh dan Mode Ringkas sesuai kebutuhan; apabila sistem APK menambah rute baru, modul tersebut otomatis terdeteksi di daftar menu Panduan.',
      'Klik tombol "Unduh PDF Manual Book" di pojok kanan atas kapan saja untuk mengekspor keseluruhan buku panduan edisi build terbaru beserta ringkasan pembaruan sistem aktif dalam format PDF offline.',
    ],
    features: [
      {
        name: 'Auto-Sync Sistem, Rute Aktif & Versi Build APK',
        detail:
          'Menarik tanggal edisi build, tanda tangan versi aplikasi, serta memindai daftar rute aktif router setiap APK dibangun ulang sehingga modul baru otomatis tercatat di Panduan dan PDF.',
      },
      {
        name: 'Auto-Sync Pemberitahuan Live & Siaran Admin',
        detail:
          'Menyinkronkan notifikasi sistem secara real-time ke tab Pembaruan Otomatis, menandai kartu menu yang terdampak, dan menyediakan form siaran admin ke seluruh menu aktif.',
      },
      {
        name: 'Panduan Detail Semua Menu + Daftar Isi Cepat',
        detail:
          'Setiap modul dijabarkan terstruktur mulai dari langkah penggunaan, fungsi fitur, aturan validasi teknis, hingga solusi kendala.',
      },
      {
        name: 'Generator Buku Manual PDF Lengkap Terbaru',
        detail:
          'Menyusun Login, Role, Seluruh Modul Aktif, Standar Formulir, FAQ, serta Ringkasan Pembaruan Sistem ke dalam satu berkas PDF berstempel edisi build terbaru.',
      },
    ],
    relatedCategories: ['AGENDA', 'PERSURATAN', 'DATABASE', 'KOORDINASI_ORGANISASI'],
  },
  {
    id: 'admin-users',
    title: 'Admin, Hak Akses & Security Check',
    route: '/admin/users',
    category: 'manajemen',
    rolesLabel: 'Khusus Admin & Developer',
    allowedRoles: ADMIN_ONLY_ROLES,
    summary:
      'Pusat kendali super-admin dengan 3 tab utama: Manajemen User & RBAC (verifikasi asal PC/PAC/PK/PR, penyamaan role, izin granular, serta konsolidasi 1 email = 1 akun), Security Health Check (monitor WAF Anti-DDoS, Deep Audit AES-256, serta Konfigurasi & Uji Kirim Email SMTP/Relay), dan Antrean Moderasi Ruang Kerja.',
    overview:
      'Digunakan khusus oleh Admin dan Developer untuk memastikan setiap email hanya memiliki satu akun utama yang valid, hanya pengguna terverifikasi yang memperoleh role struktural resmi, pengajuan Master PK ditindak rapi, serta konfigurasi Email SMTP dan pertahanan WAF sistem berjalan optimal.',
    steps: [
      'Buka panel Admin & Hak Akses (/admin/users) dari bagian paling bawah menu Manajemen & Core.',
      'Pada tab 1 ("Manajemen User & RBAC"), periksa banner deteksi akun duplikat jika ada email yang tercatat lebih dari satu dokumen—klik "Satukan Jadi 1 Akun" atau "Satukan Semua" untuk menggabungkan data profil, poin, serta tautan NIA ke satu akun utama dan menghapus dokumen berlebih sesuai kebijakan 1 email = 1 akun.',
      'Saring daftar pengguna berdasarkan Banom (IPNU/IPPNU), Role/Tingkatan, atau pencarian teks, lalu klik "Kelola Izin" untuk memverifikasi asal PC/PAC/PK/PR, menyamakan Role RBAC resminya, atau menautkan akun ke Data Anggota.',
      'Buka tab 2 ("Security Health Check") untuk memantau mode pertahanan WAF Anti-DDoS (Normal/High Alert/Under Attack), melakukan Reset Counter / membuka blokir IP, menjalankan "Deep Audit" enkripsi AES-256, serta memeriksa bagian "Konfigurasi & Uji Kirim Email (SMTP)" (klik verifikasi koneksi server dan kirim email uji coba ke alamat tujuan).',
      'Buka tab 3 ("Antrean Moderasi") untuk memeriksa, menyetujui, atau menolak pengajuan tambah/ubah data Master PK yang dikirim oleh pengurus dari dalam mode Ruang Kerja, serta meninjau log audit ruang kerja yang bersifat immutable.',
    ],
    features: [
      {
        name: 'Tab 1 — RBAC, Asal Wilayah & Konsolidasi 1 Email = 1 Akun',
        detail:
          'Menjamin setiap alamat email hanya terikat pada satu akun tunggal aktif sekaligus menyediakan kontrol role dan izin granular per modul.',
      },
      {
        name: 'Tab 2 — Monitor WAF Anti-DDoS, Deep Audit & Uji Email SMTP/Relay',
        detail:
          'Mendeteksi anomali brute-force/DDoS, mereset counter/unblock IP, mengaudit enkripsi AES-256 Firestore, serta memverifikasi status SMTP server atau Relay Resend/Brevo beserta tombol kirim email uji tanpa mengekspos kredensial di browser.',
      },
      {
        name: 'Tab 3 — Antrean Moderasi & Audit Log Ruang Kerja',
        detail:
          'Memeriksa usulan perubahan Master PK yang berasal dari Ruang Kerja PK/PAC sebelum resmi masuk ke database induk.',
      },
    ],
    sections: [
      {
        heading: 'Prinsip Keamanan Verifikasi Akun & Email SMTP',
        points: [
          'Setiap akun baru dimulai dengan role dasar hingga Admin memverifikasi asal PC/PAC/PK/PR; satu email hanya diperbolehkan mewakili satu akun pengguna.',
          'Kredensial SMTP (host, port, user, sandi) dan API key Relay Email (Resend/Brevo) disimpan eksklusif di environment secret server dan diuji melalui tombol Verifikasi & Uji Kirim pada Security Health Check.',
        ],
      },
    ],
    relatedCategories: ['DATABASE', 'KOORDINASI_ORGANISASI'],
  },
];

export const FORM_GUIDES: FormGuideItem[] = [
  {
    title: 'Formulir Tulis Karya Pustaka & Mimbar Pelajar (/)',
    route: '/',
    description:
      'Digunakan seluruh kader dan pimpinan di Beranda untuk menerbitkan cerpen, puisi, pantun, artikel, esai, resensi, tanggapan, laporan kegiatan, maupun pengumuman resmi.',
    fields: [
      {
        name: 'Kategori & Jenis/Macam Karya',
        instruction:
          'Pilih salah satu dari 9 kategori (Cerpen, Puisi, Pantun, Artikel, Esai, Resensi, Tanggapan, Kegiatan, Informasi). Jika memilih Cerpen atau Puisi, tentukan sub-genre-nya (mis. Pesantren & Santri, Fiksi Mini, Puisi Religi, Akrostik, Haiku).',
      },
      {
        name: 'Judul, Naskah, Tambah Utas & Kutip',
        instruction:
          'Isi judul karya agar rapi di indeks Pustaka, tuliskan naskah utama, klik "Tambah Utas" bila karya berseri/multi-paragraf, atau gunakan tombol "Kutip" dari karya kader lain untuk menyertakan rujukan sitasi.',
      },
      {
        name: 'Topik Tagar, Ilustrasi, Pratinjau & Jadwalkan',
        instruction:
          'Tambahkan #topik (mis. #SantriCirebon #Aswaja), unggah foto "Ilustrasi" terkompresi bila diperlukan, periksa tampilan lewat "Pratinjau", lalu klik "Terbitkan" (Admin/Developer dapat menentukan waktu tayang terjadwal).',
      },
    ],
  },
  {
    title: 'Formulir Pendaftaran Akun (/login)',
    route: '/login',
    description:
      'Digunakan kader atau pengurus baru saat membuat akun agar asal kepemimpinannya langsung tercatat.',
    fields: [
      {
        name: 'Nama Lengkap & No. WhatsApp',
        instruction: 'Isi nama lengkap resmi sesuai KTP/KTA dan nomor WA aktif (9–15 digit angka).',
      },
      {
        name: 'Email Unik & Kata Sandi Kuat',
        instruction:
          'Gunakan email aktif yang belum dipakai akun lain (kebijakan 1 email = 1 akun) serta kata sandi minimal 8 karakter dengan kombinasi huruf besar, angka, dan karakter khusus.',
      },
      {
        name: 'Banom (IPNU / IPPNU)',
        instruction: 'Pilih IPNU atau IPPNU sesuai ikatan kepengurusan Anda.',
      },
      {
        name: 'Tingkatan & Asal Pimpinan',
        instruction:
          'Pilih PC, PAC (pilih kecamatan), PK (pilih kecamatan & filter SLTP/SLTA Negeri/Swasta), atau PR (pilih kecamatan & desa ranting se-Kab. Cirebon).',
      },
      {
        name: 'Verifikasi NIA (Opsional)',
        instruction:
          'Centang "Sudah mengisi database anggota" lalu masukkan NIA bila data Anda sudah diinput oleh admin agar KTA langsung tertaut.',
      },
    ],
  },
  {
    title: 'Formulir Data Anggota & Upload Sertifikat Pengkaderan (/anggota)',
    route: '/anggota',
    description:
      'Standar pengisian profil individu kader, Dual-NIA, serta unggah bukti sertifikat pengkaderan per jenjang.',
    fields: [
      {
        name: 'Dual-NIA (NIA Kab. Cirebon & NIA Pusat)',
        instruction:
          'Isi NIA Cabang (otomatis dibuat/diatur Caruban Core untuk Kab. Cirebon) serta isi NIA Pusat apabila kader sudah memiliki nomor registrasi dari PP IPNU/IPPNU.',
      },
      {
        name: 'Riwayat Pengkaderan & Bukti Sertifikat',
        instruction:
          'Untuk setiap jenjang yang diikuti (Makesta, Lakmud, Lakut, Laknas), unggah file sertifikat berformat PDF (1–4 halaman, maks 10MB) atau gambar JPEG/PNG/WEBP beresolusi jelas. File non-sertifikat seperti SP, KTP, atau berbeda jenjang otomatis ditolak oleh validator sistem.',
      },
    ],
  },
  {
    title: 'Formulir Master PK, Unggah SP & Sinkronisasi Ruang Kerja (/master-pk & /pk-management)',
    route: '/master-pk',
    description:
      'Menjaga kelengkapan data sekolah/madrasah/pesantren, berkas SP & pratinjaunya, struktur kepengurusan bebas konsideran, serta sambungan dua arah ke Ruang Kerja PK.',
    fields: [
      {
        name: 'Identitas Komisariat, Pembina & Kontak',
        instruction:
          'Lengkapi Nama Lembaga, Jenjang (SLTP/SLTA/Ponpes), Kecamatan, Zona Koorzon, Nama Pembina/Kepala Sekolah, Nama Sekretaris PK, dan Email Komisariat agar Skor Kelengkapan mencapai 100%.',
      },
      {
        name: 'Berkas Surat Pengesahan (SP) & Pratinjau SP',
        instruction:
          'Unggah file SP Kepengurusan (PDF, DOCX/DOC, atau gambar scan maks 15 MB) lalu pastikan file terbuka rapi saat menekan tombol "Pratinjau SP".',
      },
      {
        name: 'Susunan Pengurus & Tautan Ruang Kerja',
        instruction:
          'Masukkan atau sinkronkan susunan kepengurusan saja tanpa menyertakan teks konsideran (Menimbang/Mengingat/Mengetahui), pastikan koordinat peta valid, lalu gunakan tombol Sinkronkan untuk menyamakan data Master PK ↔ Ruang Kerja.',
      },
    ],
  },
  {
    title: 'Formulir Template Surat, Lampiran Multi-Halaman & Upload TTD (/templates)',
    route: '/templates',
    description:
      'Digunakan pengurus berwenang (PR ke atas) dan Admin untuk membuat surat resmi satu atau multi-halaman siap cetak PDF.',
    fields: [
      {
        name: 'Langkah 1 & 2 — Draf, Kop & Penomoran Konbes 2024',
        instruction:
          'Pilih Banom (IPNU/IPPNU/BERSAMA) dan Tingkatan Kop (SP mutlak khusus PC/Admin), lalu pilih Mode Umum (A/B/C tanpa D) atau Mode Khusus (SP/SM/ST/SE/SRP/dll.) atau aktifkan Mode Panitia.',
      },
      {
        name: 'Langkah 3 — Isi Surat & Tambah Lembar Lampiran',
        instruction:
          'Lengkapi Perihal, Tujuan, Kegiatan, dan Naskah. Untuk surat > 1 halaman atau yang butuh tabel (Susunan Pengurus, Rundown, Daftar Peserta, RAB, Daftar Berkas, atau Lembar Lanjutan Naskah), klik Tambah Lembar pada bagian Lampiran Tambahan.',
      },
      {
        name: 'Langkah 4 — Penandatangan, TTD Digital/Upload & Stempel',
        instruction:
          'Isi Nama & NIA Ketua/Sekretaris, gambar di kanvas TTD Digital atau klik Upload TTD (latar putih dibersihkan otomatis), lalu unggah Stempel resmi.',
      },
    ],
  },
  {
    title: 'Formulir Surat Masuk & Keluar (/surat-masuk & /surat-keluar)',
    route: '/surat-masuk',
    description:
      'Digunakan pengurus berwenang (PR ke atas) dan Admin untuk pengarsipan persuratan dan status disposisi.',
    fields: [
      {
        name: 'Nomor Surat & Klasifikasi',
        instruction:
          'Ketik nomor surat lengkap sesuai fisik dokumen serta pilih klasifikasi urgensi (Biasa, Segera, atau Penting).',
      },
      {
        name: 'Lampiran Scan & Bintang Favorit',
        instruction:
          'Unggah lampiran PDF/gambar/DOCX maksimal 5MB. Klik ikon Bintang pada surat prioritas agar dapat langsung dibuka dari Beranda.',
      },
    ],
  },
  {
    title: 'Formulir Agenda, Rundown AI & Presensi QR (/agenda & /presensi)',
    route: '/agenda',
    description:
      'Digunakan pengurus (PR ke atas) untuk menjadwalkan kegiatan tunggal maupun menyusun rundown multi-hari.',
    fields: [
      {
        name: 'Judul, Tanggal, Jam & Lokasi',
        instruction:
          'Lengkapi parameter kegiatan agar notifikasi AGENDA_BARU, ekspor .ICS, dan tautan presensi QR publik (/presensi/public/:agendaId) siap digunakan.',
      },
      {
        name: 'Penyusun Rundown (AI) / Susun Manual Sendiri',
        instruction:
          'Pilih preset resmi (MAKESTA/LAKMUD/RAKER/dll.), atur durasi 1–7 hari, sunting sesi pada editor, lalu klik Simpan Semua.',
      },
    ],
  },
  {
    title: 'Formulir Penerbitan SP, Reshuffle, Pelindung & Notulensi Ruang Kerja (/ruang-kerja)',
    route: '/ruang-kerja',
    description:
      'Digunakan Admin/Developer/Sekretaris PC untuk aktivasi SP serta pengurus aktif untuk mencatat kebijakan, proker, notulensi rapat, dan kas.',
    fields: [
      {
        name: 'Banom, Tingkatan & Masa Berlaku SP',
        instruction:
          'Pilih IPNU/IPPNU dan tingkatan (PC/PAC/PK/PR/PAR). Tanggal berakhir SP otomatis dihitung +1 tahun untuk PK/PAR dan +2 tahun untuk PC/PAC/PR.',
      },
      {
        name: 'Unggah PDF SP Tervalidasi & Parser Susunan',
        instruction:
          'Unggah file PDF SP Kepengurusan asli (sistem menolak gambar, file non-PDF, sertifikat, atau file yang tidak memuat unsur SP), lalu tempel daftar "Jabatan : Nama" agar akun/NIA langsung tertaut.',
      },
      {
        name: 'Pelindung Non-NIA vs Kader Dual-NIA',
        instruction:
          'Unsur Pelindung (Kepala Sekolah / Pihak Sekolah / Pesantren) dibedakan tanpa kolom NIA IPNU/IPPNU, sedangkan kader menampilkan NIA Kab. Cirebon (Caruban Core) dan NIA Pusat opsional.',
      },
      {
        name: 'Buku Notulensi Rapat (Sub-Tab Kesekretariatan)',
        instruction:
          'Isi Jenis Rapat, Judul, Tanggal/Jam/Tempat, Pimpinan Rapat, Notulis, Agenda terkait, centang Peserta Hadir dari roster SP, Pembahasan, Poin Keputusan, serta tabel RTL (Tugas/PIC/Tenggat) sebelum menyimpan atau mencetak PDF Notulensi.',
      },
    ],
  },
  {
    title: 'Formulir Identitas di Profil Pengguna (/profile)',
    route: '/profile',
    description:
      'Menampilkan identitas PC/PAC/PK/PR dan IPNU/IPPNU yang terkunci otomatis setelah pendaftaran demi kevalidan data.',
    fields: [
      {
        name: 'Banom, Tingkatan, Asal Wilayah & Penautan NIA',
        instruction:
          'Otomatis terkunci setelah diisi saat pendaftaran (perubahan resmi melalui Admin). Gunakan kolom Tautkan NIA untuk memunculkan KTA Digital otomatis.',
      },
      {
        name: 'Nama, No. WhatsApp, Foto & Biometrik',
        instruction:
          'Dapat diperbarui kapan saja; unggah foto JPG/PNG maksimal 2MB atau aktifkan login sidik jari/FaceID.',
      },
    ],
  },
  {
    title: 'Formulir Checkout, Pembayaran & Pengaturan Gateway Marketplace (/marketplace)',
    route: '/marketplace',
    description:
      'Digunakan pembeli saat checkout barang/jasa unit usaha serta Admin/Developer untuk mengatur metode pembayaran resmi.',
    fields: [
      {
        name: 'Data Pembeli, Pengiriman & Kode Promo',
        instruction:
          'Isi Nama Pembeli, No. WhatsApp aktif, pilih Ambil di Sekretariat / Kurir / Pre-Order, cantumkan alamat pengantaran bila perlu, dan masukkan Kode Promo bila tersedia.',
      },
      {
        name: 'Pemilihan Metode Pembayaran',
        instruction:
          'Pilih QRIS, Transfer Rekening Bank, E-Wallet, COD / Bayar di Tempat, Bayar Tunai saat Ambil, atau gateway otomatis (Xendit/Midtrans) sebelum menekan Buat Pesanan.',
      },
      {
        name: 'Pengaturan Saluran Pembayaran & Komisi (Admin/Dev)',
        instruction:
          'Pada modal Pengaturan Pembayaran, tambahkan daftar Rekening Bank, akun E-Wallet, QRIS merchant & payload, aktifkan opsi COD/Tunai, serta atur persentase komisi Kas Caruban CORE.',
      },
    ],
  },
  {
    title: 'Formulir Kolaborasi & Editor Linktree Kaderisasi (/kaderisasi)',
    route: '/kaderisasi',
    description:
      'Digunakan Admin/Developer untuk menyinkronkan Linktree eksternal, menerbitkan Diklat internal ke Linktree, dan menandai target jenjang tiap tautan.',
    fields: [
      {
        name: 'Tarik Isi Linktree & Tarik Diklat Internal',
        instruction:
          'Masukkan URL resmi https://linktr.ee/... lalu klik "Tarik Isi Linktree", atau tekan "Tarik Diklat & Agenda Internal" untuk menarik tautan Presensi QR & jadwal diklat aktif ke daftar Linktree.',
      },
      {
        name: 'Terbitkan ke Linktree (dari Detail Diklat)',
        instruction:
          'Pada tab Manajemen Diklat, klik "Terbitkan ke Linktree" lalu isi Label Tombol, Kategori, dan URL Form Pendaftaran atau klik "Gunakan Link Presensi QR Agenda".',
      },
      {
        name: 'Kategori, Tag Jenjang & QR Hub',
        instruction:
          'Atur kategori dan tag jenjang (Semua Jenjang/MAKESTA/LAKMUD/LAKUT/LAKNAS) agar tautan muncul otomatis di tab Statistik & Syahadah/RTL yang sesuai, lalu klik Simpan atau unduh QR Hub.',
      },
    ],
  },
];

export const FAQ_ITEMS = [
  {
    q: 'Mengapa tampilan Beranda sekarang bertema Pustaka & Mimbar Pelajar dan tidak lagi menampilkan Stories?',
    a: 'Beranda Caruban Core telah diperbarui menjadi Pustaka & Mimbar Pelajar agar kader dan pengurus lebih fokus membaca Antologi Pustaka serta menulis karya sastra maupun gagasan (Cerpen, Puisi, Pantun, Artikel, Esai, Resensi, hingga Utas dan Kutipan/Sitasi). Statistik KPI, pintasan Marketplace Pimpinan, Agenda Mendatang, indeks Penulis, daftar Item Berbintang ("Simpan"), serta Aktivitas sistem tetap tersedia lengkap di halaman utama.',
  },
  {
    q: 'Bagaimana cara kerja Auto-Sync sehingga Panduan Penggunaan & PDF Manual Book ikut terupdate otomatis saat APK diperbarui?',
    a: 'Sistem Panduan Penggunaan terhubung langsung dengan konfigurasi build APK dan router aplikasi untuk memperbarui tanggal edisi build, tanda tangan versi, serta memindai daftar rute/modul aktif secara otomatis. Selain itu, halaman Panduan tersambung real-time ke pemberitahuan Firestore—sehingga pembaruan menu maupun siaran Admin langsung tercatat di tab Pembaruan Otomatis, kartu menu terkait, dan PDF Manual Book saat diunduh.',
  },
  {
    q: 'Bagaimana cara memilih metode QRIS, E-Wallet, Rekening Bank, atau Tunai/Cash di Marketplace Pimpinan?',
    a: 'Pilih produk lalu klik Checkout, isi data pembeli dan metode pengiriman, kemudian pilih salah satu kanal pembayaran yang tersedia (QRIS, Transfer Bank, E-Wallet, COD, atau Bayar Tunai saat Ambil). Jika kanal pembayaran belum terisi atau perlu diperbarui, Admin/Developer dapat membukanya melalui tombol "Pengaturan Pembayaran" di header Marketplace (/marketplace). Setelah pesanan masuk, Penjual/Admin/Developer bisa memverifikasi pembayaran manual di tab "Pesanan Masuk" dan mencetak Nota Digital Siap LPJ. Bila muncul kendala izin saat checkout, pastikan Anda masih login lalu muat ulang halaman dan coba lagi.',
  },
  {
    q: 'Mengapa link Shopee, Tokopedia, TikTok Shop, atau toko online lain tidak tampil di dalam bingkai pratinjau?',
    a: 'Platform seperti Shopee, Tokopedia, TikTok Shop, Lazada, Bukalapak, dan Blibli membatasi penyematan halaman dan pembacaan otomatis dari luar demi keamanan akun. Aplikasi otomatis merapikan tautan (termasuk shortlink), menyiapkan info dasar dari tautan agar mudah dilengkapi manual, serta menampilkan kartu aman berisi tombol "Buka di [Platform]" pada tab Web Toko Asli.',
  },
  {
    q: 'Bagaimana cara kerja kolaborasi Linktree dengan tab Kaderisasi lainnya (/kaderisasi)?',
    a: 'Hub Linktree Kaderisasi kini terhubung ke seluruh tab di menu Pengembangan Kader (/kaderisasi): Admin/Developer bisa menekan "Terbitkan ke Linktree" dari detail Diklat di tab Manajemen Diklat atau menekan "Tarik Diklat & Agenda Internal" serta "Tarik Isi Linktree" di tab Linktree. Tautan yang diberi tag jenjang akan otomatis muncul di panel Linktree Terkait pada tab Statistik Jenjang, tab Syahadah, hingga tab Penugasan RTL, lengkap dengan tombol "QR Hub" (unduh PNG) dan "Info WA".',
  },
  {
    q: 'Mengapa pada kartu atau daftar Master PK hanya susunan kepengurusan yang tampil (tanpa konsideran Menimbang/Mengetahui) & bagaimana membuka Pratinjau SP?',
    a: 'Agar daftar pengurus tiap komisariat (seperti PK SMA IT Akmala Sabila maupun lembaga lainnya) tetap ringkas dan seragam, parser Master PK otomatis memfilter teks konsideran (Menimbang, Mengingat, Memperhatikan, Menetapkan, Mengetahui) dan hanya membaca struktur kepengurusannya saja. Untuk melihat dokumen fisik SP yang telah diunggah, cukup klik tombol "Pratinjau SP" pada detail atau form edit PK.',
  },
  {
    q: 'Apakah Tata Aturan CORE dan Manual Book Penggunaan bisa diunduh menjadi PDF untuk dibaca offline?',
    a: 'Ya. Pada halaman Tata Aturan CORE (/core-rules) tersedia tombol "Unduh PDF Tata Aturan", sedangkan pada halaman Panduan Penggunaan (/panduan) tersedia tombol "Unduh PDF Manual Book". Keduanya selalu diperbarui seiring penambahan fitur atau perubahan sistem aplikasi.',
  },
  {
    q: 'Mengapa 1 email hanya diperbolehkan untuk 1 akun, dan bagaimana jika Admin menemukan akun email duplikat atau ingin menguji SMTP?',
    a: 'Setiap email dibatasi untuk tepat 1 akun pengguna demi keakuratan hak akses RBAC, tautan KTA, serta kepemilikan pesanan. Jika masih terdapat data duplikat lama di panel Admin & Hak Akses (/admin/users), Admin dapat menekan tombol "Satukan Jadi 1 Akun" / "Satukan Semua". Sementara itu, pengecekan koneksi dan uji kirim Email SMTP/Relay tersedia aman pada tab "Security Health Check".',
  },
  {
    q: 'Mengapa item Surat atau Buku yang saya bintangi sebelumnya tidak terbuka saat diklik di Beranda?',
    a: 'Sekarang setiap item berbintang (Surat Masuk, Surat Keluar, Template Surat, maupun Buku Perpustakaan termasuk tautan Google Drive/Docs) sudah dilengkapi rute buka langsung (?open=id). Cukup klik kartu favorit di Beranda—halaman tujuan akan terbuka dan langsung menampilkan detail surat, modal pembaca dokumen, atau memuat draf template terkait.',
  },
  {
    q: 'Bagaimana cara membuat surat yang butuh lebih dari satu halaman atau membutuhkan lampiran (misal Susunan Pengurus, RAB, atau Rundown)?',
    a: 'Pada menu Template Surat (/templates), masuk ke Langkah "3. Isi", lalu gulir ke panel "Lampiran Tambahan & Multi-Halaman". Pilih jenis lampiran yang sesuai (atau pilih "Lembar Lanjutan Naskah Surat" untuk narasi panjang), klik "Tambah Lembar", sunting isi tabel/teks dan centang TTD jika diperlukan. Jumlah lampiran di surat utama otomatis bertambah dan saat diunduh menjadi PDF, setiap lampiran dicetak rapi pada halaman terpisah.',
  },
  {
    q: 'Mengapa file yang saya unggah pada Sertifikat Pengkaderan atau Upload SP Kepengurusan ditolak oleh sistem?',
    a: 'Untuk menjaga keaslian arsip, aplikasi memeriksa isi biner asli (magic bytes), jumlah halaman, resolusi, nama file, dan kata kunci teks dokumen. Kolom Upload Sertifikat Pengkaderan hanya menerima sertifikat asli PDF/JPG/PNG/WEBP sesuai jenjangnya (menolak KTP, SP, proposal, atau beda jenjang). Sementara Upload SP Kepengurusan hanya menerima dokumen resmi PDF SP (menolak gambar, sertifikat, atau kuitansi).',
  },
  {
    q: 'Di mana sekretaris dapat mencatat Notulensi Rapat atau Diskusi beserta daftar hadir dan tindak lanjutnya?',
    a: 'Buka Ruang Kerja Kepengurusan (/ruang-kerja), masuk ke tab "Kesekretariatan (Sekretaris)", lalu klik sub-tab "Buku Notulensi Rapat & Diskusi". Anda dapat mencatat rapat BPH/Pleno/Panitia, memilih daftar hadir dari susunan SP, menyusun tabel RTL, menyalin ringkasan siap kirim ke WhatsApp, serta mengekspor Notulensi ke PDF.',
  },
  {
    q: 'Bagaimana cara menyinkronkan data antara Master PK dan Ruang Kerja Kepengurusan PK agar saling melengkapi?',
    a: 'Buka menu Master PK (/master-pk) untuk melihat Skor Kelengkapan Data (%) dan tombol langsung "Ruang Kerja" atau "Buat SP / Ruang Kerja" di tiap lembaga, serta gunakan tombol "Sinkronkan Semua" untuk menyelaraskan keduanya. Di dalam Ruang Kerja PK (/ruang-kerja) pada tab "Profil & Legalitas", tersedia juga panel "Koneksi Database Master PK & Kelengkapan Data" beserta tombol sinkronisasi dua arah.',
  },
  {
    q: 'Sudah memilih PC/PAC/PK/PR saat mendaftar, mengapa menu Surat atau Visitasi belum terbuka?',
    a: 'Demi keamanan hak akses, akun baru otomatis mendapat role dasar hingga Admin/Developer memverifikasi dan menyamakan role RBAC Anda melalui menu Admin & Hak Akses. Namun identitas PC/PAC/PK/PR & IPNU/IPPNU Anda sudah langsung terlihat di Profil Pengguna dan daftar Admin.',
  },
  {
    q: 'Mengapa masa khidmat dan hitung mundur SP Pimpinan Komisariat (PK) berbeda dengan PAC/PC?',
    a: 'Mengacu pedoman administrasi PP IPNU-IPPNU, masa khidmat PK dan PAR adalah 1 tahun sedangkan PC, PAC, dan PR adalah 2 tahun. Hitung mundur SP di Ruang Kerja otomatis menyesuaikan batas masa khidmat berdasarkan tingkatan serta menyertakan QR Code verifikasi publik (/verify) yang juga menampilkan susunan pengurus dan file PDF SP asli.',
  },
  {
    q: 'Siapa yang dapat mengakses Kokpit Koorzon, dan bagaimana aturan Dual-NIA serta data Pelindung di Ruang Kerja?',
    a: 'Tab Kokpit Koorzon & Wilayah khusus hanya dapat dibuka oleh akun Koordinator Zona (Koorzon), Admin, dan Developer. Di tab Data Kepengurusan & Anggota, data Pelindung/Kepala Sekolah/Pihak Pesantren dipisahkan tanpa kolom NIA IPNU-IPPNU, sementara kader dapat menampilkan NIA Kab. Cirebon (dibuat otomatis Caruban Core) sekaligus NIA Pusat dari Pimpinan Pusat.',
  },
  {
    q: 'Bagaimana cara kerja Penyusun Draf Rundown (AI) & jika ingin menyusun sendiri?',
    a: 'Pada menu Agenda klik "Susun Draf Rundown (AI)", pilih preset acara (MAKESTA/LAKMUD/RAKER/dll.), lalu klik "Susun Draf Rundown (AI)". Jika ingin mengisi manual tanpa AI, klik tombol "Susun Manual Sendiri", tambahkan sesi, sunting jam/lokasi/pemateri, lalu klik Simpan Semua.',
  },
  {
    q: 'Bagaimana cara menggunakan Mode Mushaf Layar Penuh di Al-Qur\'an Digital?',
    a: 'Buka surah di menu Al-Qur\'an, tekan tab "Mushaf" di bar atas, lalu klik "Perbesar Full Layar". Gunakan tombol +/- untuk mengatur ukuran huruf Arab, klik ayat mana saja untuk memutar suara & melihat arti/Asbabun Nuzul, dan tekan "Perkecil Normal" atau tombol ESC untuk kembali.',
  },
  {
    q: 'Bagaimana membedakan zona PC IPNU dan PC IPPNU serta melihat rute pada Peta Wilayah?',
    a: 'Buka menu Peta (/maps), lalu pilih tab PC IPNU (7 Zona) atau PC IPPNU (6 Zona). Gunakan kontrol mengambang di kanan peta untuk mengganti gaya Positron/Dark/Satelit atau sudut 2D/3D, dan klik tombol Rute pada marker untuk melihat petunjuk jalur di Floating Route Bar yang ringkas.',
  },
  {
    q: 'Bagaimana cara Panduan Penggunaan ikut terupdate otomatis saat ada pemberitahuan atau perubahan aplikasi?',
    a: 'Halaman Panduan Penggunaan membaca metadata build dan daftar rute aktif aplikasi secara otomatis setiap sistem diperbarui, sekaligus terhubung real-time ke sistem Notifikasi Firestore. Setiap kali APK diperbarui atau Admin/Pengurus mengirim pemberitahuan baru, tab Pembaruan Otomatis, penanda pada kartu menu terkait, dan ekspor PDF Manual Book ikut tersinkron otomatis.',
  },
  {
    q: 'Lupa Kata Sandi atau akun terkunci saat login?',
    a: 'Gunakan tombol "Lupa Kata Sandi?" di halaman Login untuk mengirim tautan reset ke email. Jika gagal login 5 kali berturut-turut, tunggu hitungan mundur keamanan selesai sebelum mencoba kembali.',
  },
];

export function mapNotificationToGuideUpdate(notif: {
  category?: string;
  statusTag?: string;
  link?: string;
  title?: string;
  message?: string;
}): NotificationGuideMapping {
  const link = (notif.link || '').toLowerCase();
  const text = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();

  if (
    link.includes('/ruang-kerja') ||
    link.includes('workspace=') ||
    text.includes('ruang kerja') ||
    text.includes('sk kepengurusan') ||
    text.includes('sp kepengurusan') ||
    text.includes('reshuffle') ||
    text.includes('kompilasi lpj') ||
    text.includes('notulensi') ||
    text.includes('koorzon')
  ) {
    return {
      menuId: 'ruang-kerja',
      menuTitle: 'Ruang Kerja Kepengurusan (Workspace SP)',
      route: '/ruang-kerja',
      note: 'Terdapat pembaruan pada Ruang Kerja Kepengurusan, SP aktif, notulensi rapat, struktur PAW, atau pembinaan zona.',
    };
  }
  if (link.includes('/presensi') || text.includes('presensi') || text.includes('absensi')) {
    return {
      menuId: 'presensi',
      menuTitle: 'Presensi QR & Kehadiran',
      route: '/presensi',
      note: 'Terdapat pembaruan presensi atau tautan absensi QR kegiatan.',
    };
  }
  if (link === '/agenda' || notif.category === 'AGENDA' || notif.statusTag === 'AGENDA_BARU' || text.includes('agenda')) {
    return {
      menuId: 'agenda',
      menuTitle: 'Buku Agenda & Kalender',
      route: '/agenda',
      note: 'Tersedia pembaruan agenda/kegiatan baru; cek jadwal dan siapkan presensi QR.',
    };
  }
  if (link.includes('/templates') || link.includes('/template-surat') || text.includes('template surat') || text.includes('lampiran')) {
    return {
      menuId: 'templates',
      menuTitle: 'Template Surat Resmi',
      route: '/templates',
      note: 'Ada pembaruan format template surat resmi atau lampiran multi-halaman PC/PAC/PK/PR.',
    };
  }
  if (link.includes('/surat-keluar') || text.includes('surat keluar')) {
    return {
      menuId: 'surat-keluar',
      menuTitle: 'Surat Keluar & Verifikasi QR',
      route: '/surat-keluar',
      note: 'Ada pembaruan pencatatan surat keluar atau verifikasi QR.',
    };
  }
  if (link.includes('surat') || notif.category === 'PERSURATAN' || text.includes('surat')) {
    return {
      menuId: 'surat-masuk',
      menuTitle: 'Administrasi Persuratan',
      route: '/surat-masuk',
      note: 'Ada pembaruan status atau koordinasi persuratan PC/PAC/PK/PR.',
    };
  }
  if (link.includes('/pk-management') || link.includes('/admin/pk') || text.includes('manajemen pk')) {
    return {
      menuId: 'pk-management',
      menuTitle: 'Manajemen Master PK',
      route: '/pk-management',
      note: 'Terdapat pembaruan pada panel pengelolaan Master PK.',
    };
  }
  if (link.includes('/master-pk') || text.includes('master pk') || text.includes('komisariat') || text.includes('pratinjau sp')) {
    return {
      menuId: 'master-pk',
      menuTitle: 'Master PK',
      route: '/master-pk',
      note: 'Data lembaga Master Komisariat (PK), Pratinjau SP, atau sinkronisasi Ruang Kerja PK telah diperbarui.',
    };
  }
  if (link.includes('/visitasi') || text.includes('visitasi')) {
    return {
      menuId: 'visitasi',
      menuTitle: 'Data Visitasi',
      route: '/visitasi',
      note: 'Ada pembaruan jadwal atau hasil visitasi organisasi.',
    };
  }
  if (link.includes('/beasiswa') || text.includes('beasiswa')) {
    return {
      menuId: 'beasiswa',
      menuTitle: 'Program Beasiswa',
      route: '/beasiswa',
      note: 'Ada pembaruan program atau pendaftaran beasiswa kader.',
    };
  }
  if (link.includes('/marketplace') || text.includes('marketplace') || text.includes('pesanan') || text.includes('qris') || text.includes('e-wallet') || text.includes('ewallet') || text.includes('dompet unit') || text.includes('pembayaran')) {
    return {
      menuId: 'marketplace',
      menuTitle: 'Marketplace Pimpinan',
      route: '/marketplace',
      note: 'Terdapat pembaruan katalog, pesanan, metode pembayaran, atau dompet unit Marketplace Pimpinan.',
    };
  }
  if (link.includes('/perpustakaan') || text.includes('perpustakaan')) {
    return {
      menuId: 'perpustakaan',
      menuTitle: 'Perpustakaan Digital & AI',
      route: '/perpustakaan',
      note: 'Koleksi e-book atau fitur riset AI perpustakaan diperbarui.',
    };
  }
  if (link.includes('/kaderisasi') || text.includes('kaderisasi') || text.includes('linktree') || text.includes('makesta') || text.includes('lakmud')) {
    return {
      menuId: 'kaderisasi',
      menuTitle: 'Pengembangan Kader',
      route: '/kaderisasi',
      note: 'Terdapat pembaruan materi, jenjang kaderisasi, atau tautan Linktree Kaderisasi.',
    };
  }
  if (link.includes('/amaliah') || text.includes('amaliah')) {
    return {
      menuId: 'amaliah',
      menuTitle: 'Amaliah NU & Tasbih Digital',
      route: '/amaliah',
      note: 'Konten bacaan atau panduan Amaliah NU diperbarui.',
    };
  }
  if (link.includes('/core-rules') || text.includes('aturan core') || text.includes('tata aturan')) {
    return {
      menuId: 'core-rules',
      menuTitle: 'Tata Aturan CORE (Pedoman PK)',
      route: '/core-rules',
      note: 'Ada pembaruan pada pedoman, indikator aturan CORE, atau PDF Tata Aturan.',
    };
  }
  if (link.includes('/leaderboard') || text.includes('leaderboard')) {
    return {
      menuId: 'leaderboard',
      menuTitle: 'Leaderboard CORE (PK & Zona)',
      route: '/leaderboard',
      note: 'Pembaruan sistem poin atau peringkat Leaderboard CORE.',
    };
  }
  if (link.includes('/core') || text.includes('core')) {
    return {
      menuId: 'core',
      menuTitle: 'Modul CORE (Ekosistem PK Menyeluruh)',
      route: '/core',
      note: 'Pembaruan evaluasi dan skor indikator pada Modul CORE.',
    };
  }
  if (link.includes('/database-pimpinan') || text.includes('database pimpinan')) {
    return {
      menuId: 'database-pimpinan',
      menuTitle: 'Database Pimpinan',
      route: '/database-pimpinan',
      note: 'Direktori struktur pimpinan PC/PAC/PK/PR diperbarui.',
    };
  }
  if (link.includes('/admin') || text.includes('hak akses') || text.includes('keamanan') || text.includes('security') || text.includes('moderasi') || text.includes('smtp') || text.includes('1 akun')) {
    return {
      menuId: 'admin-users',
      menuTitle: 'Admin, Hak Akses & Security Check',
      route: '/admin/users',
      note: 'Pembaruan pengaturan hak akses RBAC, konsolidasi 1 email 1 akun, konfigurasi SMTP, moderasi, atau audit keamanan akun.',
    };
  }
  if (notif.category === 'DATABASE' || link.includes('/anggota') || text.includes('anggota') || text.includes('sertifikat')) {
    return {
      menuId: 'anggota',
      menuTitle: 'Data Anggota & KTA',
      route: '/anggota',
      note: 'Terdapat sinkronisasi atau pembaruan data kader maupun bukti sertifikat pengkaderan.',
    };
  }
  if (notif.category === 'KOORDINASI_ORGANISASI' || link.includes('/maps') || link.includes('/peta') || text.includes('zona') || text.includes('peta')) {
    return {
      menuId: 'maps',
      menuTitle: 'Peta Wilayah & Zona Koorzon',
      route: '/maps',
      note: 'Ada informasi koordinasi organisasi antar zona PC/PAC/PK/PR.',
    };
  }
  if (
    link === '/' ||
    text.includes('beranda') ||
    text.includes('pustaka & mimbar') ||
    text.includes('mimbar pelajar') ||
    text.includes('cerpen') ||
    text.includes('puisi') ||
    text.includes('pantun') ||
    text.includes('antologi') ||
    text.includes('tulis karya')
  ) {
    return {
      menuId: 'beranda',
      menuTitle: 'Beranda — Pustaka & Mimbar Pelajar',
      route: '/',
      note: 'Terdapat pembaruan pada Beranda Pustaka & Mimbar Pelajar, statistik ringkas, atau karya kader terbaru.',
    };
  }
  if (link.includes('/pengaturan') || link.includes('/settings') || text.includes('pengaturan') || text.includes('waktu tenang')) {
    return {
      menuId: 'pengaturan-notifikasi',
      menuTitle: 'Pengaturan & Pemberitahuan',
      route: '/pengaturan',
      note: 'Terdapat pembaruan pada preferensi tema, latar belakang, atau pengaturan notifikasi.',
    };
  }
  if (link.includes('/panduan') || text.includes('panduan')) {
    return {
      menuId: 'panduan',
      menuTitle: 'Panduan Penggunaan (Auto-Sync)',
      route: '/panduan',
      note: 'Pembaruan manual penggunaan aplikasi telah disinkronkan.',
    };
  }
  return {
    menuId: 'profil-pengguna',
    menuTitle: 'Profil & Pengaturan Notifikasi',
    route: link || '/profile',
    note: 'Pembaruan sistem terbaru telah disinkronkan ke panduan penggunaan.',
  };
}
