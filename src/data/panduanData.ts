import { Role } from '../types';
import {
  ADMINISTRATION_ROLES,
  ADMIN_ONLY_ROLES,
  ALL_AUTHENTICATED_ROLES,
  CORE_REPORTING_ROLES,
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

export const HANDBOOK_LAST_UPDATED = '12 Desember 2026';

export const LOGIN_REGISTER_STEPS = [
  {
    step: '01',
    title: 'Masuk Akun (Tab Masuk)',
    description:
      'Masukkan alamat Email dan Kata Sandi terdaftar. Centang "Ingat Saya" agar email tersimpan di perangkat, atau gunakan "Lupa Kata Sandi?" untuk mengirim tautan reset ke email Anda.',
  },
  {
    step: '02',
    title: 'Pendaftaran Akun Baru (Tab Daftar)',
    description:
      'Isi Nama Lengkap, Nomor Telepon / WhatsApp aktif, Email, dan Kata Sandi kuat (minimal 8 karakter, mengandung huruf besar, angka, dan karakter khusus).',
  },
  {
    step: '03',
    title: 'Pilih Banom, Tingkatan & Asal Pimpinan',
    description:
      'Pilih Banom (IPNU atau IPPNU) serta Tingkatan (PC, PAC, PK, atau PR). Untuk PAC pilih kecamatan; untuk PK pilih kecamatan lalu filter & pilih sekolah SLTP/SLTA Negeri atau Swasta; untuk PR pilih kecamatan lalu pilih desa/kelurahan se-Kabupaten Cirebon.',
  },
  {
    step: '04',
    title: 'Verifikasi NIA & Keamanan Akun',
    description:
      'Jika sudah terdata di database anggota, centang "Sudah mengisi database anggota" lalu masukkan NIA Anda untuk menautkan KTA secara otomatis. Sistem juga menerapkan kunci sementara anti-brute-force jika gagal masuk 5 kali berturut-turut.',
  },
];

export const ROLE_GUIDES: RoleGuideItem[] = [
  {
    id: 'admin',
    title: 'Administrator & Developer',
    rolesIncluded: 'admin · developer',
    accent: 'red',
    description: 'Kontrol penuh atas seluruh modul, database Firestore, persetujuan role pengguna, siaran pembaruan global, dan audit keamanan.',
    menus: [
      'Semua Menu Utama, Layanan & Ibadah, Administrasi, dan Manajemen',
      'Ruang Kerja Kepengurusan (/ruang-kerja) & Penerbitan/Aktivasi SK Pimpinan',
      'Panel Admin & Hak Akses (/admin/users, /admin/roles, /admin/hak-akses)',
      'Manajemen Master PK (/pk-management & /admin/pk)',
      'Security Health Check & Audit Enkripsi AES-256 + HMAC',
    ],
    access: [
      'Menambah, mengedit, dan menghapus data pada seluruh database (Anggota, Master PK, Pimpinan, Visitasi, Surat, Agenda, Beasiswa).',
      'Menerbitkan/mengunggah SK Kepengurusan untuk mengaktifkan Ruang Kerja Pimpinan, melakukan Reshuffle/PAW, dan mengakses Kokpit Koorzon.',
      'Melihat asal PC/PAC/PK/PR serta Banom IPNU/IPPNU dari setiap akun yang login/mendaftar dan menyamakan role resminya.',
      'Menyiarkan pengumuman global & pembaruan panduan otomatis serta memantau log keamanan sistem.',
    ],
  },
  {
    id: 'pc',
    title: 'Pimpinan Cabang (PC)',
    rolesIncluded: 'PC',
    accent: 'sky',
    description: 'Pengurus tingkat Kabupaten Cirebon untuk koordinasi seluruh PAC, PK, PR, persuratan cabang (termasuk SK), Ruang Kerja Cabang, dan evaluasi CORE.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — beralih lewat Workspace Switcher',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda serta template surat wewenang PC, PAC, PK, dan PR (termasuk kategori SK / indeks 01).',
      'Sekretaris/Sekjen PC dapat menerbitkan & mengunggah SK Kepengurusan untuk mengaktifkan Ruang Kerja PC/PAC/PK/PR/PAR.',
      'Akun Koorzon PC memperoleh akses Kokpit Koorzon & Wilayah; seluruh akses cabang berjalan sesuai jabatan SK di Ruang Kerja.',
    ],
  },
  {
    id: 'pac',
    title: 'Pimpinan Anak Cabang (PAC)',
    rolesIncluded: 'PAC',
    accent: 'blue',
    description: 'Pengurus tingkat Kecamatan yang mengelola administrasi, agenda, Ruang Kerja PAC, dan monitoring PK/PR di wilayah kecamatannya.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — jika SK PAC aktif & akun tertaut',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda dan template surat sesuai wewenang PAC, PK, dan PR.',
      'Mengelola Program Kerja, Log Kebijakan, Kesekretariatan, Kebendaharaan, dan LPJ di Ruang Kerja PAC sesuai peran SK (Ketua/Sekretaris/Bendahara/Bidang).',
      'Memantau hasil visitasi, laporan organisasi, dan capaian CORE (Kokpit Koorzon tetap khusus Koorzon PC, Admin & Developer).',
    ],
  },
  {
    id: 'pk',
    title: 'Pimpinan Komisariat (PK)',
    rolesIncluded: 'PK',
    accent: 'emerald',
    description: 'Pengurus tingkat sekolah, madrasah, pesantren, atau perguruan tinggi untuk kaderisasi, administrasi komisariat, dan Ruang Kerja PK (masa khidmat 1 tahun).',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — masa khidmat 1 tahun sesuai SK PK',
      'Data Visitasi (/visitasi), Pelaporan & Analitik (/laporan), Modul CORE (/core)',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan), Layanan & Ibadah, Panduan (/panduan)',
    ],
    access: [
      'Mengakses Modul CORE, pelaporan mandiri komisariat, dan data visitasi tingkat PK.',
      'Mengoperasikan Ruang Kerja PK (Profil & QR SK, Data Kepengurusan & Anggota, Program Kerja, Kas, Surat, dan LPJ Otomatis) setelah SK disahkan PC.',
      'Membuat agenda kegiatan komisariat, template surat wewenang PK/PR, dan tautan presensi QR publik.',
    ],
  },
  {
    id: 'pr',
    title: 'Pimpinan Ranting (PR)',
    rolesIncluded: 'PR',
    accent: 'cyan',
    description: 'Pengurus tingkat desa/kelurahan untuk pengelolaan agenda ranting, presensi, persuratan tingkat ranting, dan Ruang Kerja PR.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — jika SK PR aktif & akun tertaut',
      'Template Surat (/templates), Surat Masuk (/surat-masuk), Surat Keluar (/surat-keluar)',
      'Agenda (/agenda), Presensi QR (/presensi), Database Pimpinan (/database-pimpinan)',
      'Layanan & Ibadah, Tata Aturan CORE (/core-rules), Leaderboard CORE (/leaderboard), Panduan (/panduan)',
    ],
    access: [
      'Membuat agenda kegiatan tingkat PR (otomatis mengirim notifikasi agenda baru ke pengguna).',
      'Mengelola Ruang Kerja PR sesuai jabatan SK aktif serta mengakses arsip surat masuk/keluar dan template surat tingkat PR.',
      'Melihat Database Pimpinan, Leaderboard CORE, dan Tata Aturan CORE.',
    ],
  },
  {
    id: 'pengurus',
    title: 'Pengurus',
    rolesIncluded: 'Pengurus',
    accent: 'amber',
    description: 'Fungsionaris pengurus yang memerlukan akses direktori pimpinan, Ruang Kerja sesuai SK, agenda, presensi, dan layanan organisasi.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Ruang Kerja Pimpinan (/ruang-kerja) — bila tercantum dalam SK kepengurusan aktif',
      'Database Pimpinan (/database-pimpinan)',
      'Agenda (/agenda), Presensi QR (/presensi)',
      'Layanan & Ibadah, Tata Aturan CORE (/core-rules), Leaderboard CORE (/leaderboard), Panduan (/panduan)',
    ],
    access: [
      'Melihat Database Pimpinan serta mengakses Ruang Kerja kepengurusan sesuai jabatan pada SK aktif.',
      'Mengikuti seluruh agenda, mengisi presensi QR, dan mengakses Perpustakaan Digital & AI.',
      'Melihat Leaderboard dan Tata Aturan CORE (tanpa akses modul administrasi surat/visitasi di luar Ruang Kerja).',
    ],
  },
  {
    id: 'anggota',
    title: 'Anggota & Pengguna Baru',
    rolesIncluded: 'Anggota · user',
    accent: 'zinc',
    description: 'Kader terdaftar maupun pengguna yang baru mendaftar akun sebelum dinaikkan rolenya oleh Admin.',
    menus: [
      'Beranda (/), Data Anggota (/anggota), Master PK (/master-pk), Peta Zona (/maps)',
      'Layanan & Ibadah (Al-Qur\'an, Amaliah, Perpustakaan AI, Kaderisasi, Beasiswa, Donasi)',
      'Agenda (/agenda), Presensi QR (/presensi), Pindai QR Cepat',
      'Tata Aturan CORE, Leaderboard CORE, Profil Pengguna (/profile), Pengaturan (/pengaturan), Panduan (/panduan)',
    ],
    access: [
      'Melengkapi Banom (IPNU/IPPNU), Tingkatan (PC/PAC/PK/PR), dan Asal Pimpinan di Profil Pengguna.',
      'Menggunakan KTA Digital & QR Code pribadi untuk check-in presensi kegiatan.',
      'Mengakses Al-Qur\'an, Amaliah, Perpustakaan AI, Kaderisasi, Beasiswa, serta memperbarui profil & biometrik.',
    ],
  },
];

