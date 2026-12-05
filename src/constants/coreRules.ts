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
  questions: string[];
}

export const PK_CORE_PILLARS: CorePillarMeta[] = [
  {
    key: 'legalitas',
    label: 'Legalitas & Tata Kelola PK',
    shortLabel: 'Legalitas',
    description: 'Fondasi pendirian, keabsahan SK/SP, struktur pengurus, rapat kerja, dan atribut PK.',
    coachingAction: 'Dampingi pengurusan/perpanjangan SK ke PAC & PC serta lengkapi struktur dan jadwal rapat rutin pengurus.',
    questions: [
      'Kepemilikan SK/SP Kepengurusan PK yang masih aktif berlaku',
      'Kelengkapan struktur pengurus harian dan departemen sesuai kebutuhan sekolah/pondok',
      'Pelaksanaan Rapat Kerja (Raker) serta rutinitas & notulensi rapat pengurus',
      'Ketersediaan papan nama, stempel resmi, bendera, dan atribut PK',
      'Keteraturan regenerasi/pergantian masa khidmat sebelum SK berakhir',
    ],
  },
  {
    key: 'administrasi',
    label: 'Administrasi & Kesekretariatan',
    shortLabel: 'Administrasi',
    description: 'Tertib persuratan, pengarsipan proposal/LPJ digital, buku agenda, dan presensi.',
    coachingAction: 'Adakan klinik kesekretariatan bersama Sekretaris PC/PAC untuk merapikan penomoran surat, buku agenda, dan arsip PDF.',
    questions: [
      'Ketertiban penomoran dan arsip surat masuk maupun surat keluar resmi',
      'Kelengkapan Buku Agenda Kegiatan, Buku Tamu, dan Buku Inventaris PK',
      'Pengarsipan digital proposal dan LPJ kegiatan dalam format PDF terstruktur',
      'Penggunaan presensi QR / daftar hadir tertib di setiap pertemuan PK',
      'Keaktifan pelaporan kondisi dan surat pemberitahuan kegiatan ke PAC & PC',
    ],
  },
  {
    key: 'kaderisasi',
    label: 'Kaderisasi & Keanggotaan',
    shortLabel: 'Kaderisasi',
    description: 'Pelaksanaan Makesta, pendataan anggota & NIA, upgrading pengurus, dan RTL kader.',
    coachingAction: 'Jadwalkan pendampingan Makesta mandiri/gabungan zona dan bimbing input data anggota baru ke Master Data Anggota.',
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
    description: 'Kas rutin pengurus/anggota, buku kas umum, transparansi laporan, dan usaha mandiri.',
    coachingAction: 'Bantu penyusunan format Buku Kas Umum sederhana dan rancang program kas rutin atau wirausaha pelajar yang ringan.',
    questions: [
      'Pengelolaan iuran/kas rutin anggota dan pengurus secara konsisten',
      'Kerapian pembukuan keuangan (Buku Kas Umum dan bukti transaksi/nota)',
      'Transparansi laporan keuangan berkala kepada pengurus dan pembina',
      'Inisiatif kemandirian finansial melalui kewirausahaan pelajar/koperasi PK',
      'Penggalian dukungan dana kegiatan sah (kas sekolah/OSIS/alumni/donatur)',
    ],
  },
  {
    key: 'inovasi',
    label: 'Program Kerja, Inovasi & Eksternal',
    shortLabel: 'Program & Eksternal',
    description: 'Program unggulan sekolah/pondok, komunikasi dengan pembina/kepala sekolah, dan media.',
    coachingAction: 'Fasilitasi audiensi PC/Koorzon dengan Kepala Sekolah/Pembina serta rancang 1 program unggulan PK yang berdampak di sekolah.',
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
