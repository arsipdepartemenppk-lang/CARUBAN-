import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractPdfText } from './skParser';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export type DetectedBinaryFileType = 'pdf' | 'jpeg' | 'png' | 'webp' | 'zip_or_office' | 'html_or_text' | 'unknown';

export interface DocumentValidationResult {
  valid: boolean;
  error?: string;
  detectedType: DetectedBinaryFileType;
  extractedText?: string;
  pageCount?: number;
  width?: number;
  height?: number;
}

const MAX_SK_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_CERT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MIN_DOCUMENT_BYTES = 5 * 1024; // 5 KB

export function detectBinaryTypeFromBytes(bytes: Uint8Array): DetectedBinaryFileType {
  if (!bytes || bytes.length < 4) return 'unknown';

  // Skip optional UTF-8 BOM or leading ASCII whitespace for PDF signature check
  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }
  while (
    offset < Math.min(bytes.length, 32) &&
    (bytes[offset] === 0x20 || bytes[offset] === 0x09 || bytes[offset] === 0x0a || bytes[offset] === 0x0d)
  ) {
    offset += 1;
  }

  // %PDF-
  if (
    offset + 4 < bytes.length &&
    bytes[offset] === 0x25 &&
    bytes[offset + 1] === 0x50 &&
    bytes[offset + 2] === 0x44 &&
    bytes[offset + 3] === 0x46 &&
    bytes[offset + 4] === 0x2d
  ) {
    return 'pdf';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  // WEBP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }

  // ZIP / DOCX / XLSX / PPTX: 50 4B 03 04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'zip_or_office';
  }

  // Detect HTML/XML/plain text masquerading as PDF/Image
  const asciiSlice = Array.from(bytes.slice(0, 64))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ' '))
    .join('')
    .trim()
    .toLowerCase();
  if (
    asciiSlice.startsWith('<!doctype') ||
    asciiSlice.startsWith('<html') ||
    asciiSlice.startsWith('<svg') ||
    asciiSlice.startsWith('{')
  ) {
    return 'html_or_text';
  }

  return 'unknown';
}

export async function inspectFileMagicBytes(file: Blob): Promise<DetectedBinaryFileType> {
  const headerBuffer = await file.slice(0, 64).arrayBuffer();
  return detectBinaryTypeFromBytes(new Uint8Array(headerBuffer));
}

