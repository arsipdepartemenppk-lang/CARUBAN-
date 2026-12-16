import {
  Archive,
  Award,
  AlertCircle,
  ClipboardCheck,
  Compass,
  Users,
} from 'lucide-react';

export const CORE_RULES_SECTIONS = [
  { id: 'pengarsipan', title: 'Legalitas & Arsip PK', icon: Archive, color: 'text-blue-500', bg: 'bg-blue-50' },
  { id: 'pilar', title: '5 Pilar Akreditasi PK', icon: ClipboardCheck, color: 'text-emerald-500', bg: 'bg-emerald-50' },
  { id: 'audit', title: 'Visitasi & Audit PC', icon: Compass, color: 'text-sky-500', bg: 'bg-sky-50' },
  { id: 'kendala', title: 'Matriks Kendala PK', icon: AlertCircle, color: 'text-rose-500', bg: 'bg-rose-50' },
  { id: 'peran', title: 'Peran & Wewenang', icon: Users, color: 'text-teal-600', bg: 'bg-teal-50' },
  { id: 'reward', title: 'SOP & Reward–Punishment', icon: Award, color: 'text-amber-500', bg: 'bg-amber-50' },
];

export type PKJenjangType =
  | 'SMP'
  | 'MTs'
  | 'SMA'
  | 'SMK'
  | 'MA'
  | 'Pondok Pesantren';

export const PK_JENJANG_OPTIONS: PKJenjangType[] = [
  'SMP',
  'MTs',
  'SMA',
  'SMK',
  'MA',
  'Pondok Pesantren',
];

export type CoreEvaluationStatus =
  | 'Draft'
  | 'Diajukan'
  | 'Dalam Bimbingan'
  | 'Terverifikasi'
  | 'Submitted'
  | 'Verified';

export type PKSkStatus = 'SK Aktif' | 'Masa Perpanjangan' | 'Belum Ber-SK';

export type PKCoachingStage =
  | 'Mandiri & Unggul'
  | 'Berkembang'
  | 'Perlu Pendampingan'
  | 'Perintis / Vakum';

export interface CoreScores {
  legalitas: number[];
  administrasi: number[];
  kaderisasi: number[];
  keuangan: number[];
  inovasi: number[];
}

