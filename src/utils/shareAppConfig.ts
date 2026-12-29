export type ShareSlideId = 'hero-story' | 'showcase-wide' | 'qr-card';

export interface ShareSlideConfig {
  id: ShareSlideId;
  label: string;
  subtitle: string;
  formatBadge: string;
  width: number;
  height: number;
  aspectClass: string;
  fileName: string;
  title: string;
  tagline: string;
  description: string;
  ctaLine: string;
}

export const SHARE_SLIDES: ReadonlyArray<ShareSlideConfig> = [
  {
    id: 'hero-story',
    label: 'Poster Vertikal',
    subtitle: 'Cocok untuk Status WhatsApp & Story',
    formatBadge: '9:16 Story',
    width: 1080,
    height: 1920,
    aspectClass: 'aspect-[9/16]',
    fileName: 'caruban-core-story.png',
    title: 'Caruban CORE',
    tagline: 'Super App Pelajar NU Kab. Cirebon',
    description:
      'Platform terpadu pengelolaan organisasi, Al-Quran & Amaliah, agenda presensi QR, TOR otomatis, serta layanan kader PC IPNU & IPPNU Kabupaten Cirebon.',
    ctaLine: 'Buka & pasang sekarang!',
  },
  {
    id: 'showcase-wide',
    label: 'Banner Lanskap',
    subtitle: 'Cocok untuk Grup WhatsApp & Feed',
    formatBadge: '16:9 Banner',
    width: 1280,
    height: 720,
    aspectClass: 'aspect-[16/9]',
    fileName: 'caruban-core-banner.png',
    title: 'Caruban CORE',
    tagline: 'Portal Digitalisasi Organisasi & Kaderisasi',
    description:
      'Satu aplikasi untuk database kader & NIA, Ruang Kerja SK, persuratan resmi, Al-Quran, Amaliah harian, Perpustakaan Digital, hingga Marketplace Pimpinan.',
    ctaLine: 'Akses & bagikan ke rekan!',
  },
  {
    id: 'qr-card',
    label: 'Kartu QR Code',
    subtitle: 'Cocok untuk Poster Cetak & Pindai Cepat',
    formatBadge: '4:5 QR Card',
    width: 1080,
    height: 1350,
    aspectClass: 'aspect-[4/5]',
    fileName: 'caruban-core-qr.png',
    title: 'Caruban CORE',
    tagline: 'Pindai QR untuk Akses Instan',
    description:
      'Pindai kode QR pada gambar untuk langsung membuka Caruban CORE di browser atau memasangnya ke layar utama ponsel tanpa perlu toko aplikasi.',
    ctaLine: 'Pindai atau buka tautan ini!',
  },
];

export function buildShareAppUrl(origin?: string): string {
  const fallback = 'https://caruban-core.app';
  const raw = (origin || (typeof window !== 'undefined' ? window.location.origin : '') || fallback)
    .trim()
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(raw)) {
    return fallback;
  }
  return raw;
}

export function formatShortDisplayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function buildShareCaption(slide: ShareSlideConfig, appUrl: string): string {
  const cleanUrl = buildShareAppUrl(appUrl);
  return [
    `*${slide.title}*`,
    slide.tagline,
    '',
    slide.description,
    '',
    slide.ctaLine,
    cleanUrl,
  ].join('\n');
}

export function buildWhatsAppShareUrl(caption: string): string {
  return `https://wa.me/?text=${encodeURIComponent(caption)}`;
}

export function canNavigatorShareFiles(file?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (!file || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function isShareAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return e.name === 'AbortError' || /abort|cancel/i.test(String(e.message || ''));
}