export function validateSkTextContent(
  text: string,
  fileName: string,
  pageCount?: number
): { valid: boolean; error?: string } {
  const cleanName = String(fileName || '').toLowerCase();
  const normalizedNameTokens = cleanName.replace(/[_.-]+/g, ' ');
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  const lowerText = cleanText.toLowerCase();

  if (pageCount !== undefined && pageCount < 1) {
    return { valid: false, error: 'File PDF SP kosong atau rusak.' };
  }
  if (pageCount !== undefined && pageCount > 45) {
    return {
      valid: false,
      error: `File PDF memiliki ${pageCount} halaman (terlalu panjang untuk satu SP Kepengurusan). Pastikan bukan buku atau dokumen lain.`,
    };
  }

  const skKeywords = [
    'surat keputusan',
    'keputusan pimpinan',
    'menimbang',
    'mengingat',
    'memutuskan',
    'menetapkan',
    'susunan pengurus',
    'pengurus harian',
    'masa khidmat',
    'pengesahan',
    'surat pengesahan',
    'pimpinan cabang',
    'pimpinan anak cabang',
    'pimpinan komisariat',
    'pimpinan ranting',
    'ipnu',
    'ippnu',
    'ketua',
    'sekretaris',
  ];

  const nonSkNamePattern =
    /\b(sertifikat|piagam|syahadah|ijazah|kuitansi|kwitansi|invoice|struk|nota|ktp|sim|paspor|foto|selfie|brosur|pamflet|flyer|poster|buku|modul|materi)\b/i;
  const skNamePattern = /\b(sk|sp|keputusan|pengesahan|susunan|kepengurusan|reshuffle)\b/i;

  if (nonSkNamePattern.test(normalizedNameTokens) && !skNamePattern.test(normalizedNameTokens)) {
    return {
      valid: false,
      error:
        'Nama file terdeteksi bukan SP Kepengurusan (mis. sertifikat, foto, struk, atau dokumen lain). Unggah file SP Kepengurusan resmi berformat PDF.',
    };
  }

  if (cleanText.length >= 35) {
    const skMatches = skKeywords.filter((kw) => lowerText.includes(kw));
    const skStructuralMatches = [
      'surat keputusan',
      'surat pengesahan',
      'menimbang',
      'mengingat',
      'memutuskan',
      'menetapkan',
      'susunan pengurus',
      'masa khidmat',
    ].filter((kw) => lowerText.includes(kw));

    const certTerms = [
      'sertifikat',
      'piagam',
      'syahadah',
      'diberikan kepada',
      'telah mengikuti',
      'sebagai peserta',
    ].filter((kw) => lowerText.includes(kw));

    if (certTerms.length >= 2 && skStructuralMatches.length < 2) {
      return {
        valid: false,
        error:
          'Dokumen PDF ini terdeteksi sebagai Sertifikat/Piagam, bukan Surat Pengesahan (SP) Kepengurusan.',
      };
    }

    const financialOrIdTerms = [
      'kuitansi',
      'kwitansi',
      'invoice',
      'total bayar',
      'subtotal',
      'kartu tanda penduduk',
      'golongan darah',
      'berlaku hingga',
    ].filter((kw) => lowerText.includes(kw));

    if (financialOrIdTerms.length >= 1 && skStructuralMatches.length === 0) {
      return {
        valid: false,
        error:
          'Dokumen PDF terdeteksi sebagai bukti transaksi/identitas pribadi, bukan SP Kepengurusan IPNU/IPPNU.',
      };
    }

    if (skMatches.length === 0) {
      return {
        valid: false,
        error:
          'Isi dokumen PDF tidak memuat unsur Surat Pengesahan (SP) Kepengurusan IPNU/IPPNU. Pastikan file yang dipilih benar-benar SP Kepengurusan.',
      };
    }
  }

  return { valid: true };
}

