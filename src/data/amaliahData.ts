import { BARZANJI_PAGES } from './barzanjiData';
import { DIBAI_PAGES } from './dibaiData';
import { TAHLILAN_PAGES, AmaliahVerse } from './tahlilData';
import { SHOLAWAT_PAGES } from './sholawatData';
import { SHOLAT_PAGES } from './sholatData';
import { DOA_HARIAN_PAGES } from './doaHarianData';

export interface AmaliahModulePage {
  title: string;
  subtitle?: string;
  content: string;
  items?: AmaliahVerse[];
}

export interface AmaliahModule {
  id: string;
  title: string;
  description: string;
  source?: string;
  pages: AmaliahModulePage[];
}

export const AMALIAH_DATA: AmaliahModule[] = [
  {
    id: 'sholat',
    title: 'Tuntunan Sholat & Wirid Lengkap',
    description: 'Panduan sholat fardhu, wudhu, doa iftitah, qunut subuh, sujud, tahiyyat, dan wirid dzikir ba\'da sholat.',
    source: 'Rujukan: Buku Risalah Tuntunan Shalat Lengkap — Kementerian Agama RI',
    pages: SHOLAT_PAGES
  },
  {
    id: 'doa-harian',
    title: 'Kumpulan Do\'a Harian Lengkap',
    description: 'Kumpulan doa harian pelajar NU (Arab, Latin, Terjemahan) dari bangun tidur hingga doa selamat dunia akhirat.',
    source: 'Rujukan: Buku Kumpulan Do\'a Sehari-Hari — Dirjen Bimas Islam Kemenag RI',
    pages: DOA_HARIAN_PAGES
  },
  {
    id: 'tahlilan',
    title: 'Tahlilan',
    description: 'Urutan bacaan Tahlil lengkap tradisi Nahdliyin (Hadlarah, Al-Ikhlas, Mu\'awwidzatain, Al-Baqarah, Ayat Kursi, Tasbih, Istighfar, Dzikir Tahlil, hingga Doa Arwah) lengkap dengan teks Arab, Latin, dan terjemahan.',
    source: 'Rujukan: Pedoman Tahlil Lengkap NU Online & Majmu\' Syarif (Aswaja An-Nahdliyah)',
    pages: TAHLILAN_PAGES
  },
  {
    id: 'diba',
    title: "Kitab Maulid Ad-Diba'i",
    description: "Susunan lengkap Diba'an NU (Imam Abdurrahman Ad-Diba'i): Hadlarah Al-Fatihah, Ya Rabbi Shalli, Inna Fatahna, Rawi & Tahlil/Shalawat Jawab, Mahallul Qiyam, Doa Asli, dan As-Salamu 'Alaik.",
    source: 'Rujukan: Kitab Majmu\'ah al-Mawalid (Maulid Ad-Diba\'i) — Tradisi Amaliyah Nahdliyin',
    pages: DIBAI_PAGES
  },
  {
    id: 'barzanji',
    title: 'Kitab Maulid Al-Barzanji',
    description: "Susunan lengkap Barzanjian NU (Sayyid Ja'far Al-Barzanji): Hadlarah Al-Fatihah, Al-Jannatu Wa Na'imuha, Rawi Ibtida'ul Imla' hingga Syamail, Mahallul Qiyam NU, dan Doa Khatam Asli.",
    source: 'Rujukan: Kitab Majmu\'ah al-Mawalid (\'Iqdul Jauhar / Al-Barzanji) — Tradisi Amaliyah Nahdliyin',
    pages: BARZANJI_PAGES
  },
  {
    id: 'sholawat',
    title: 'Kumpulan Sholawat Pilihan',
    description: 'Kumpulan sholawat nabi masyhur: Nariyah, Thibbil Qulub, Munjiyat, Asyghil, dan Al-Fatih.',
    source: 'Rujukan: Majmu\'ah Shalawat Nabawiyyah — Kemenag RI & Nahdlatul Ulama',
    pages: SHOLAWAT_PAGES
  }
];