export const MENU_GUIDES: MenuGuideItem[] = [
  {
    id: 'beranda',
    title: 'Beranda & Feed Internal',
    route: '/',
    category: 'utama',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Dashboard utama organisasi yang menampilkan statistik real-time, akses cepat modul prioritas, Stories 24 jam, dan linimasa publikasi kader.',
    overview:
      'Menu Beranda adalah halaman pembuka setelah login yang merangkum kondisi terkini PC IPNU & IPPNU Kabupaten Cirebon serta menyediakan ruang komunikasi internal antar kader lintas zona.',
    steps: [
      'Buka Beranda (/) untuk memantau ringkasan statistik jumlah anggota, lembaga Master PK, surat aktif, dan agenda mendatang di bagian atas.',
      'Klik ikon shortcut di bilah Akses Cepat (seperti Presensi QR, Peta Zona, Agenda, atau Al-Qur\'an) untuk berpindah langsung ke modul yang paling sering dipakai.',
      'Ketuk lingkaran Stories di bagian atas feed untuk melihat pembaruan kegiatan 24 jam terakhir dari pengurus/kader lain, atau klik tombol "+" untuk mengunggah Story baru.',
      'Untuk membuat kiriman informasi di linimasa internal, tulis keterangan pada kotak buat postingan, lampirkan foto bila perlu, lalu klik Publikasikan (Admin dapat menjadwalkan waktu tayang postingan).',
      'Berikan reaksi, komentar, atau tinjau postingan pengurus secara real-time guna menjaga koordinasi antar tingkatan.',
    ],
    features: [
      {
        name: 'Kartu Ringkasan Statistik',
        detail: 'Menampilkan angka live total kader terdata, jumlah Pimpinan Komisariat (PK), agenda aktif, dan aktivitas administrasi terkini.',
      },
      {
        name: 'Bilah Akses Cepat (Quick Actions)',
        detail: 'Tombol pintas satu kali klik menuju Presensi QR, Peta Wilayah, Surat, Agenda, dan Layanan Keagamaan tanpa membuka sidebar.',
      },
      {
        name: 'Stories Kader 24 Jam',
        detail: 'Menampilkan foto/pembaruan singkat kegiatan organisasi yang otomatis kedaluwarsa setelah 24 jam, lengkap dengan viewer interaktif.',
      },
      {
        name: 'Linimasa & Komposer Postingan',
        detail: 'Mendukung unggah teks dan gambar terkompresi otomatis, suka/komentar, serta penjadwalan publikasi otomatis khusus role Admin/Developer.',
      },
    ],
    tips: 'Pastikan notifikasi browser diaktifkan melalui header lonceng atau Pengaturan agar siaran agenda baru dari Beranda langsung muncul.',
  },
  {
    id: 'anggota',
    title: 'Data Anggota & KTA',
    route: '/anggota',
    category: 'utama',
    rolesLabel: 'Semua Role (Kelola DB: Admin/Dev)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Direktori database kader IPNU & IPPNU Kabupaten Cirebon lengkap dengan KTA Digital, QR Code individu, Peta Sebaran, mode offline, dan ekspor Excel.',
    overview:
      'Modul ini menyimpan data anggota terenkripsi AES-256, menghubungkan akun login ke Nomor Induk Anggota (NIA), serta menyediakan KTA Digital resmi siap cetak.',
    steps: [
      'Gunakan kolom pencarian (nama, NIA, asal sekolah/komisariat, atau kecamatan) serta filter Banom/Tingkatan di bagian atas untuk menemukan kader tertentu.',
      'Klik baris atau kartu anggota untuk membuka panel Detail Anggota, lalu pilih tab "KTA" (kartu identitas digital + QR Code) atau tab "Aktivitas".',
      'Klik "Perbesar QR" pada detail anggota untuk membuka QR Code beresolusi tinggi yang dapat diunduh sebagai gambar untuk keperluan presensi acara.',
      'Gunakan tombol "Peta Sebaran" untuk beralih antara tampilan tabel direktori dan pemetaan koordinat sebaran anggota.',
      'Khusus Admin/Developer: gunakan tombol Tambah Anggota, Edit, Hapus, Impor massal, atau "Export Excel" untuk mengunduh rekap spreadsheet lengkap.',
    ],
    features: [
      {
        name: 'Tampilan Tabel & Peta Sebaran',
        detail: 'Tombol alih cepat untuk melihat data kader dalam bentuk daftar tabel terstruktur maupun sebaran geografis di peta.',
      },
      {
        name: 'KTA Digital & Modal QR Resolusi Tinggi',
        detail: 'Menghasilkan kartu anggota digital lengkap dengan foto, NIA, banom, instansi/komisariat, serta QR Code yang terbaca oleh pemindai Presensi QR.',
      },
      {
        name: 'Simpan Offline (PWA Cache)',
        detail: 'Menyimpan daftar anggota ke memori lokal perangkat agar tetap dapat dibuka saat melakukan visitasi di daerah minim sinyal.',
      },
      {
        name: 'Impor & Export Excel (.xlsx)',
        detail: 'Admin dapat mengimpor data anggota secara massal dari template Excel dan mengekspor seluruh/hasil filter direktori ke file Excel.',
      },
    ],
    tips: 'Jika akun baru sudah memiliki NIA di database ini, tautkan melalui menu Profil Pengguna agar KTA Digital muncul otomatis di halaman profil.',
    relatedCategories: ['DATABASE'],
  },
  {
    id: 'master-pk',
    title: 'Master PK',
    route: '/master-pk',
    category: 'utama',
    rolesLabel: 'Semua Role (Lihat)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Direktori resmi Pimpinan Komisariat (PK) di sekolah, madrasah, dan pondok pesantren se-Kabupaten Cirebon beserta zona Koorzon dan rating visitasi.',
    overview:
      'Master PK menjadi rujukan tunggal daftar lembaga komisariat yang terhubung langsung ke Modul CORE, Peta Wilayah, Leaderboard CORE, dan Data Visitasi.',
    steps: [
      'Buka menu Master PK (/master-pk) untuk melihat daftar sekolah SLTP/SLTA, madrasah, dan pesantren yang memiliki atau menjadi target PK.',
      'Ketik nama lembaga atau kecamatan di kolom pencarian, lalu gunakan filter Zona Koorzon (Zona 1–7), Jenjang Sekolah, atau Status Keaktifan.',
      'Klik kartu/baris PK untuk memeriksa detail alamat, nama pembina/ketua, jumlah kader tercatat, status kepengurusan, serta nilai akreditasi/visitasi.',
      'Gunakan informasi zona dan status PK tersebut sebagai dasar koordinasi pembinaan oleh PAC, Koorzon, atau Departemen PPK.',
    ],
    features: [
      {
        name: 'Filter Zona Koorzon & Jenjang',
        detail: 'Menyaring PK berdasarkan pembagian Zona Koorzon, kecamatan, jenis lembaga (SLTP/SLTA/Ponpes), dan status aktif/non-aktif.',
      },
      {
        name: 'Profil Detail Komisariat',
        detail: 'Menampilkan data kontak pimpinan, jumlah anggota tertaut, riwayat visitasi, serta skor kelengkapan organisasi.',
      },
      {
        name: 'Sinkronisasi Real-Time Lintas Modul',
        detail: 'Data Master PK otomatis menjadi sumber titik lokasi pada Peta Wilayah, pilihan sekolah saat registrasi, dan daftar objek evaluasi di Modul CORE.',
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
    summary: 'Panel otoritatif khusus Admin & Developer untuk menambah, mengedit, memvalidasi koordinat, dan menghapus entitas lembaga Master PK.',
    overview:
      'Digunakan oleh pengelola sistem untuk menjaga keakuratan database lembaga komisariat agar seluruh peta, pelaporan, dan evaluasi CORE selalu mutakhir.',
    steps: [
      'Masuk ke /pk-management melalui akun Admin atau Developer, lalu telusuri daftar lembaga PK yang ingin ditambahkan atau diperbarui.',
      'Klik "Tambah PK Baru" atau tombol "Edit" pada baris lembaga untuk mengisi nama resmi lembaga, kecamatan, zona, banom, serta status kepengurusan.',
      'Tentukan titik koordinat Latitude/Longitude melalui pemilih peta interaktif agar pin PK tampil tepat pada Peta Wilayah.',
      'Simpan perubahan; data terbaru langsung tersinkron ke menu Master PK, Peta Wilayah, Modul CORE, dan Leaderboard.',
    ],
    features: [
      {
        name: 'CRUD Lembaga Komisariat',
        detail: 'Form tambah, ubah, dan hapus permanen dokumen Master PK dengan validasi field wajib dan kecamatan Kabupaten Cirebon.',
      },
      {
        name: 'Pemilih Koordinat Peta (Map Picker)',
        detail: 'Menentukan titik koordinat GPS sekolah/pesantren secara visual agar akurat saat dilihat atau dibuatkan rute di menu Peta.',
      },
      {
        name: 'Status Kepengurusan & Pembinaan',
        detail: 'Mengatur status Aktif, Non Aktif, atau Belum Ada Kepengurusan serta tahap pembinaan masing-masing lembaga.',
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
    summary: 'Peta interaktif MapLibre GL JS (2D/3D) dengan gaya Positron, Dark, & Satelit, pemisahan PC IPNU (7 Zona) & PC IPPNU (6 Zona), filter status, dan petunjuk rute.',
    overview:
      'Menu Peta memvisualisasikan sebaran sekretariat PC, PAC Kecamatan, Pimpinan Ranting (Desa), dan Pimpinan Komisariat (Sekolah/Ponpes) se-Kabupaten Cirebon.',
    steps: [
      'Pilih tab cabang organisasi (PC IPNU dengan 7 Zona Koorzon atau PC IPPNU dengan 6 Zona Koorzon) untuk memuat pembagian wilayah dan alamat sekretariat masing-masing.',
      'Klik panel Filter atau kartu Zona di daftar (misal Zona 4) untuk memusatkan peta dan menyaring jenjang (PC, PAC, Ranting, PK) maupun status kepengurusan (Aktif/Non Aktif/Belum Ada).',
      'Gunakan kontrol mengambang di pojok kanan peta untuk mengganti tema peta (Positron Terang, Dark, atau Satelit), beralih sudut pandang 2D/3D gedung, zoom, atau Reset View.',
      'Klik salah satu marker bercahaya di peta untuk membuka ringkasan singkat lembaga (nama, ketua, status, akreditasi CORE, dan tombol aksi).',
      'Klik tombol "Rute" pada marker atau daftar lokasi untuk menggambar jalur navigasi dari lokasi GPS Anda / Kantor PC ke titik tujuan, pilih moda (Mobil/Motor/Jalan Kaki), dan lihat ringkasan jarak & estimasi waktu yang tampil ringkas tanpa menutup peta.',
    ],
    features: [
      {
        name: 'Switch Gaya Peta & Mode 2D/3D',
        detail: 'Pilihan tampilan peta bersih Positron, Dark Mode, dan Satelit lengkap dengan tombol miring 3D ekstrusi bangunan serta tombol Reset View.',
      },
      {
        name: 'Pemisahan Zona PC IPNU & PC IPPNU',
        detail: 'Menampilkan daftar Zona Koorzon resmi masing-masing banom beserta kecamatan cakupan dan poligon/klaster wilayahnya.',
      },
      {
        name: 'Mode Klaster Wilayah & Akreditasi',
        detail: 'Mengelompokkan ribuan titik Ranting/PK berdasarkan kecamatan atau grade akreditasi CORE (A–D) agar peta tetap ringan dan mudah dibaca.',
      },
      {
        name: 'Navigasi Rute Ringkas (Floating Route Bar)',
        detail: 'Menghitung jalur antar titik menggunakan profil Mobil, Motor, atau Jalan Kaki dengan panel rute ringkas di tepi layar sehingga jalur di peta tetap terlihat jelas.',
      },
      {
        name: 'Edit Lokasi / Status (Admin)',
        detail: 'Admin dapat langsung memperbarui koordinat dan status kepengurusan suatu titik langsung dari panel detail peta.',
      },
    ],
    tips: 'Aktifkan izin lokasi (GPS) pada browser agar fitur rute dapat langsung menghitung perjalanan dari posisi Anda saat ini.',
    relatedCategories: ['KOORDINASI_ORGANISASI'],
  },
  {
    id: 'visitasi',
    title: 'Data Visitasi',
    route: '/visitasi',
    category: 'utama',
    rolesLabel: 'Admin, Dev, PC, PAC, PK',
    allowedRoles: CORE_REPORTING_ROLES,
    summary: 'Pencatatan jadwal, dokumentasi foto, serta skor penilaian kunjungan supervisi PC/PAC ke lembaga komisariat dan ranting.',
    overview:
      'Data Visitasi mendokumentasikan hasil turun lapangan tim Koorzon/Departemen PPK dalam menilai kesehatan administrasi, kaderisasi, keuangan, dan inovasi lembaga.',
    steps: [
      'Buka menu Data Visitasi (/visitasi) dan gunakan kolom pencarian atau filter status untuk meninjau daftar kunjungan yang telah dijadwalkan maupun selesai.',
      'Klik salah satu catatan visitasi untuk membaca rincian skor per aspek, nama petugas visitasi, catatan evaluasi, dan foto dokumentasi lapangan.',
      'Khusus Admin/Developer: klik Tambah Data Visitasi, pilih lembaga sasaran, isi tanggal, petugas, skor masing-masing aspek, dan unggah foto dokumentasi.',
      'Simpan dan finalisasi visitasi; rating visitasi otomatis memperbarui profil lembaga di Master PK, Peta Wilayah, dan perhitungan skor Leaderboard CORE.',
    ],
    features: [
      {
        name: 'Penilaian Multi-Aspek Terstruktur',
        detail: 'Menilai aspek kesekretariatan/administrasi, kaderisasi, keuangan, program kerja, dan inovasi lembaga secara terukur.',
      },
      {
        name: 'Dokumentasi Foto Visitasi',
        detail: 'Menyimpan lampiran foto kegiatan kunjungan lapangan terkompresi sebagai bukti autentik pembinaan.',
      },
      {
        name: 'Integrasi Rating ke CORE & Master PK',
        detail: 'Nilai akhir visitasi otomatis menjadi komponen indikator evaluasi pada Modul CORE dan kartu lembaga di Master PK.',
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
    summary: 'Dashboard analitik grafik pertumbuhan kader, perbandingan administrasi surat, sebaran zona, serta ekspor laporan PDF/Excel untuk rapat kerja.',
    overview:
      'Menyajikan data agregat lintas modul dalam bentuk visualisasi grafik dan tabel ringkasan guna mendukung pengambilan keputusan pimpinan.',
    steps: [
      'Buka halaman Pelaporan (/laporan) dan atur filter rentang waktu, banom (IPNU/IPPNU), atau wilayah kecamatan/zona yang ingin dianalisis.',
      'Amati grafik batang/lingkaran sebaran anggota per kecamatan, tren surat masuk/keluar, progres agenda, serta grafik ketercapaian akreditasi PK.',
      'Periksa tabel rekapitulasi di bagian bawah untuk membandingkan performa antar zona atau PAC/PK secara numerik.',
      'Klik tombol Unduh PDF atau Export Excel untuk menyimpan dokumen laporan siap cetak sebagai bahan Rapat Kerja atau LPJ.',
    ],
    features: [
      {
        name: 'Grafik Analitik Interaktif',
        detail: 'Visualisasi Recharts yang menampilkan komposisi kader, aktivitas surat menyurat, serta distribusi grade organisasi secara real-time.',
      },
      {
        name: 'Filter Dinamis Per Wilayah & Periode',
        detail: 'Memungkinkan pimpinan membandingkan capaian antar kecamatan, zona, atau periode kepengurusan.',
      },
      {
        name: 'Ekspor Laporan Siap Cetak (PDF & Excel)',
        detail: 'Mengonversi ringkasan statistik dan tabel analitik menjadi berkas PDF formal maupun spreadsheet Excel.',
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
    summary: "Al-Qur'an 30 Juz standar Kemenag RI/Rasm Utsmani dengan mode List & Mushaf Full Layar, Tajwid warna, Audio 12 Qari, Asbabun Nuzul AI, serta QR Ayat.",
    overview:
      "Dirancang untuk tadarus kader dan kajian keagamaan dengan dukungan cache offline, pelacakan audio per ayat, serta riwayat sebab turunnya ayat (Asbabun Nuzul).",
    steps: [
      'Pada daftar 114 Surah, cari surah berdasarkan nama/nomor atau klik tombol Unduh Offline untuk menyimpan surah agar tetap bisa dibaca tanpa internet.',
      'Setelah membuka surah, gunakan tombol alih di kanan atas untuk memilih tampilan "List" (ayat per baris + terjemahan Indonesia) atau "Mushaf" (lembar Rasm Utsmani bersambung).',
      'Di mode Mushaf, atur ukuran huruf Arab (+/-), aktifkan/nonaktifkan warna Tajwid, lalu klik "Perbesar Full Layar" (atau tekan ESC untuk keluar) agar lembar mushaf tampil utuh layar penuh tanpa terpotong.',
      'Klik ayat mana saja pada mode Mushaf untuk mendengarkan murottal dan memunculkan kotak terjemahan cepat beserta tombol Asbabun Nuzul.',
      'Buka Pengaturan (ikon roda gigi) untuk memilih Qari (12 qari qiraah), kecepatan audio (0.5x–2x), mode ulang (Ayah/Surah), dan fitur Auto-Sync pengguliran otomatis mengikuti audio.',
    ],
    features: [
      {
        name: 'Mode List & Mode Mushaf Full Layar',
        detail: 'Membaca dengan terjemahan baris per baris (List) atau lembaran Rasm Utsmani berornamen yang dapat diperbesar layar penuh dengan kontrol zoom font.',
      },
      {
        name: 'Penandaan Tajwid Berwarna',
        detail: 'Menyorot hukum bacaan (Ghunnah, Ikhfa, Idgham, Iqlab, Qalqalah, Madda) langsung pada teks Arab lengkap dengan legenda warna.',
      },
      {
        name: 'Audio Murottal & Auto-Sync',
        detail: 'Memilih dari 12 Qari internasional, mengatur tempo putar 0.5x–2x, mengulang ayat/surah, dan otomatis menyorot ayat yang sedang dibacakan.',
      },
      {
        name: 'Asbabun Nuzul Berbasis Rujukan Muktabar',
        detail: 'Menampilkan latar belakang turunnya ayat (rujukan Lubabun Nuqul As-Suyuti & Kemenag RI) lengkap dengan tombol salin teks.',
      },
      {
        name: 'QR Code & Pemindai Ayat',
        detail: 'Membuat QR Code untuk membagikan surah atau ayat tertentu dan memindai QR ayat agar langsung melompat ke ayat tujuan.',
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
    summary: "Panduan amaliah khas Nahdlatul Ulama: Tuntunan Sholat & Wirid, Yasin & Tahlil, Maulid Barzanji & Diba'i, Sholawat, Doa Harian, dan Tasbih Digital.",
    overview:
      'Buku saku digital amaliah Ahlussunnah wal Jamaah An-Nahdliyah untuk memandu kegiatan rutin kader seperti Lailatul Ijtima, istighotsah, dan pembacaan maulid.',
    steps: [
      'Buka menu Amaliah NU (/amaliah) dan pilih kitab/kategori bacaan yang diinginkan (Tuntunan Sholat, Tahlilan, Barzanji, Diba, Sholawat, atau Doa Harian).',
      'Gunakan panel Daftar Isi atau tombol navigasi halaman Sebelumnya/Berikutnya untuk melompat langsung ke fasal/bagian tertentu.',
      'Sesuaikan kenyamanan membaca dengan toggle tampilkan/sembunyikan teks Latin dan Terjemahan Bahasa Indonesia serta tombol ukuran teks.',
      'Saat membaca wirid/dzikir, tekan panel Tasbih Digital di dalam bacaan untuk menghitung jumlah dzikir beserta tombol Reset ulang hitungan.',
    ],
    features: [
      {
        name: 'Koleksi Kitab Amaliah Lengkap',
        detail: "Mencakup bacaan Tahlil & Doa Arwah, Maulid Al-Barzanji, Maulid Ad-Diba'i, Qasidah Burdah/Sholawat, Ratib, serta Wirid Bakda Sholat.",
      },
      {
        name: 'Toggle Teks Latin & Terjemahan',
        detail: 'Memudahkan pembaca pemula maupun yang ingin fokus pada teks Arab gundul/berharakat saja.',
      },
      {
        name: 'Penghitung Tasbih Digital Interaktif',
        detail: 'Penghitung ketukan real-time untuk bacaan tasbih, tahmid, takbir, dan sholawat dengan tombol reset per sesi dzikir.',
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
    summary: 'Koleksi e-book pedoman resmi IPNU-IPPNU (PD/PRT, PO, Juklak/Juknis), integrasi arsip Google Drive, pembaca PDF internal, dan Asisten Riset "Rekan AI".',
    overview:
      'Pusat literasi digital kader yang memadukan rak buku organisasi dengan asisten AI pustakawan untuk membantu mencari pasal pedoman dan materi kaderisasi.',
    steps: [
      'Jelajahi rak buku Pedoman Organisasi atau tab arsip Google Drive, lalu gunakan kotak pencarian atau filter kategori untuk menemukan dokumen yang dicari.',
      'Klik kartu buku atau tombol "Baca PDF" untuk membuka dokumen langsung di dalam pembaca PDF terintegrasi (mendukung zoom & navigasi halaman).',
      'Klik ikon Bintang/Favorit pada buku penting agar tersimpan pada daftar bacaan favorit akun Anda.',
      'Buka panel "Rekan AI" dan ketik pertanyaan (misal: syarat pengajuan SK atau aturan masa khidmat PK), lalu kirim untuk memperoleh jawaban rujukan terstruktur secara streaming.',
    ],
    features: [
      {
        name: 'Pembaca PDF Terintegrasi',
        detail: 'Menampilkan file pedoman PDF organisasi langsung di dalam aplikasi tanpa perlu mengunduh aplikasi pembaca eksternal.',
      },
      {
        name: 'Rak Pedoman Resmi & Arsip Drive',
        detail: 'Mengelompokkan dokumen PD/PRT, Peraturan Organisasi, modul Makesta/Lakmud, dan arsip referensi IPNU-IPPNU.',
      },
      {
        name: 'Asisten Pustakawan "Rekan AI"',
        detail: 'Chatbot tanya-jawab streaming yang membantu merangkum topik keorganisasian, ke-NU-an, serta pencarian rujukan materi.',
      },
      {
        name: 'Bookmark Buku Favorit',
        detail: 'Menyimpan daftar dokumen yang sering dirujuk agar mudah dibuka kembali kapan saja.',
      },
    ],
  },
  {
    id: 'kaderisasi',
    title: 'Pengembangan Kader',
    route: '/kaderisasi',
    category: 'ibadah',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Kurikulum berjenjang kaderisasi (Makesta, Lakmud, Lakut, Diklatama), pelacakan progres materi selesai, dan akumulasi poin keaktifan kader.',
    overview:
      'Modul pembelajaran terstruktur bagi calon anggota hingga instruktur guna memastikan standar pemahaman ideologi Aswaja, ke-IPNU-IPPNU-an, dan manajemen organisasi.',
    steps: [
      'Buka menu Kaderisasi (/kaderisasi) dan pilih tab jenjang pelatihan yang sesuai (MAKESTA, LAKMUD, LAKUT, atau Non-Formal/CBP-KPP).',
      'Pilih modul materi untuk mempelajari silabus, ringkasan pokok bahasan, dan poin pembelajaran tiap sesi.',
      'Klik "Tandai Selesai" setelah mempelajari materi untuk memperbarui bilah progres jenjang dan menambah poin skill pada akun Anda.',
      'Pantau perolehan poin kader Anda di Profil Pengguna atau papan peringkat Poin Kader.',
    ],
    features: [
      {
        name: 'Kurikulum Per Jenjang Pelatihan',
        detail: 'Mengelompokkan materi wajib sesuai Pedoman Kaderisasi IPNU-IPPNU mulai tingkat dasar hingga lanjut.',
      },
      {
        name: 'Pelacak Progres Belajar Mandiri',
        detail: 'Menghitung persentase materi yang sudah diselesaikan secara persisten per akun pengguna.',
      },
      {
        name: 'Sinkronisasi Poin Skill',
        detail: 'Setiap penyelesaian modul berkontribusi pada poin keaktifan pengguna di sidebar dan Leaderboard.',
      },
    ],
  },
  {
    id: 'beasiswa',
    title: 'Program Beasiswa',
    route: '/beasiswa',
    category: 'ibadah',
    rolesLabel: 'Semua Role (Publik: /beasiswa/daftar)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Informasi program beasiswa pendidikan kader beserta tautan formulir pendaftaran online yang dapat diakses secara internal maupun publik tanpa login.',
    overview:
      'Memfasilitasi penyebaran informasi bantuan pendidikan PC IPNU-IPPNU dan pengelolaan pendaftar beasiswa secara transparan dan terdokumentasi.',
    steps: [
      'Buka menu Beasiswa (/beasiswa) untuk melihat daftar program beasiswa yang sedang dibuka, lengkap dengan kuota, tenggat waktu, dan persyaratan.',
      'Klik detail beasiswa untuk membaca syarat berkas serta menyalin tautan pendaftaran publik (/beasiswa/daftar/:beasiswaId) jika ingin dibagikan ke grup pelajar/pesantren.',
      'Klik "Daftar Sekarang" untuk mengisi formulir pendaftaran online (identitas pelajar, asal sekolah/komisariat, serta dokumen pendukung).',
      'Admin/Pengurus berwenang memverifikasi status pengajuan pendaftar (Menunggu/Lolos/Ditolak) dan mengekspor daftar pendaftar.',
    ],
    features: [
      {
        name: 'Katalog Program Beasiswa Aktif',
        detail: 'Menampilkan deskripsi program, jenjang sasaran (SLTP/SLTA/Mahasiswa), batas akhir pendaftaran, dan status penerimaan.',
      },
      {
        name: 'Formulir Pendaftaran Publik (/beasiswa/daftar)',
        detail: 'Halaman pendaftaran khusus tanpa wajib login agar calon peserta dari sekolah/desa dapat langsung mendaftar melalui tautan yang dibagikan.',
      },
      {
        name: 'Panel Seleksi & Rekap Pendaftar (Admin)',
        detail: 'Memungkinkan pengelola meninjau berkas pendaftar dan memperbarui status seleksi secara real-time.',
      },
    ],
  },
  {
    id: 'donasi',
    title: 'Donasi & Kas Organisasi',
    route: '/donasi',
    category: 'ibadah',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Kanal infak, donasi kemandirian kader, dan dukungan program operasional PC IPNU IPPNU Kabupaten Cirebon lengkap dengan informasi rekening/QRIS resmi.',
    overview:
      'Menyediakan saluran resmi dan transparan bagi kader, alumni, dan masyarakat umum untuk mendukung pendanaan kegiatan kaderisasi dan bakti sosial.',
    steps: [
      'Buka halaman Donasi (/donasi) untuk membaca program penggalangan dana aktif dan peruntukannya.',
      'Salin nomor rekening resmi atau pindai kode QRIS yang tertera pada kartu metode pembayaran.',
      'Setelah transfer selesai, catat bukti transaksi dan konfirmasikan melalui tombol/kontak bendahara atau sekretariat yang disediakan di halaman.',
    ],
    features: [
      {
        name: 'Informasi Program & Target Donasi',
        detail: 'Merinci alokasi penggunaan dana untuk kegiatan kaderisasi, santunan, maupun operasional organisasi.',
      },
      {
        name: 'Salin Rekening & QRIS Instan',
        detail: 'Tombol salin nomor rekening satu klik serta tampilan kode pembayaran resmi untuk meminimalkan salah transfer.',
      },
    ],
  },
  {
    id: 'agenda',
    title: 'Buku Agenda & Kalender',
    route: '/agenda',
    category: 'administrasi',
    rolesLabel: 'Lihat: Semua · Tambah Agenda: PR, PK, PAC, PC, Admin',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Manajemen jadwal kegiatan organisasi dengan penyusun Rundown AI otomatis maupun manual, editor sesi penuh, ekspor .ICS/Google Calendar, pengingat 30 menit, serta QR Presensi dinamis.',
    overview:
      'Pusat penjadwalan kegiatan resmi dari tingkat Ranting hingga Cabang. Setiap agenda yang dibuat langsung terhubung ke modul Presensi QR dan mengirim notifikasi ke pengguna.',
    steps: [
      'Gunakan kolom pencarian dan filter kategori (Semua, Kaderisasi, Rapat, PHBI, Konferensi) untuk memantau agenda yang akan datang maupun sedang berlangsung.',
      'Untuk menjadwalkan satu acara langsung: klik "+ Tambah Manual", isi judul, kategori, tingkatan penyelenggara (PR/PK/PAC/PC), tanggal, jam mulai-selesai, venue, dan deskripsi, lalu klik Simpan Agenda.',
      'Untuk menyusun jadwal multi-sesi/multi-hari secara otomatis: klik "Susun Draf Rundown (AI)", pilih preset resmi (MAKESTA, LAKMUD, DIKLATAMA, KONFERANCAB, RAKER, PELANTIKAN, HARLAH, atau Kustom), atur wilayah/durasi 1–7 hari, lalu klik "Susun Draf Rundown (AI)" (atau gunakan tombol "Susun Manual Sendiri" jika ingin menyusun dari awal tanpa AI).',
      'Tinjau hasil draf rundown: klik "Edit" pada tiap sesi untuk mengubah judul/jam/pemateri/lokasi, geser urutan atas-bawah, duplikat atau tambah sesi baru, urutkan berdasarkan jam, salin teks ke WhatsApp, atau unduh file .ICS, lalu klik "Simpan Semua" untuk menyimpannya ke database agenda & menyiarkan notifikasi.',
      'Pada setiap kartu agenda, klik "QR Dinamis" untuk membuka QR Presensi, klik "+ Google Calendar" / ikon Unduh .ICS untuk menyimpan jadwal ke kalender pribadi, klik "Ingatkan" untuk alarm notifikasi 30 menit sebelum mulai, atau klik "Bagikan".',
    ],
    features: [
      {
        name: 'Penyusun Draf Rundown (AI) & Editor Sesi',
        detail: 'Menghasilkan draf jadwal terstruktur 1–7 hari sesuai preset kaderisasi IPNU-IPPNU lengkap dengan editor per sesi (tambah, duplikat, edit jam/lokasi, geser urutan, urutkan otomatis, salin teks WA).',
      },
      {
        name: 'Susun Manual Sendiri (Tanpa AI)',
        detail: 'Membuat kerangka awal sesi registrasi dan pembukaan secara instan yang bisa ditambah dan diedit sendiri oleh panitia kapan pun.',
      },
      {
        name: 'Sinkronisasi Google Calendar & Ekspor .ICS',
        detail: 'Mendukung ekspor massal maupun per agenda ke format .ics (Google Calendar/Outlook) serta tautan langsung tambah jadwal ke Google Calendar.',
      },
      {
        name: 'QR Presensi Dinamis & Ringkasan Acara',
        detail: 'Setiap agenda memiliki tombol "QR Dinamis" yang langsung menampilkan kode QR absensi serta tautan ke halaman ringkasan acara publik.',
      },
      {
        name: 'Pengingat Lokal 30 Menit & Broadcast Notifikasi',
        detail: 'Pengguna dapat mengaktifkan alarm browser 30 menit sebelum acara, sementara pembuatan agenda baru otomatis mengirim notifikasi real-time.',
      },
    ],
    tips: 'Setiap agenda baru yang Anda simpan otomatis menayangkan pemberitahuan pada ikon lonceng dan tab Pembaruan Otomatis di menu Panduan.',
    relatedCategories: ['AGENDA'],
  },
  {
    id: 'presensi',
    title: 'Presensi QR & Kehadiran',
    route: '/presensi',
    category: 'administrasi',
    rolesLabel: 'Semua Role (Publik: /presensi/public/:agendaId)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Sistem absensi kegiatan berbasis QR Code agenda & KTA, link presensi publik tanpa wajib login, check-in mandiri, dan ekspor daftar hadir Excel/PDF.',
    overview:
      'Menghilangkan daftar hadir kertas dengan pencatatan kehadiran real-time per agenda yang dapat diisi lewat scan QR maupun tautan publik.',
    steps: [
      'Buka menu Presensi QR (/presensi) lalu pilih agenda kegiatan aktif dari daftar atau dropdown di bagian atas.',
      'Untuk panitia penyelenggara: tampilkan layar QR Presensi di proyektor/meja registrasi atau klik "Salin Link Publik" (/presensi/public/:agendaId) agar peserta tanpa akun bisa langsung check-in.',
      'Untuk peserta/kader: lakukan check-in dengan memindai QR acara melalui tombol "Scan QR" atau isi formulir hadir (atau scan KTA anggota di meja registrasi).',
      'Pantau daftar hadir yang masuk secara live beserta waktu kedatangan, asal delegasi/instansi, dan status keanggotaannya.',
      'Setelah kegiatan selesai, klik tombol "Export Excel" atau "Cetak PDF" untuk mengunduh laporan daftar hadir resmi serta buka Ringkasan Acara (/event-summary/:agendaId).',
    ],
    features: [
      {
        name: 'QR Code & Tautan Presensi Publik',
        detail: 'Menghasilkan QR acara dan URL publik yang dapat dibuka peserta baru/tamu undangan langsung dari browser HP tanpa harus login aplikasi.',
      },
      {
        name: 'Check-In KTA & Input Manual Panitia',
        detail: 'Mendukung pemindaian QR pada KTA Digital kader maupun pencatatan kehadiran manual oleh petugas meja registrasi.',
      },
      {
        name: 'Rekap Kehadiran Real-Time & Ekspor',
        detail: 'Daftar peserta langsung terurut sesuai jam masuk dan siap diunduh ke format spreadsheet Excel maupun PDF resmi.',
      },
    ],
    relatedCategories: ['AGENDA'],
  },
  {
    id: 'scan-qr',
    title: 'Pindai QR Cepat (Global Scanner)',
    route: '/presensi',
    category: 'administrasi',
    rolesLabel: 'Semua Role (Tombol Header & Sidebar)',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Pemindai kamera QR serbaguna yang tersedia di header atas dan sidebar kiri untuk memindai QR absensi acara, KTA anggota, maupun verifikasi keabsahan surat.',
    overview:
      'Mempercepat navigasi kamera tanpa harus membuka menu tertentu terlebih dahulu—cukup satu klik dari halaman mana saja.',
    steps: [
      'Klik tombol "Scan QR" pada header kanan atas atau tombol "Pindai QR" di bagian paling atas sidebar kiri.',
      'Izinkan akses kamera browser saat diminta oleh perangkat Anda.',
      'Arahkan kotak bidik kamera ke kode QR Presensi Acara, QR KTA Anggota, atau QR Verifikasi Surat Keluar.',
      'Sistem otomatis mengenali jenis kode QR dan langsung mengarahkan Anda ke halaman presensi, detail anggota, atau halaman validasi surat (/verify).',
    ],
    features: [
      {
        name: 'Akses Global Dari Semua Halaman',
        detail: 'Selalu tersedia di bar atas maupun drawer navigasi mobile tanpa perlu meninggalkan halaman kerja sebelumnya.',
      },
      {
        name: 'Deteksi Pintar Multi-Format QR',
        detail: 'Membedakan secara otomatis tautan presensi kegiatan, format QR KTA anggota, dan URL verifikasi keaslian surat.',
      },
    ],
    relatedCategories: ['AGENDA'],
  },
  {
    id: 'templates',
    title: 'Template Surat Resmi',
    route: '/templates',
    category: 'administrasi',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR',
    allowedRoles: ADMINISTRATION_ROLES,
    summary: 'Pembuat surat resmi standar PD/PRT & PO Persuratan IPNU-IPPNU lengkap dengan penomoran otomatis, pilih kop PC/PAC/PK/PR, TTD Digital maupun Upload TTD, pratinjau PDF, dan QR Verifikasi.',
    overview:
      'Memastikan seluruh tingkatan (PC, PAC, PK, hingga PR) menerbitkan surat resmi dengan kop, kode indeks (01–08), format penanggalan, dan tanda tangan sesuai pedoman administrasi.',
    steps: [
      'Buka menu Template Surat (/templates), filter berdasarkan kategori (Internal, Eksternal, Kepanitiaan, Dokumen, SK, Mandat) atau cari nama template, lalu klik "Gunakan Template".',
      'Pilih Banom (IPNU, IPPNU, atau BERSAMA), Tingkatan Pimpinan pengirim (PC/PAC/PK/PR sesuai wewenang role Anda), Kecamatan/Desa/Sekolah asal, serta masukkan nomor urut & kode indeks surat.',
      'Lengkapi penerima tujuan, lampiran, perihal, tanggal masehi/hijriah, dan sunting paragraf isi surat jika diperlukan (template kategori SK / indeks 01 khusus PC atau Admin).',
      'Pada bagian Penandatangan (Ketua & Sekretaris, atau Ketua & Sekretaris Panitia): masukkan Nama & NIA, lalu pilih menggambar tanda tangan langsung lewat tombol "TTD Digital" ATAU unggah gambar tanda tangan Anda menggunakan tombol "Upload TTD" (otomatis membersihkan latar belakang putih agar transparan rapi di PDF).',
      'Klik "Pratinjau & Cetak PDF" untuk memeriksa hasil akhir surat lengkap dengan kop resmi dan QR Code keabsahan (/verify), lalu simpan atau catat ke Surat Keluar.',
    ],
    features: [
      {
        name: 'Bank Format Surat Terstandarisasi',
        detail: 'Puluhan format baku mulai dari SK Pengesahan, SRP, Undangan Rapat, Surat Tugas/Mandat, Dispensasi, Permohonan Dana, hingga Surat Pengantar LPJ.',
      },
      {
        name: 'Penegakan Wewenang Hierarki (PC/PAC/PK/PR)',
        detail: 'Mengatur hak penerbitan sesuai tingkatan akun; surat keputusan (SK indeks 01) otomatis dikunci khusus PC dan Admin.',
      },
      {
        name: 'TTD Digital Pad & Upload TTD Transparan',
        detail: 'Penandatangan dapat menggambar tanda tangan langsung di kanvas sentuh/mouse ATAU mengunggah gambar TTD (PNG/JPG) yang diproses otomatis agar menyatu bersih di dokumen.',
      },
      {
        name: 'Generator PDF Formal & QR Verifikasi',
        detail: 'Mencetak surat berlogo resmi IPNU/IPPNU dengan nomor surat otomatis serta QR Code yang terhubung ke halaman verifikasi publik /verify.',
      },
    ],
    tips: 'Saat menggunakan fitur Upload TTD, gunakan foto tanda tangan di kertas putih polos dengan pencahayaan terang agar penghapusan latar belakang otomatis menghasilkan goresan tinta yang tajam.',
    relatedCategories: ['PERSURATAN'],
  },
  {
    id: 'surat-masuk',
    title: 'Surat Masuk',
    route: '/surat-masuk',
    category: 'administrasi',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR',
    allowedRoles: ADMINISTRATION_ROLES,
    summary: 'Pencatatan agenda surat masuk, unggah berkas scan PDF/dokumen, klasifikasi urgensi, alur status disposisi/tinjauan (Diterima/Ditolak/Revisi), serta notifikasi pengirim.',
    overview:
      'Mengelola seluruh korespondensi yang diterima organisasi agar setiap surat tercatat rapi, memiliki lampiran digital aman, dan terpantau tindak lanjutnya.',
    steps: [
      'Buka menu Surat Masuk (/surat-masuk) dan gunakan pencarian nomor/asal surat atau filter klasifikasi (Biasa, Segera, Penting) dan status tinjauan.',
      'Untuk mencatat surat baru: klik "+ Catat Surat Masuk", masukkan nomor surat, tanggal terima, pengirim, perihal, tingkat urgensi, dan unggah lampiran scan PDF/DOCX (maks 5MB).',
      'Klik baris surat untuk membaca ringkasan isi, mengunduh atau melihat pratinjau lampiran dokumen, serta memeriksa riwayat audit.',
      'Khusus Admin/Peninjau berwenang: ubah status tinjauan surat menjadi Diterima, Revisi, atau Ditolak beserta catatan disposisi; sistem otomatis mengirim notifikasi hasil review ke pengirim.',
    ],
    features: [
      {
        name: 'Buku Agenda Digital & Filter Klasifikasi',
        detail: 'Mengurutkan dan menyaring surat masuk berdasarkan prioritas (Biasa/Segera/Penting), tanggal, maupun status disposisi.',
      },
      {
        name: 'Lampiran Dokumen Terintegrasi',
        detail: 'Menyimpan file scan surat (PDF/gambar/DOCX) sehingga pengurus tidak perlu mencari map fisik saat rapat koordinasi.',
      },
      {
        name: 'Status Review & Notifikasi Real-Time',
        detail: 'Pembaruan status Diterima/Revisi/Ditolak otomatis memicu pemberitahuan pada ikon lonceng pengguna terkait.',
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
    summary: 'Arsip terpusat seluruh surat yang diterbitkan organisasi lengkap dengan penomoran baku, kode QR verifikasi keaslian publik (/verify), cetak ulang PDF, dan Audit Trail.',
    overview:
      'Menjamin setiap surat keluar memiliki rekam jejak resmi dan dapat diverifikasi keasliannya oleh sekolah, instansi pemerintah, maupun MWC/PCNU melalui QR Code.',
    steps: [
      'Buka menu Surat Keluar (/surat-keluar) untuk melihat daftar seluruh surat resmi yang telah dibuat atau diarsipkan beserta statusnya.',
      'Gunakan kolom pencarian untuk melacak nomor surat, tujuan instansi, atau perihal surat tertentu.',
      'Klik tombol "Lihat/Pratinjau" atau "Cetak PDF" untuk membuka ulang dokumen resmi, atau klik ikon "QR Verifikasi" untuk menyalin/membuka tautan publik /verify/:id.',
      'Gunakan tombol "Riwayat Audit" (Audit Trail) untuk memeriksa siapa yang menerbitkan, memperbarui, atau meninjau dokumen surat tersebut.',
    ],
    features: [
      {
        name: 'Validasi Keaslian Publik (/verify)',
        detail: 'Halaman terbuka tanpa login tempat pihak luar dapat memindai QR surat atau memasukkan nomor surat untuk memastikan dokumen asli dan sah.',
      },
      {
        name: 'Pencatatan Nomor & Indeks Terstruktur',
        detail: 'Menjaga konsistensi urutan nomor surat keluar per periode kepengurusan agar tidak terjadi duplikasi nomor.',
      },
      {
        name: 'Audit Trail Administrasi',
        detail: 'Merekam jejak waktu pembuatan dan perubahan dokumen surat guna akuntabilitas sekretaris dan pimpinan.',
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
    summary: 'Sistem pembinaan dan akreditasi Pimpinan Komisariat (PK) berbasis 5 Pilar, akreditasi Grade A–D, pelaporan kendala mandiri PK, serta catatan bimbingan PC/Koorzon.',
    overview:
      'CORE adalah mesin evaluasi menyeluruh Departemen PPK untuk memetakan kesehatan tiap PK (SLTP/SLTA/Ponpes) yang terhubung langsung ke Master PK, Anggota, Visitasi, dan Leaderboard.',
    steps: [
      'Pilih tab "Kondisi & Ekosistem PK" untuk memantau daftar lengkap lembaga PK beserta jumlah anggota, status SK, rating visitasi, dan grade akreditasi terkini.',
      'Jika Anda pengurus PK: buka tab "Evaluasi & Laporan Mandiri" atau klik "Ajukan Laporan Mandiri" pada PK Anda untuk mengisi skor 5 Pilar (Legalitas & SK, Kesekretariatan, Kaderisasi, Program Kerja, Pelaporan/Keuangan) beserta kendala di sekolah/pesantren.',
      'Jika Anda PC/Koorzon/Admin: tinjau ajuan evaluasi PK, sesuaikan nilai verifikasi 5 pilar, klik "Simpan & Verifikasi" agar nilai resmi mengunci Grade (A/B/C/D) dan memperbarui Leaderboard CORE.',
      'Gunakan tab "Catatan Bimbingan & RTL" untuk menuliskan arahan solusi konkret, target Rencana Tindak Lanjut (RTL), dan batas waktu pendampingan bagi PK prioritas binaan.',
    ],
    features: [
      {
        name: 'Tab 1 — Kondisi & Ekosistem PK',
        detail: 'Menampilkan ringkasan kondisi seluruh PK (sudah SK, belum SK, aktif kaderisasi, butuh pendampingan) tersinkron dari Master PK & Anggota.',
      },
      {
        name: 'Tab 2 — Evaluasi 5 Pilar & Akreditasi Grade A–D',
        detail: 'Formulir skoring terstandarisasi dengan pemisahan status Draft, Diajukan PK, dan Terverifikasi PC/Admin yang otomatis menghitung bobot nilai dan predikat Grade.',
      },
      {
        name: 'Tab 3 — Catatan Bimbingan & Matriks Kendala',
        detail: 'Mencatat keluhan lapangan PK (izin sekolah, kekurangan kader, kekosongan pengurus) beserta arahan RTL dari pembina/Koorzon.',
      },
    ],
    tips: 'Pastikan data Master PK dan Data Visitasi selalu diperbarui karena keduanya otomatis tampil sebagai referensi silang saat verifikasi Modul CORE.',
    relatedCategories: ['KOORDINASI_ORGANISASI'],
  },
  {
    id: 'core-rules',
    title: 'Tata Aturan CORE (Pedoman PK)',
    route: '/core-rules',
    category: 'manajemen',
    rolesLabel: 'Semua Role',
    allowedRoles: ALL_AUTHENTICATED_ROLES,
    summary: 'Pedoman resmi 6 bagian Departemen PPK tentang standar pengelolaan Pimpinan Komisariat, bobot penilaian 5 Pilar, tata cara visitasi, matriks kendala, dan reward-punishment.',
    overview:
      'Menjadi kitab rujukan tata aturan baku agar pengurus PK, PAC, Koorzon, maupun tim evaluator PC memiliki standar penilaian yang seragam dan objektif.',
    steps: [
      'Buka menu Tata Aturan CORE (/core-rules); di desktop, gunakan Daftar Isi pada sidebar kiri untuk melompat langsung ke bagian aturan yang ingin dibaca.',
      'Pelajari Bagian 1–2 untuk memahami standar legalitas SK, tata arsip sekretariat, serta rincian bobot penilaian 5 Pilar Akreditasi.',
      'Rujuk Bagian 3–4 sebelum melaksanakan supervisi lapangan atau ketika menghadapi kendala izin sekolah/penurunan kader melalui Matriks Solusi Kendala.',
      'Periksa Bagian 5–6 untuk memahami pembagian peran antara PK, PAC, Koorzon, dan PC serta skema penghargaan/pembinaan khusus.',
    ],
    features: [
      {
        name: 'Navigasi Daftar Isi Otomatis di Sidebar',
        detail: 'Saat berada di halaman /core-rules, sidebar kiri otomatis memunculkan daftar isi 6 pasal utama agar navigasi membaca terasa cepat.',
      },
      {
        name: 'Matriks Kendala & Solusi Resmi',
        detail: 'Tabel rujukan cepat berisi solusi terstandar untuk masalah umum di sekolah negeri, swasta, madrasah, maupun pesantren.',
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
    summary: 'Papan peringkat performa Pimpinan Komisariat (PK) dan rata-rata capaian Zona Koorzon berdasarkan skor terverifikasi Modul CORE dan Visitasi, plus tab Poin Kader untuk Admin.',
    overview:
      'Mendorong kompetisi sehat antar komisariat dan zona sekaligus memudahkan pimpinan memetakan wilayah mana yang unggul maupun yang membutuhkan pendampingan intensif.',
    steps: [
      'Buka Leaderboard CORE (/leaderboard) untuk melihat podium 3 besar PK terbaik dan daftar peringkat lengkap di bawahnya.',
      'Gunakan filter Zona Koorzon dan Banom (Semua/IPNU/IPPNU) untuk membandingkan kinerja antar sekolah di wilayah tertentu.',
      'Ubah pengurutan antara mode "Terbaik" (skor tertinggi) atau "Prioritas Binaan" (skor terendah yang butuh supervisi segera).',
      'Beralih ke tab Peringkat Zona untuk melihat rata-rata skor kolektif tiap Zona 1–7, atau tab Poin Kader (khusus Admin) untuk melihat keaktifan anggota.',
    ],
    features: [
      {
        name: 'Peringkat PK & Rata-Rata Zona Real-Time',
        detail: 'Setiap hasil verifikasi di Modul CORE dan nilai Visitasi langsung memperbarui posisi peringkat tanpa input ulang.',
      },
      {
        name: 'Filter Zona, Banom & Mode Prioritas Binaan',
        detail: 'Membantu Koorzon dan PC menemukan lembaga berprestasi maupun PK yang perlu segera dikunjungi.',
      },
      {
        name: 'Tab Poin Keaktifan Kader (Admin)',
        detail: 'Menampilkan peringkat perolehan poin kaderisasi dan keaktifan individu kader secara internal bagi pengelola.',
      },
    ],
  },
  {
    id: 'ruang-kerja',
    title: 'Ruang Kerja Kepengurusan (Workspace SK)',
    route: '/ruang-kerja',
    category: 'manajemen',
    rolesLabel: 'Pengurus SK Aktif · Terbitkan SK: Admin, Dev, Sekretaris PC',
    allowedRoles: PIMPINAN_DIRECTORY_ROLES,
    summary: 'Ruang kerja terpadu berbasis SK Kepengurusan untuk PC, PAC, PK, PR, dan PAR dengan 9 modul kerja (Profil & QR SK, Struktur & Reshuffle/PAW, Data Kepengurusan & Anggota Dual-NIA, Log Kebijakan, Program Kerja, Kokpit Koorzon, Kesekretariatan, Kebendaharaan, dan Kompilasi LPJ Otomatis).',
    overview:
      'Setiap tingkatan kepengurusan bekerja dalam ruang kerja terpisah sesuai SK resmi. Masa khidmat dan hitung mundur SK dihitung otomatis mengikuti pedoman organisasi (PK & PAR: 1 tahun; PC, PAC & PR: 2 tahun), lengkap dengan halaman verifikasi QR SK publik (/verify).',
    steps: [
      'Aktivasi awal (khusus Admin, Developer, atau Sekretaris/Sekjen PC): buka menu Ruang Kerja Pimpinan (/ruang-kerja) lalu klik "Terbitkan & Unggah SK Kepengurusan". Pilih Banom (IPNU/IPPNU), Tingkatan (PC/PAC/PK/PR/PAR), Nama Lembaga, Nomor SK, Tanggal Mulai SK (Tanggal Berakhir dihitung otomatis: +1 tahun untuk PK/PAR atau +2 tahun untuk PC/PAC/PR), lalu unggah file PDF SK atau tempel teks susunan "Jabatan : Nama" agar akun & NIA kader tertaut otomatis.',
      'Masuk & berpindah ruang kerja: gunakan pemilih "Workspace Switcher" di bar atas atau sidebar untuk beralih antara "Akun Personal" dan "Ruang Kerja Pimpinan" yang aktif pada akun Anda.',
      'Kelola Profil, QR SK & Berkas SK Asli: buka tab "Profil & Legalitas" untuk memantau status Hitung Mundur SK, menyalin atau mengunduh QR Code Verifikasi SK Kepengurusan (/verify?workspace=...&sk=...), serta mengunggah dokumen PDF SK asli agar dapat diperiksa publik saat QR dipindai.',
      'Perbarui Struktur, Data Anggota & Program: gunakan tab "Struktur & Reshuffle" untuk mengedit Tupoksi atau melakukan Reshuffle/PAW tanpa menghapus riwayat kinerja pengurus lama; buka tab "Data Kepengurusan & Anggota" untuk melihat identitas pengurus SK (termasuk Dual-NIA Kader vs Pelindung non-NIA pihak sekolah/pesantren), memfilter status/kaderisasi, dan mengekspor Excel.',
      'Catat Kebijakan, Persuratan, Kas & Susun LPJ: catat ketetapan rapat di "Log Kebijakan Pimpinan", kelola proker di "Program Kerja", terbitkan surat ber-kop tunggal terkunci di "Kesekretariatan (Sekretaris)", catat buku kas di "Kebendaharaan & Kas (Bendahara)", pantau radar pembinaan di "Kokpit Koorzon & Wilayah" (khusus Koorzon, Admin & Developer), dan susun laporan akhir periode melalui "Kompilasi LPJ Otomatis".',
    ],
    features: [
      {
        name: 'Workspace Switcher & Penerbitan SK',
        detail: 'Memisahkan konteks kerja pribadi dengan ruang kerja lembaga; penerbitan SK baru dikhususkan bagi Admin, Developer, dan Sekretaris PC dengan pencocokan otomatis nama/NIA akun.',
      },
      {
        name: 'Profil & Legalitas + Hitung Mundur SK',
        detail: 'Menampilkan pedoman PP IPNU (7354) / PP IPPNU (7455), hitung mundur masa khidmat akurat sesuai tingkatan (1 tahun PK/PAR; 2 tahun PC/PAC/PR), unggah PDF SK asli, dan QR Code verifikasi publik (/verify).',
      },
      {
        name: 'Struktur & Reshuffle / PAW Berversi',
        detail: 'Mengelola Pengurus Harian, Departemen, Badan (CBP/KPP), Lembaga, serta Pelindung/Pembina; proses Reshuffle/PAW menaikkan sk_version sambil mengarsipkan rekam jejak pengurus sebelumnya.',
      },
      {
        name: 'Data Kepengurusan & Anggota (Dual-NIA & Pelindung)',
        detail: 'Menampilkan pengurus SK dan direktori anggota lengkap beserta kartu identitas, pemisahan NIA Kabupaten Cirebon (otomatis Caruban Core) dan NIA Pusat (PP) opsional, serta pemisahan data Pelindung (Kepala Sekolah/Kyai/Pesantren) tanpa NIA IPNU/IPPNU.',
      },
      {
        name: 'Log Kebijakan Pimpinan & Program Kerja',
        detail: 'Mendokumentasikan ketetapan forum resmi (Rapat Harian, Pleno, Rapim, Raker, Konferensi/Rapat Anggota) dan melacak realisasi program kerja, anggaran, serta dokumentasi.',
      },
      {
        name: 'Kokpit Koorzon & Wilayah (Akses Khusus)',
        detail: 'Tab radar pembinaan zona dan visitasi wilayah yang hanya tampil bagi akun Koordinator Zona (Koorzon), Admin Utama, dan Developer.',
      },
      {
        name: 'Kesekretariatan, Kebendaharaan & Kompilasi LPJ',
        detail: 'Menyediakan modul surat terkunci sesuai banom/tingkatan (Sekretaris & Ketua validator), buku kas & realisasi anggaran (Bendahara), hingga generator kompilasi LPJ akhir masa khidmat termasuk arsip PAW.',
      },
    ],
    tips: 'Masa akses edit Sekretaris/Wakil Admin mengikuti rentang tanggal SK yang berlaku; apabila masa khidmat PK/PAR terlanjur tercatat 2 tahun pada data lama, gunakan tombol sinkronisasi tanggal baku di tab Profil & Legalitas.',
    relatedCategories: ['KOORDINASI_ORGANISASI', 'PERSURATAN', 'DATABASE'],
  },
  {
    id: 'database-pimpinan',
    title: 'Database Pimpinan',
    route: '/database-pimpinan',
    category: 'manajemen',
    rolesLabel: 'Admin, Dev, PC, PAC, PK, PR, Pengurus',
    allowedRoles: PIMPINAN_DIRECTORY_ROLES,
    summary: 'Direktori struktur fungsionaris dan pengurus aktif di tingkat PC, PAC, PK, dan PR se-Kabupaten Cirebon beserta masa khidmat dan kontaknya.',
    overview:
      'Memudahkan koordinasi struktural antar tingkatan pimpinan agar sekretaris atau panitia acara dapat langsung menghubungi Ketua/Sekretaris wilayah sasaran.',
    steps: [
      'Masuk ke Database Pimpinan (/database-pimpinan) menggunakan akun berstatus Pengurus/Pimpinan ke atas.',
      'Cari nama pengurus, jabatan (Ketua, Sekretaris, Departemen), tingkatan (PC/PAC/PK/PR), atau kecamatan pada kolom pencarian & filter.',
      'Klik kartu pimpinan untuk melihat rincian masa khidmat, asal lembaga/wilayah, dan kontak WhatsApp terenkripsi yang tersedia.',
      'Khusus Admin/Developer: tambah atau perbarui data pengurus hasil konferensi/rapat anggota serta pastikan kesesuaian SK masa khidmatnya.',
    ],
    features: [
      {
        name: 'Direktori Pengurus Lintas Tingkatan',
        detail: 'Menghimpun struktur PC, PAC Kecamatan, PK Sekolah/Ponpes, hingga PR Desa dalam satu tempat pencarian cepat.',
      },
      {
        name: 'Filter Jabatan, Banom & Masa Khidmat',
        detail: 'Menampilkan status periode aktif kepengurusan sehingga kontak yang dihubungi selalu pengurus berjalan.',
      },
      {
        name: 'Penyimpanan Data Pribadi Terenkripsi',
        detail: 'Nomor kontak dan data sensitif pengurus dilindungi enkripsi AES-256 dan hanya didekripsi oleh sesi pengguna berwenang.',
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
    summary: 'Halaman akun pribadi yang tertata ringkas: KTA Digital & QR Presensi, identitas Banom & Tingkatan terkunci, penautan NIA, tema tampilan, biometrik, dan instalasi PWA.',
    overview:
      'Menjadi pusat identitas kader selama menggunakan Caruban Core, sekaligus jembatan sinkronisasi antara akun login dengan record anggota di database.',
    steps: [
      'Buka Profil Pengguna (/profile) dari ikon avatar di pojok kanan atas untuk memeriksa nama, role aktif, NIA, Banom (IPNU/IPPNU), Tingkatan, dan Asal Pimpinan.',
      'Jika KTA Digital belum muncul padahal data Anda sudah ada di Data Anggota, masukkan NIA pada kotak "Tautkan NIA" lalu klik Hubungkan agar KTA dan QR Presensi tampil otomatis.',
      'Klik "Perbesar QR" atau "Unduh KTA" untuk menyimpan kartu anggota maupun kode QR check-in presensi kegiatan.',
      'Perbarui foto profil, nama tampilan, nomor WhatsApp, alamat, atau minat bakat, lalu klik "Simpan Perubahan" (catatan: Banom, Tingkatan & Asal Wilayah terkunci setelah diisi dan hanya bisa diubah oleh Admin).',
      'Di bagian keamanan & perangkat, aktifkan login sidik jari/FaceID (Biometrik), pilih mode tema (Terang/Gelap/Sistem), atau klik Pasang Aplikasi (PWA/APK) untuk akses cepat dari layar utama HP.',
    ],
    features: [
      {
        name: 'KTA Digital & Penautan NIA Otomatis',
        detail: 'Menampilkan KTA resmi dari record Data Anggota secara real-time, lengkap dengan QR Code presensi dan tombol perbesar/unduh.',
      },
      {
        name: 'Kunci Integritas Asal Pimpinan',
        detail: 'Melindungi keabsahan asal PC/PAC/PK/PR & Banom pengguna agar tidak berubah sembarangan setelah pendaftaran (perubahan resmi melalui Admin).',
      },
      {
        name: 'Login Biometrik Perangkat (WebAuthn)',
        detail: 'Mendaftarkan sidik jari atau pengenalan wajah perangkat untuk proses masuk ulang yang lebih cepat dan aman.',
      },
      {
        name: 'Kalender Kontribusi & Unduh PWA',
        detail: 'Menunjukkan rekam aktivitas kaderisasi serta panduan instalasi aplikasi web progresif (PWA) di Android/iOS/Desktop.',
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
    summary: 'Pusat preferensi tampilan (Terang/Gelap/Sistem), pemilihan latar belakang seluruh menu (Foto Pendiri, Logo IPNU–IPPNU, atau Polos), pengingat tugas lokal, dan izin notifikasi.',
    overview:
      'Memungkinkan setiap pengguna menyesuaikan estetika antarmuka Caruban Core dan memastikan pengingat jadwal serta notifikasi siaran berjalan optimal di perangkat.',
    steps: [
      'Buka Pengaturan (/pengaturan) melalui bagian bawah sidebar kiri.',
      'Pilih Mode Tema (Terang, Gelap, atau Ikuti Sistem) serta Gaya Latar Belakang seluruh halaman (Foto Muassis/Pendiri NU seperti halaman login, Motif Logo IPNU–IPPNU, atau Polos Minimalis).',
      'Atur preferensi Pemberitahuan (Email/Push Browser) dan berikan izin notifikasi perangkat bila statusnya masih non-aktif.',
      'Tambahkan pengingat tugas lokal (deadline administrasi atau jadwal visitasi) jika ingin menerima notifikasi pengingat otomatis dari aplikasi.',
    ],
    features: [
      {
        name: 'Kustomisasi Tema & Latar Seluruh Menu',
        detail: 'Mengganti nuansa warna terang/gelap serta latar belakang heritage Foto Pendiri, Logo IPNU–IPPNU, atau Polos yang langsung diterapkan ke seluruh menu.',
      },
      {
        name: 'Manajer Pengingat Jadwal Lokal',
        detail: 'Menyimpan pengingat waktu deadline surat atau jadwal kunjungan yang akan memicu notifikasi browser saat waktunya tiba.',
      },
      {
        name: 'Kontrol Izin Notifikasi Browser',
        detail: 'Menguji dan mengaktifkan izin notifikasi sistem agar pengumuman agenda baru dan review surat muncul seketika.',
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
    summary: 'Manual book interaktif seluruh modul aplikasi: alur Login & Daftar, peta hak akses tiap role, panduan alur & fitur semua menu, standar form, FAQ, Pembaruan Otomatis, serta ekspor PDF.',
    overview:
      'Dokumentasi resmi yang tersambung langsung dengan sistem notifikasi Firestore sehingga perubahan fitur atau siaran pengumuman baru otomatis tercatat di dalam panduan.',
    steps: [
      'Gunakan kotak pencarian di bagian atas untuk mencari kata kunci menu, tombol fitur, role (PC/PAC/PK/PR), atau kendala yang Anda hadapi.',
      'Telusuri 6 tab utama: Login & Daftar, Role & Hak Akses, Semua Menu (lengkap dengan Alur Penggunaan & Fungsi Tiap Fitur), Panduan Form, Pembaruan Otomatis, dan Bantuan (FAQ).',
      'Pada tab "Semua Menu", saring daftar modul berdasarkan Kategori (Utama & Peta, Layanan & Ibadah, Administrasi, Manajemen & Akun) atau Filter Role Masuk Anda.',
      'Klik tombol "Unduh PDF Manual" di pojok kanan atas kapan saja untuk menyimpan buku panduan versi terbaru secara offline.',
    ],
    features: [
      {
        name: 'Panduan Menu Berbasis Alur & Fitur Rinci',
        detail: 'Setiap menu diuraikan langkah demi langkah penggunaannya beserta rincian fungsi tombol, filter, tab, dan keterkaitan datanya.',
      },
      {
        name: 'Auto-Sync Pemberitahuan Sistem',
        detail: 'Menarik pembaruan notifikasi organisasi secara live ke tab Pembaruan Otomatis serta menandai pembaruan terbaru pada kartu menu terkait.',
      },
      {
        name: 'Generator Buku Manual PDF Terbaru',
        detail: 'Menyusun seluruh isi panduan (Login, Role, Seluruh Menu beserta Alur & Fitur, dan Info Pembaruan terkini) menjadi file PDF siap cetak.',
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
    summary: 'Panel otorisasi akun pengguna: memverifikasi asal PC/PAC/PK/PR & Banom pendaftar, menetapkan Role RBAC & izin granular, meninjau WAF Anti-DDoS, serta Deep Audit enkripsi.',
    overview:
      'Pusat kendali keamanan dan tata kelola pengguna agar setiap pengurus hanya mengakses modul yang sesuai dengan SK dan tingkatan kepengurusannya.',
    steps: [
      'Buka panel Admin & Hak Akses (/admin/users) melalui menu Manajemen & Core.',
      'Gunakan filter Banom (IPNU/IPPNU), filter Role/Tingkatan (PC/PAC/PK/PR/User), atau kotak pencarian untuk memeriksa akun baru yang mendaftar maupun pengguna aktif.',
      'Klik "Kelola Izin" pada akun target untuk meninjau asal pimpinan pendaftar, menyamakan Role RBAC resminya (misal menaikkan dari user ke PAC/PK/PR), serta mengatur izin modul spesifik bila diperlukan.',
      'Pantau tab/panel Keamanan (WAF & Deep Audit) untuk memeriksa statistik blokir serangan siber, membuka blokir IP bila perlu, dan memastikan koleksi members/pimpinan tetap terenkripsi AES-256.',
    ],
    features: [
      {
        name: 'Verifikasi Asal Wilayah & Manajemen Role RBAC',
        detail: 'Menampilkan data asli PC/PAC/PK/PR dan Banom pendaftar serta alat ubah role dan persetujuan izin akses lintas modul.',
      },
      {
        name: 'Monitor Shield WAF & Anti-Brute-Force',
        detail: 'Menampilkan status mode pertahanan server (Normal/High Alert/Under Attack), daftar IP terblokir, dan percobaan akses mencurigakan.',
      },
      {
        name: 'Deep Audit Enkripsi Database',
        detail: 'Memindai koleksi sensitif di Firestore untuk memastikan seluruh record anggota dan pimpinan tetap dalam kondisi terenkripsi aman.',
      },
    ],
    relatedCategories: ['DATABASE', 'KOORDINASI_ORGANISASI'],
  },
];

export const FORM_GUIDES: FormGuideItem[] = [
  {
    title: 'Formulir Pendaftaran Akun (/login)',
    route: '/login',
    description: 'Digunakan kader atau pengurus baru saat membuat akun agar asal kepemimpinannya langsung tercatat.',
    fields: [
      { name: 'Nama Lengkap & No. WhatsApp', instruction: 'Isi nama lengkap resmi dan nomor WA aktif (9-15 digit angka).' },
      { name: 'Email & Kata Sandi Kuat', instruction: 'Minimal 8 karakter dengan kombinasi huruf besar, angka, dan karakter khusus.' },
      { name: 'Banom (IPNU / IPPNU)', instruction: 'Pilih IPNU atau IPPNU sesuai ikatan kepengurusan Anda.' },
      { name: 'Tingkatan & Asal Pimpinan', instruction: 'Pilih PC, PAC (pilih kecamatan), PK (pilih kecamatan & filter SLTP/SLTA Negeri/Swasta), atau PR (pilih kecamatan & desa ranting se-Kab. Cirebon).' },
      { name: 'Verifikasi NIA (Opsional)', instruction: 'Centang "Sudah mengisi database anggota" lalu masukkan NIA bila data Anda sudah diinput oleh admin.' },
    ],
  },
  {
    title: 'Formulir Identitas di Profil Pengguna (/profile)',
    route: '/profile',
    description: 'Menampilkan identitas PC/PAC/PK/PR dan IPNU/IPPNU yang terkunci otomatis setelah pendaftaran demi kevalidan data.',
    fields: [
      { name: 'Banom, Tingkatan & Asal Wilayah', instruction: 'Otomatis terkunci setelah diisi saat pendaftaran. Akun lama yang masih kosong dapat melengkapi sekali, sedangkan perubahan selanjutnya hanya bisa dilakukan Admin.' },
      { name: 'Nama, No. WhatsApp, Foto & Biometrik', instruction: 'Dapat diperbarui kapan saja; unggah foto JPG/PNG maksimal 2MB atau aktifkan login biometrik.' },
    ],
  },
  {
    title: 'Formulir Template Surat & Upload TTD (/templates)',
    route: '/templates',
    description: 'Digunakan pengurus berwenang (PR ke atas) dan Admin untuk membuat surat resmi siap cetak.',
    fields: [
      { name: 'Banom, Tingkatan & Nomor Surat', instruction: 'Pilih IPNU/IPPNU/BERSAMA dan tingkatan pengirim (template SK indeks 01 otomatis khusus PC/Admin), lalu isi nomor urut & tanggal.' },
      { name: 'Penandatangan (TTD Digital / Upload TTD)', instruction: 'Isi Nama & NIA Ketua/Sekretaris, lalu gambar tanda tangan di layar atau klik Upload TTD untuk mengunggah gambar tanda tangan transparan otomatis.' },
    ],
  },
  {
    title: 'Formulir Surat Masuk & Keluar',
    route: '/surat-masuk',
    description: 'Digunakan pengurus berwenang (PR ke atas) dan Admin untuk pengarsipan persuratan.',
    fields: [
      { name: 'Nomor Surat', instruction: 'Ketik nomor surat lengkap sesuai fisik surat (contoh: 01/PC/A.I/IX/2026).' },
      { name: 'Klasifikasi & Lampiran', instruction: 'Pilih Biasa/Segera/Penting dan unggah lampiran PDF/DOCX maksimal 5MB.' },
    ],
  },
  {
    title: 'Formulir Agenda, Rundown AI & Presensi QR',
    route: '/agenda',
    description: 'Digunakan pengurus (PR ke atas) untuk menjadwalkan kegiatan tunggal maupun menyusun rundown multi-hari.',
    fields: [
      { name: 'Judul, Tanggal, Jam & Lokasi', instruction: 'Lengkapi parameter kegiatan agar notifikasi AGENDA_BARU dan link presensi QR siap dibagikan.' },
      { name: 'Penyusun Rundown (AI) / Manual', instruction: 'Pilih preset resmi (MAKESTA/LAKMUD/RAKER/dll.), atur durasi 1–7 hari, lalu sunting tiap sesi sebelum klik Simpan Semua.' },
    ],
  },
  {
    title: 'Formulir Penerbitan SK, Reshuffle & Ruang Kerja (/ruang-kerja)',
    route: '/ruang-kerja',
    description: 'Digunakan Admin/Developer/Sekretaris PC untuk mengaktifkan Ruang Kerja lewat SK serta pengurus ruang kerja untuk mencatat kebijakan, proker, dan kas.',
    fields: [
      { name: 'Banom, Tingkatan & Masa Berlaku SK', instruction: 'Pilih IPNU/IPPNU dan tingkatan (PC/PAC/PK/PR/PAR). Tanggal berakhir SK otomatis dihitung +1 tahun untuk PK/PAR dan +2 tahun untuk PC/PAC/PR.' },
      { name: 'Unggah PDF SK & Parser Susunan Pengurus', instruction: 'Unggah berkas PDF SK asli atau tempel daftar "Jabatan : Nama" agar sistem memetakan peran (Ketua/Sekretaris/Bendahara/Bidang) dan menautkan akun/NIA secara otomatis.' },
      { name: 'Pelindung vs Kader (Dual-NIA)', instruction: 'Posisi Pelindung/Kepala Sekolah/Pihak Pesantren dibedakan tanpa kolom NIA IPNU/IPPNU, sedangkan kader menampilkan NIA Kab. Cirebon (otomatis Caruban Core) serta NIA Pusat opsional.' },
    ],
  },
];

export const FAQ_ITEMS = [
  {
    q: 'Sudah memilih PC/PAC/PK/PR saat mendaftar, mengapa menu Surat atau Visitasi belum terbuka?',
    a: 'Demi keamanan hak akses, akun baru otomatis mendapat role dasar hingga Admin/Developer memverifikasi dan menyamakan role RBAC Anda melalui menu Admin & Hak Akses. Namun identitas PC/PAC/PK/PR & IPNU/IPPNU Anda sudah langsung terlihat di Profil Pengguna dan daftar Admin.',
  },
  {
    q: 'Bagaimana cara kerja Penyusun Draf Rundown (AI) & jika ingin menyusun sendiri?',
    a: 'Pada menu Agenda klik "Susun Draf Rundown (AI)", pilih preset acara (MAKESTA/LAKMUD/RAKER/dll.), lalu klik "Susun Draf Rundown (AI)". Jika ingin mengisi manual tanpa AI atau saat layanan AI belum dikonfigurasi, klik tombol "Susun Manual Sendiri", tambahkan sesi, sunting jam/lokasi, lalu klik Simpan Semua.',
  },
  {
    q: 'Bagaimana cara menggunakan Mode Mushaf Layar Penuh di Al-Qur\'an Digital?',
    a: 'Buka surah di menu Al-Qur\'an, tekan tab "Mushaf" di bar atas, lalu klik "Perbesar Full Layar". Gunakan tombol +/- untuk mengatur ukuran huruf Arab, klik ayat mana saja untuk memutar suara & melihat arti, dan tekan tombol "Perkecil Normal" atau tombol ESC untuk kembali.',
  },
  {
    q: 'Bagaimana cara Panduan Penggunaan ikut terupdate otomatis saat ada pemberitahuan?',
    a: 'Halaman Panduan Penggunaan terhubung real-time ke sistem Notifikasi. Setiap kali Admin atau Pengurus mengirim pemberitahuan baru (agenda baru, review surat, perubahan data, atau info organisasi), tab Pembaruan Otomatis dan highlight menu terkait langsung diperbarui otomatis.',
  },
  {
    q: 'Lupa Kata Sandi atau akun terkunci saat login?',
    a: 'Gunakan tombol "Lupa Kata Sandi?" di halaman Login untuk mengirim tautan reset ke email. Jika gagal login 5 kali berturut-turut, tunggu hitungan mundur keamanan selesai sebelum mencoba kembali.',
  },
  {
    q: 'Bagaimana membedakan zona PC IPNU dan PC IPPNU serta melihat rute pada Peta Wilayah?',
    a: 'Buka menu Peta (/maps), lalu pilih tab PC IPNU (7 Zona) atau PC IPPNU (6 Zona). Gunakan kontrol mengambang di kanan peta untuk mengganti gaya Positron/Dark/Satelit atau sudut 2D/3D, dan klik tombol Rute pada marker untuk melihat petunjuk jalur yang ringkas.',
  },
  {
    q: 'Bagaimana cara mengaktifkan dan menggunakan Ruang Kerja Kepengurusan (/ruang-kerja)?',
    a: 'Ruang Kerja aktif setelah SK Kepengurusan diterbitkan oleh Admin, Developer, atau Sekretaris PC melalui tombol "Terbitkan & Unggah SK Kepengurusan", dan akun/NIA Anda tercantum di susunan SK. Setelah aktif, gunakan Workspace Switcher di bar atas untuk masuk dan bekerja sesuai tab peran Anda (Profil & QR SK, Struktur & Reshuffle, Data Kepengurusan & Anggota, Kebijakan, Proker, Surat, Kas, hingga Kompilasi LPJ Otomatis).',
  },
  {
    q: 'Mengapa masa khidmat dan hitung mundur SK Pimpinan Komisariat (PK) berbeda dengan PAC/PC?',
    a: 'Mengacu pedoman administrasi PP IPNU-IPPNU, masa khidmat PK dan PAR adalah 1 tahun sedangkan PC, PAC, dan PR adalah 2 tahun. Hitung mundur SK di Ruang Kerja otomatis menyesuaikan batas masa khidmat berdasarkan tingkatan serta menyertakan QR Code verifikasi publik (/verify) untuk melihat data dan PDF SK asli.',
  },
  {
    q: 'Siapa yang dapat mengakses Kokpit Koorzon, dan bagaimana aturan Dual-NIA serta data Pelindung di Ruang Kerja?',
    a: 'Tab Kokpit Koorzon & Wilayah khusus hanya dapat dibuka oleh akun Koordinator Zona (Koorzon), Admin, dan Developer. Di tab Data Kepengurusan & Anggota, data Pelindung/Kepala Sekolah/Pihak Pesantren dipisahkan tanpa NIA kader, sementara kader IPNU-IPPNU dapat menampilkan NIA Kab. Cirebon (otomatis Caruban Core) sekaligus NIA Pusat dari Pimpinan Pusat.',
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
    text.includes('reshuffle') ||
    text.includes('kompilasi lpj') ||
    text.includes('koorzon')
  ) {
    return {
      menuId: 'ruang-kerja',
      menuTitle: 'Ruang Kerja Kepengurusan (Workspace SK)',
      route: '/ruang-kerja',
      note: 'Terdapat pembaruan pada Ruang Kerja Kepengurusan, SK aktif, struktur PAW, atau pembinaan zona.',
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
      menuTitle: 'Buku Agenda & Presensi QR',
      route: '/agenda',
      note: 'Tersedia pembaruan agenda/kegiatan baru; cek jadwal dan siapkan presensi QR.',
    };
  }
  if (link.includes('/templates') || link.includes('/template-surat') || text.includes('template surat')) {
    return {
      menuId: 'templates',
      menuTitle: 'Template Surat Resmi',
      route: '/templates',
      note: 'Ada pembaruan format template surat resmi PC/PAC/PK/PR.',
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
  if (link.includes('/master-pk') || text.includes('master pk') || text.includes('komisariat')) {
    return {
      menuId: 'master-pk',
      menuTitle: 'Master PK',
      route: '/master-pk',
      note: 'Data lembaga Master Komisariat (PK) telah diperbarui.',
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
  if (link.includes('/perpustakaan') || text.includes('perpustakaan')) {
    return {
      menuId: 'perpustakaan',
      menuTitle: 'Perpustakaan Digital & AI',
      route: '/perpustakaan',
      note: 'Koleksi e-book atau fitur riset AI perpustakaan diperbarui.',
    };
  }
  if (link.includes('/kaderisasi') || text.includes('kaderisasi') || text.includes('makesta') || text.includes('lakmud')) {
    return {
      menuId: 'kaderisasi',
      menuTitle: 'Pengembangan Kader',
      route: '/kaderisasi',
      note: 'Terdapat pembaruan materi atau jenjang kaderisasi.',
    };
  }
  if (link.includes('/amaliah') || text.includes('amaliah')) {
    return {
      menuId: 'amaliah',
      menuTitle: 'Amaliah NU',
      route: '/amaliah',
      note: 'Konten bacaan atau panduan Amaliah NU diperbarui.',
    };
  }
  if (link.includes('/core-rules') || text.includes('aturan core')) {
    return {
      menuId: 'core-rules',
      menuTitle: 'Tata Aturan CORE',
      route: '/core-rules',
      note: 'Ada pembaruan pada pedoman atau indikator aturan CORE.',
    };
  }
  if (link.includes('/leaderboard') || text.includes('leaderboard')) {
    return {
      menuId: 'leaderboard',
      menuTitle: 'Leaderboard CORE',
      route: '/leaderboard',
      note: 'Pembaruan sistem poin atau peringkat Leaderboard CORE.',
    };
  }
  if (link.includes('/core') || text.includes('core')) {
    return {
      menuId: 'core',
      menuTitle: 'Modul CORE (Evaluasi Lembaga)',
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
  if (link.includes('/admin') || text.includes('hak akses') || text.includes('keamanan') || text.includes('security')) {
    return {
      menuId: 'admin-users',
      menuTitle: 'Admin, Hak Akses & Security Check',
      route: '/admin/users',
      note: 'Pembaruan pengaturan hak akses RBAC atau audit keamanan akun.',
    };
  }
  if (notif.category === 'DATABASE' || link.includes('/anggota') || text.includes('anggota')) {
    return {
      menuId: 'anggota',
      menuTitle: 'Data Anggota & Master PK',
      route: '/anggota',
      note: 'Terdapat sinkronisasi atau pembaruan data kader/komisariat pada database.',
    };
  }
  if (notif.category === 'KOORDINASI_ORGANISASI' || link.includes('/maps') || link.includes('/peta') || text.includes('zona') || text.includes('peta')) {
    return {
      menuId: 'maps',
      menuTitle: 'Peta Wilayah, CORE & Pimpinan',
      route: '/maps',
      note: 'Ada informasi koordinasi organisasi antar zona PC/PAC/PK/PR.',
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