export function validateCertificateTextAndStage(
  text: string,
  fileName: string,
  targetStage?: string,
  pageCount?: number
): { valid: boolean; error?: string } {
  const cleanName = String(fileName || '').toLowerCase();
  const normalizedNameTokens = cleanName.replace(/[_.-]+/g, ' ');
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  const lowerText = cleanText.toLowerCase();
  const combined = `${normalizedNameTokens} ${lowerText}`;

  if (pageCount !== undefined && pageCount < 1) {
    return { valid: false, error: 'File PDF sertifikat kosong atau tidak terbaca.' };
  }
  if (pageCount !== undefined && pageCount > 4) {
    return {
      valid: false,
      error: `File PDF memiliki ${pageCount} halaman. Sertifikat pengkaderan maksimal 4 halaman (bukan SP kepengurusan, proposal, atau modul).`,
    };
  }

  const certPositiveTerms = [
    'sertifikat',
    'certificate',
    'piagam',
    'syahadah',
    'syahadat',
    'ijazah',
    'ijasah',
    'diberikan kepada',
    'menyatakan bahwa',
    'telah mengikuti',
    'lulus',
    'peserta',
    'makesta',
    'lakmud',
    'lakut',
    'laknas',
    'latin',
    'latpel',
    'diklatama',
    'diklatmad',
    'kaderisasi',
    'pengkaderan',
    'ipnu',
    'ippnu',
    'panitia pelaksana',
  ];

  const hasCertNameMarker = /\b(sertif|sertifikat|certificate|piagam|syahadah|ijasah|ijazah|makesta|lakmud|lakut|laknas|latin)\b/i.test(
    normalizedNameTokens
  );

  // Reject SP/SK / Proposal / Receipt / KTP filenames unless explicitly named certificate
  const blockedNonCertFileNames =
    /\b(sk|sp|surat\s+keputusan|surat\s+pengesahan|susunan\s+pengurus|proposal|lpj|rab|kuitansi|kwitansi|invoice|struk|nota|ktp|sim|kk|kartu\s+keluarga|cv|resume)\b/i;

  if (blockedNonCertFileNames.test(normalizedNameTokens) && !hasCertNameMarker) {
    return {
      valid: false,
      error:
        'Nama file terdeteksi bukan sertifikat pengkaderan (mis. SP, proposal, struk, atau identitas pribadi). Hanya file sertifikat pengkaderan yang diizinkan.',
    };
  }

  // Stage consistency check across filename & extracted text
  if (targetStage) {
    const normalizedTarget = targetStage.trim().toUpperCase();
    const stageRegexes: Array<{ stage: string; pattern: RegExp }> = [
      { stage: 'MAKESTA', pattern: /\bmakesta\b|masa\s+kesetiaan\s+anggota/i },
      { stage: 'LAKMUD', pattern: /\blakmud\b|latihan\s+kader\s+muda/i },
      { stage: 'LAKUT', pattern: /\blakut\b|latihan\s+kader\s+utama/i },
      { stage: 'LAKNAS', pattern: /\blaknas\b|latihan\s+kader\s+nasional/i },
      { stage: 'LATIN', pattern: /\blatin\b|latihan\s+instruktur/i },
    ];

    const mentionedStages = stageRegexes
      .filter((item) => item.pattern.test(combined))
      .map((item) => item.stage);

    if (mentionedStages.length > 0) {
      const targetAccepted =
        normalizedTarget === 'LAKNAS'
          ? mentionedStages.includes('LAKNAS') || mentionedStages.includes('LATIN')
          : mentionedStages.includes(normalizedTarget);

      if (!targetAccepted) {
        return {
          valid: false,
          error: `Sertifikat yang dipilih terdeteksi untuk jenjang ${mentionedStages.join('/')}, bukan untuk kolom ${normalizedTarget}. Unggah pada jenjang yang sesuai.`,
        };
      }
    }
  }

  if (cleanText.length >= 30) {
    const skMarkers = [
      'surat keputusan',
      'surat pengesahan',
      'menimbang',
      'mengingat',
      'memutuskan',
      'menetapkan',
      'susunan pengurus',
    ].filter((kw) => lowerText.includes(kw));

    const certMatches = certPositiveTerms.filter((kw) => lowerText.includes(kw));

    if (skMarkers.length >= 2 && !lowerText.includes('sertifikat') && !lowerText.includes('syahadah')) {
      return {
        valid: false,
        error:
          'File PDF terdeteksi sebagai Surat Pengesahan (SP) Kepengurusan, bukan sertifikat pengkaderan.',
      };
    }

    const nonCertDocMarkers = [
      'kuitansi',
      'kwitansi',
      'invoice',
      'total bayar',
      'kartu tanda penduduk',
      'nik :',
      'gol. darah',
      'rincian anggaran',
    ].filter((kw) => lowerText.includes(kw));

    if (nonCertDocMarkers.length >= 1) {
      return {
        valid: false,
        error:
          'Dokumen PDF terdeteksi bukan sertifikat pengkaderan (terbaca sebagai struk/tagihan/identitas lain).',
      };
    }

    if (certMatches.length === 0) {
      return {
        valid: false,
        error:
          'Isi dokumen PDF tidak menunjukkan tanda sertifikat/syahadah pengkaderan. Pastikan file berisi sertifikat resmi pengkaderan.',
      };
    }
  }

  return { valid: true };
}

async function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    const dims = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dims;
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar sertifikat rusak atau tidak dapat dibaca.'));
    };
    img.src = url;
  });
}