export interface CoreEvaluationRecord {
  id: string;
  pkDocId?: string;
  pkId?: string;
  entityType: PKJenjangType | string;
  entityName: string;
  organisasi?: 'IPNU' | 'IPPNU' | 'BERSAMA';
  zona?: string;
  koorzon?: string;
  kecamatan?: string;
  period: string;
  status: CoreEvaluationStatus;
  statusSK?: PKSkStatus;
  masaKhidmat?: string;
  tahapPembinaan?: PKCoachingStage;
  scores: {
    legalitas?: number[];
    administrasi: number[];
    kaderisasi: number[];
    keuangan: number[];
    inovasi: number[];
    eksternal?: number[];
  };
  finalScore: number;
  grade: 'A' | 'B' | 'C' | 'D';
  kendalaChecklist?: string[];
  kendalaUtama?: string;
  catatanBimbingan?: string;
  rencanaTindakLanjut?: string;
  tenggatTindakLanjut?: string;
  pembimbingName?: string;
  buktiDokumenUrl?: string;
  verifiedBy?: string;
  verifiedByName?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CorePillarMeta {
  key: keyof CoreScores;
  label: string;
  shortLabel: string;
  description: string;
  coachingAction: string;
  appSourceMenu: string;
  appSourceRoute: string;
  questions: string[];
}

export const PK_CORE_PILLARS: CorePillarMeta[] = [
  {
    key: 'legalitas',
    label: 'Legalitas & Tata Kelola PK',
    shortLabel: 'Legalitas',
    description: 'Fondasi pendirian, keabsahan SK/SP di Ruang Kerja, struktur pengurus, rapat kerja, dan atribut PK.',
    coachingAction: 'Dampingi pengurusan/aktivasi SK di Ruang Kerja Pimpinan & Master PK serta lengkapi notulensi rapat kerja.',
    appSourceMenu: 'Master PK & Ruang Kerja SK',
    appSourceRoute: '/ruang-kerja',
    questions: [
      'Kepemilikan SK/SP Kepengurusan PK yang masih aktif berlaku di Ruang Kerja',
      'Kelengkapan struktur pengurus harian dan departemen sesuai SK',
      'Pelaksanaan Rapat Kerja (Raker) serta rutinitas & notulensi rapat pengurus',
      'Ketersediaan papan nama, stempel resmi, bendera, dan atribut PK',
      'Keteraturan regenerasi/pergantian masa khidmat sebelum SK berakhir',
    ],
  },
  {
    key: 'administrasi',
    label: 'Administrasi & Kesekretariatan',
    shortLabel: 'Administrasi',
    description: 'Tertib persuratan masuk/keluar, penyusunan TOR & RAB proker, notulensi rapat, dan presensi QR.',
    coachingAction: 'Adakan klinik kesekretariatan memakai Template Surat Resmi, Notulensi Rapat, dan Presensi QR Caruban Core.',
    appSourceMenu: 'Persuratan, Notulensi & TOR',
    appSourceRoute: '/templates',
    questions: [
      'Ketertiban penomoran dan arsip surat masuk maupun surat keluar resmi',
      'Kelengkapan dokumen notulensi rapat, buku agenda, dan inventaris PK',
      'Penyusunan Kerangka Acuan Kerja (TOR) serta pengarsipan proposal/LPJ PDF',
      'Penggunaan presensi QR / daftar hadir terintegrasi di setiap pertemuan PK',
      'Keaktifan pelaporan kondisi dan surat pemberitahuan kegiatan ke PAC & PC',
    ],
  },
  {
    key: 'kaderisasi',
    label: 'Kaderisasi & Keanggotaan',
    shortLabel: 'Kaderisasi',
    description: 'Pelaksanaan Makesta, pembaruan Data Anggota & NIA, presensi kaderisasi, dan RTL alumni.',
    coachingAction: 'Jadwalkan Makesta zona di menu Agenda serta bimbing pendataan anggota baru ber-NIA di Master Data Anggota.',
    appSourceMenu: 'Data Anggota (NIA) & Agenda QR',
    appSourceRoute: '/anggota',
    questions: [
      'Pelaksanaan kaderisasi formal (Makesta atau delegasi Lakmud) pada periode berjalan',
      'Pembaruan database anggota & pengajuan Nomor Induk Anggota (NIA) siswa/santri',
      'Pelaksanaan Rencana Tindak Lanjut (RTL) dan pendampingan alumni Makesta',
      'Pelaksanaan upgrading atau pelatihan kepemimpinan pengurus PK',
      'Keterlibatan aktif anggota kelas X/XI atau santri baru dalam kegiatan rutin PK',
    ],
  },
  {
    key: 'keuangan',
    label: 'Keuangan & Kemandirian PK',
    shortLabel: 'Keuangan',
    description: 'Pembukuan kas di menu Pelaporan, RAB 3 bagian pada TOR proker, transparansi, dan usaha mandiri.',
    coachingAction: 'Rapikan pencatatan transaksi kas serta susun RAB 3 bagian (Kesekretariatan, Konsumsi, Yang Lainnya) per proker.',
    appSourceMenu: 'Pelaporan Kas & RAB TOR',
    appSourceRoute: '/laporan',
    questions: [
      'Pengelolaan iuran/kas rutin anggota dan pengurus secara konsisten',
      'Kerapian pembukuan keuangan (catatan kas masuk/keluar & RAB proker)',
      'Transparansi laporan keuangan berkala kepada pengurus dan pembina',
      'Inisiatif kemandirian finansial melalui kewirausahaan pelajar/koperasi PK',
      'Penggalian dukungan dana kegiatan sah (kas sekolah/OSIS/alumni/donatur)',
    ],
  },
  {
    key: 'inovasi',
    label: 'Program Kerja, Inovasi & Eksternal',
    shortLabel: 'Program & Eksternal',
    description: 'Realisasi Program Kerja ber-TOR, rekam Visitasi Koorzon, komunikasi sekolah/pesantren, dan publikasi.',
    coachingAction: 'Fasilitasi audiensi PC/Koorzon lewat menu Visitasi & dorong realisasi Program Kerja ber-TOR yang berdampak.',
    appSourceMenu: 'Program Kerja, Agenda & Visitasi',
    appSourceRoute: '/visitasi',
    questions: [
      'Terlaksananya program kerja unggulan yang sesuai kultur sekolah atau pesantren',
      'Hubungan harmonis & komunikasi aktif dengan Kepala Sekolah/Pengasuh dan Pembina PK',
      'Pemanfaatan media sosial & publikasi positif kegiatan pelajar NU di sekolah',
      'Sinergi program bersama OSIS, ekstra sekolah, atau organisasi kepemudaan lain',
      'Dampak nyata dan keberlanjutan program PK bagi pelajar di lingkungan lembaga',
    ],
  },
];

export const PK_KENDALA_OPTIONS = [
  'Belum memiliki SK / SK masa khidmat habis',
  'Belum melaksanakan Makesta pada periode ini',
  'Izin atau dukungan pihak sekolah/pesantren masih terbatas',
  'Kekurangan kader aktif / pengurus pasif',
  'Administrasi surat & arsip LPJ belum tertib',
  'Keterbatasan dana operasional & kas PK',
  'Kesulitan menentukan pembina atau pendamping zona',
];

export const RATING_DESCRIPTIONS: Record<number, string> = {
  1: 'Sangat Kurang — Belum berjalan atau belum memiliki dokumen/kegiatan.',
  2: 'Kurang — Baru tahap rencana atau berjalan tidak konsisten.',
  3: 'Cukup — Berjalan rutin namun dokumen/dampaknya masih perlu dibimbing.',
  4: 'Baik — Berjalan terencana, tertib administrasi, dan aktif melibatkan kader.',
  5: 'Sangat Baik — Mandiri, terdokumentasi rapi, berdampak luas, dan jadi teladan zona.',
};

export function createEmptyCoreScores(): CoreScores {
  return {
    legalitas: [0, 0, 0, 0, 0],
    administrasi: [0, 0, 0, 0, 0],
    kaderisasi: [0, 0, 0, 0, 0],
    keuangan: [0, 0, 0, 0, 0],
    inovasi: [0, 0, 0, 0, 0],
  };
}

/**
 * Normalizes both legacy (administrasi/kaderisasi/keuangan/inovasi/eksternal)
 * and unified 5-pillar PK scores into the canonical 5-pillar structure.
 */
export function normalizeCoreScores(rawScores?: CoreEvaluationRecord['scores'] | null): CoreScores {
  const empty = createEmptyCoreScores();
  if (!rawScores) return empty;
  const pad5 = (arr?: number[]) => {
    const out = [0, 0, 0, 0, 0];
    if (Array.isArray(arr)) {
      for (let i = 0; i < 5; i++) {
        const val = Number(arr[i] || 0);
        out[i] = Number.isFinite(val) ? Math.min(5, Math.max(0, val)) : 0;
      }
    }
    return out;
  };
  return {
    legalitas: rawScores.legalitas ? pad5(rawScores.legalitas) : pad5(rawScores.eksternal),
    administrasi: pad5(rawScores.administrasi),
    kaderisasi: pad5(rawScores.kaderisasi),
    keuangan: pad5(rawScores.keuangan),
    inovasi: pad5(rawScores.inovasi),
  };
}

export function calculateCoreScoreAndGrade(rawScores: CoreScores | CoreEvaluationRecord['scores']) {
  const scores = normalizeCoreScores(rawScores);
  let totalScore = 0;
  let maxScore = 0;
  const pillarAverages: Record<keyof CoreScores, number> = {
    legalitas: 0,
    administrasi: 0,
    kaderisasi: 0,
    keuangan: 0,
    inovasi: 0,
  };

  (Object.keys(scores) as Array<keyof CoreScores>).forEach((key) => {
    const arr = scores[key];
    const sum = arr.reduce((acc, v) => acc + v, 0);
    totalScore += sum;
    maxScore += arr.length * 5;
    pillarAverages[key] = Math.round(((sum / (arr.length * 5)) * 100) * 10) / 10;
  });

  const finalScore = maxScore > 0 ? Math.round(((totalScore / maxScore) * 100) * 10) / 10 : 0;
  let grade: 'A' | 'B' | 'C' | 'D' = 'D';
  if (finalScore >= 90) grade = 'A';
  else if (finalScore >= 75) grade = 'B';
  else if (finalScore >= 60) grade = 'C';

  let recommendedStage: PKCoachingStage = 'Perintis / Vakum';
  if (finalScore >= 85) recommendedStage = 'Mandiri & Unggul';
  else if (finalScore >= 70) recommendedStage = 'Berkembang';
  else if (finalScore >= 45) recommendedStage = 'Perlu Pendampingan';

  let weakestPillar = PK_CORE_PILLARS[0];
  let lowestVal = Infinity;
  for (const pillar of PK_CORE_PILLARS) {
    if (pillarAverages[pillar.key] < lowestVal) {
      lowestVal = pillarAverages[pillar.key];
      weakestPillar = pillar;
    }
  }

  return {
    finalScore,
    grade,
    pillarAverages,
    weakestPillar,
    recommendedStage,
  };
}

export function normalizeEvaluationStatus(status?: string): 'Draft' | 'Diajukan' | 'Dalam Bimbingan' | 'Terverifikasi' {
  if (status === 'Verified' || status === 'Terverifikasi') return 'Terverifikasi';
  if (status === 'Submitted' || status === 'Diajukan') return 'Diajukan';
  if (status === 'Dalam Bimbingan') return 'Dalam Bimbingan';
  return 'Draft';
}

export function isVerifiedCoreStatus(status?: string): boolean {
  return status === 'Verified' || status === 'Terverifikasi';
}