export async function validateSkKepengurusanFile(file: File): Promise<DocumentValidationResult> {
  if (!file) {
    return { valid: false, detectedType: 'unknown', error: 'Tidak ada file yang dipilih.' };
  }

  if (file.size < MIN_DOCUMENT_BYTES) {
    return {
      valid: false,
      detectedType: 'unknown',
      error: 'Ukuran file terlalu kecil atau kosong. Pilih file PDF SP Kepengurusan yang valid.',
    };
  }

  if (file.size > MAX_SK_FILE_BYTES) {
    return {
      valid: false,
      detectedType: 'unknown',
      error: 'Ukuran file PDF SP maksimal 15 MB.',
    };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext !== 'pdf') {
    return {
      valid: false,
      detectedType: 'unknown',
      error: 'Upload SP Kepengurusan hanya menerima dokumen resmi berformat PDF (.pdf).',
    };
  }

  const magicType = await inspectFileMagicBytes(file);
  if (magicType !== 'pdf') {
    return {
      valid: false,
      detectedType: magicType,
      error:
        'File ditolak: isi biner file bukan PDF asli meskipun berekstensi .pdf. Unggah PDF SP resmi yang valid.',
    };
  }

  try {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;

    if (pageCount < 1) {
      return {
        valid: false,
        detectedType: 'pdf',
        error: 'File PDF SP tidak memiliki halaman.',
      };
    }

    const firstPage = await pdfDoc.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });
    if (viewport.width < 200 || viewport.height < 200) {
      return {
        valid: false,
        detectedType: 'pdf',
        error: 'Dimensi halaman PDF tidak sesuai standar dokumen surat resmi.',
      };
    }

    let extractedText = '';
    try {
      extractedText = await extractPdfText(file);
    } catch {
      extractedText = '';
    }

    const contentCheck = validateSkTextContent(extractedText, file.name, pageCount);
    if (!contentCheck.valid) {
      return {
        valid: false,
        detectedType: 'pdf',
        extractedText,
        pageCount,
        width: viewport.width,
        height: viewport.height,
        error: contentCheck.error,
      };
    }

    return {
      valid: true,
      detectedType: 'pdf',
      extractedText,
      pageCount,
      width: viewport.width,
      height: viewport.height,
    };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/password/i.test(msg)) {
      return {
        valid: false,
        detectedType: 'pdf',
        error: 'File PDF SP terkunci password. Hapus proteksi password sebelum mengunggah.',
      };
    }
    return {
      valid: false,
      detectedType: 'pdf',
      error: 'File PDF rusak atau tidak valid sehingga ditolak oleh sistem.',
    };
  }
}

export async function validateKaderisasiCertificateFile(
  file: File,
  targetStage?: string
): Promise<DocumentValidationResult> {
  if (!file) {
    return { valid: false, detectedType: 'unknown', error: 'Tidak ada file sertifikat yang dipilih.' };
  }

  if (file.size < MIN_DOCUMENT_BYTES) {
    return {
      valid: false,
      detectedType: 'unknown',
      error: 'Ukuran file sertifikat terlalu kecil (< 5 KB) atau kosong.',
    };
  }

  if (file.size > MAX_CERT_FILE_BYTES) {
    return {
      valid: false,
      detectedType: 'unknown',
      error: 'Ukuran file sertifikat maksimal 10 MB.',
    };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const allowedExts = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
  if (!allowedExts.includes(ext)) {
    return {
      valid: false,
      detectedType: 'unknown',
      error:
        'Format file ditolak. Sertifikat pengkaderan hanya menerima file PDF, JPG, PNG, atau WEBP.',
    };
  }

  const magicType = await inspectFileMagicBytes(file);
  if (magicType === 'unknown' || magicType === 'zip_or_office' || magicType === 'html_or_text') {
    return {
      valid: false,
      detectedType: magicType,
      error:
        'File ditolak: format isi file tidak cocok dengan PDF atau gambar sertifikat asli.',
    };
  }

  if (ext === 'pdf' && magicType !== 'pdf') {
    return {
      valid: false,
      detectedType: magicType,
      error: 'File ditolak: ekstensi .pdf tidak sesuai dengan isi file biner PDF asli.',
    };
  }

  if (ext !== 'pdf' && magicType === 'pdf') {
    return {
      valid: false,
      detectedType: magicType,
      error: 'File ditolak: ekstensi gambar tidak sesuai dengan isi file PDF.',
    };
  }

  if ((ext === 'jpg' || ext === 'jpeg') && magicType !== 'jpeg') {
    return {
      valid: false,
      detectedType: magicType,
      error: 'File ditolak: isi file bukan gambar JPEG asli.',
    };
  }
  if (ext === 'png' && magicType !== 'png') {
    return {
      valid: false,
      detectedType: magicType,
      error: 'File ditolak: isi file bukan gambar PNG asli.',
    };
  }
  if (ext === 'webp' && magicType !== 'webp') {
    return {
      valid: false,
      detectedType: magicType,
      error: 'File ditolak: isi file bukan gambar WEBP asli.',
    };
  }

  if (magicType === 'pdf') {
    try {
      const buffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
      const pdfDoc = await loadingTask.promise;
      const pageCount = pdfDoc.numPages;

      if (pageCount < 1) {
        return {
          valid: false,
          detectedType: 'pdf',
          error: 'File PDF sertifikat tidak memiliki halaman.',
        };
      }

      const firstPage = await pdfDoc.getPage(1);
      const viewport = firstPage.getViewport({ scale: 1 });
      if (viewport.width < 220 || viewport.height < 220) {
        return {
          valid: false,
          detectedType: 'pdf',
          error: 'Dimensi halaman PDF terlalu kecil untuk dokumen sertifikat.',
        };
      }

      let extractedText = '';
      try {
        extractedText = await extractPdfText(file);
      } catch {
        extractedText = '';
      }

      const check = validateCertificateTextAndStage(extractedText, file.name, targetStage, pageCount);
      if (!check.valid) {
        return {
          valid: false,
          detectedType: 'pdf',
          extractedText,
          pageCount,
          width: viewport.width,
          height: viewport.height,
          error: check.error,
        };
      }

      return {
        valid: true,
        detectedType: 'pdf',
        extractedText,
        pageCount,
        width: viewport.width,
        height: viewport.height,
      };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/password/i.test(msg)) {
        return {
          valid: false,
          detectedType: 'pdf',
          error: 'File PDF sertifikat terkunci password. Hapus password terlebih dahulu.',
        };
      }
      return {
        valid: false,
        detectedType: 'pdf',
        error: 'File PDF sertifikat rusak atau tidak valid.',
      };
    }
  }

  // Image certificate validation (JPEG / PNG / WEBP)
  try {
    const dims = await readImageDimensions(file);
    const minSide = Math.min(dims.width, dims.height);
    const maxSide = Math.max(dims.width, dims.height);
    const ratio = dims.width / Math.max(1, dims.height);

    if (minSide < 240 || maxSide < 380) {
      return {
        valid: false,
        detectedType: magicType,
        width: dims.width,
        height: dims.height,
        error: `Resolusi gambar terlalu rendah (${dims.width}×${dims.height}px). Gunakan foto/scan sertifikat yang jelas (minimal sisi terpanjang 380px).`,
      };
    }

    if (ratio < 0.52 || ratio > 2.45) {
      return {
        valid: false,
        detectedType: magicType,
        width: dims.width,
        height: dims.height,
        error: 'Proporsi gambar tidak sesuai ukuran sertifikat standar (terlalu memanjang/pipih).',
      };
    }

    const nameAndStageCheck = validateCertificateTextAndStage('', file.name, targetStage, 1);
    if (!nameAndStageCheck.valid) {
      return {
        valid: false,
        detectedType: magicType,
        width: dims.width,
        height: dims.height,
        error: nameAndStageCheck.error,
      };
    }

    return {
      valid: true,
      detectedType: magicType,
      width: dims.width,
      height: dims.height,
    };
  } catch (err: any) {
    return {
      valid: false,
      detectedType: magicType,
      error: err?.message || 'File gambar sertifikat rusak atau tidak valid.',
    };
  }
}
