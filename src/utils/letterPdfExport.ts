import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_IPNU, LOGO_IPPNU, addBrandedHeader } from './pdfUtils';
import { triggerBlobDownload } from './safeDownload';
import { resolveOfficialPaperSpec } from './letterPaperRules';
import { parseAttendeeLabel } from './notulensiAttendance';
import { toRomanNumeral, type LetterAttachmentSheet } from '../types/letterAttachment';
import type { ActivityTor, Workspace, WorkspaceNotulensi } from '../types/workspace';
import {
  computeTorRabByCategory,
  computeTorRabTotal,
  formatRupiahTor,
  normalizeRundownItems,
} from './torTemplates';

export interface OfficialLetterPdfOptions {
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  isPanitiaMode: boolean;
  namaAcaraPanitia?: string;
  tingkatPimpinan: string;
  namaWilayah: string;
  alamatSekretariat: string;
  noHpKop?: string;
  kontakWebsite?: string;
  letterNumber: string;
  bodyText: string;
  isKeputusanTemplate: boolean;
  isDokumenTemplate: boolean;
  isMengetahuiMode: boolean;
  kotaPenerbitan: string;
  tanggalHijriyah: string;
  tanggalMasehiLabel: string;
  namaKetua?: string;
  niaKetua?: string;
  namaSekretaris?: string;
  niaSekretaris?: string;
  namaKetuaIppnu?: string;
  niaKetuaIppnu?: string;
  namaSekretarisIppnu?: string;
  niaSekretarisIppnu?: string;
  showBersamaSekretaris?: boolean;
  namaKetuaPanitia?: string;
  namaSekretarisPanitia?: string;
  sigKetua?: string | null;
  sigSekretaris?: string | null;
  sigKetuaIppnu?: string | null;
  sigSekretarisIppnu?: string | null;
  sigKetuaPanitia?: string | null;
  sigSekretarisPanitia?: string | null;
  stempelUrl?: string | null;
  letterTitle?: string;
  templateName?: string;
  templateType?: string;
  templateCategory?: string;
  templateIndeks?: string;
  kodeIndeksKhusus?: string;
  attachments?: LetterAttachmentSheet[];
}

export interface SuratSummaryPdfOptions {
  jenis: 'Surat Masuk' | 'Surat Keluar';
  nomorSurat: string;
  tanggalUtamaLabel: string;
  tanggalUtamaValue: string;
  tanggalSekunderLabel?: string;
  tanggalSekunderValue?: string;
  pihakLabel: string;
  pihakValue: string;
  perihal: string;
  status: string;
  keteranganLabel?: string;
  keteranganValue?: string;
  catatan?: string;
  emailPengirim?: string;
}

interface LoadedImageAsset {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

function sanitizePdfText(text: string): string {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\r/g, '');
}

async function loadImageAsset(src?: string | null): Promise<LoadedImageAsset | null> {
  if (!src || typeof window === 'undefined') return null;
  try {
    if (src.startsWith('data:image/')) {
      const format = src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
      const dims = await new Promise<{ width: number; height: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 100, height: img.naturalHeight || 100 });
        img.onerror = () => resolve({ width: 100, height: 100 });
        img.src = src;
      });
      return { dataUrl: src, format, ...dims };
    }

    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image blob'));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith('data:image/')) return null;

    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 100, height: img.naturalHeight || 100 });
      img.onerror = () => resolve({ width: 100, height: 100 });
      img.src = dataUrl;
    });

    const format = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
    return { dataUrl, format, ...dims };
  } catch {
    return null;
  }
}

function drawFittedImage(
  doc: jsPDF,
  asset: LoadedImageAsset | null,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  if (!asset) return;
  const ratio = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
  let drawW = boxW;
  let drawH = drawW / ratio;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = drawH * ratio;
  }
  const x = boxX + (boxW - drawW) / 2;
  const y = boxY + (boxH - drawH) / 2;
  doc.addImage(asset.dataUrl, asset.format, x, y, drawW, drawH);
}

export type KopContactKind = 'address' | 'phone' | 'email' | 'website';

export interface KopContactEntry {
  kind: KopContactKind;
  text: string;
}

function splitKopSegments(raw: string): string[] {
  return String(raw || '')
    .split(/\r?\n|\||;/)
    .flatMap((segment) =>
      segment
        .split(/\s+(?=(?:Alamat|Sekretariat|Email|E-mail|No\.?\s*HP|No\.?\s*Telp\.?|Telp\.?|Telepon|HP|WA|WhatsApp|Website|Web)\s*[:.])/i)
        .map((part) => part.trim())
    )
    .filter(Boolean);
}

const INLINE_EMAIL_REGEX = /\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i;

export function resolveKopContactEntries(input: {
  alamatSekretariat: string;
  noHpKop?: string;
  kontakWebsite?: string;
}): KopContactEntry[] {
  const addresses: KopContactEntry[] = [];
  const emails: KopContactEntry[] = [];
  const phones: KopContactEntry[] = [];
  const websites: KopContactEntry[] = [];

  const pushClassified = (rawSeg: string, defaultKind: KopContactKind) => {
    const seg = rawSeg.trim();
    if (!seg) return;

    if (/^(?:email|e-mail)\s*[:.]/i.test(seg)) {
      emails.push({ kind: 'email', text: seg });
      return;
    }
    if (/^(?:no\.?\s*hp|no\.?\s*telp\.?|hp|telp\.?|telepon|wa|whatsapp)\b/i.test(seg)) {
      phones.push({ kind: 'phone', text: seg });
      return;
    }
    if (/^(?:website|web)\s*[:.]/i.test(seg)) {
      websites.push({ kind: 'website', text: seg });
      return;
    }

    // Separate inline email if accidentally combined on the same line as an address
    const emailMatch = seg.match(INLINE_EMAIL_REGEX);
    if (emailMatch && defaultKind === 'address') {
      const emailToken = emailMatch[1];
      const addrPart = seg
        .replace(emailMatch[0], '')
        .replace(/[,;\-|\s]+$/g, '')
        .replace(/^(?:,|;|\-|\|)+\s*/g, '')
        .trim();
      if (addrPart) {
        addresses.push({ kind: 'address', text: addrPart });
      }
      emails.push({ kind: 'email', text: `Email: ${emailToken}` });
      return;
    }

    if (defaultKind === 'phone') {
      phones.push({ kind: 'phone', text: `No. HP: ${seg}` });
      return;
    }

    if (defaultKind === 'website' && (emailMatch || seg.includes('@'))) {
      emails.push({ kind: 'email', text: seg });
      return;
    }

    if (defaultKind === 'address') {
      addresses.push({ kind: 'address', text: seg });
    } else if (defaultKind === 'email') {
      emails.push({ kind: 'email', text: seg });
    } else {
      websites.push({ kind: 'website', text: seg });
    }
  };

  splitKopSegments(input.alamatSekretariat).forEach((seg) => pushClassified(seg, 'address'));
  splitKopSegments(input.noHpKop || '').forEach((seg) => pushClassified(seg, 'phone'));
  splitKopSegments(input.kontakWebsite || '').forEach((seg) => pushClassified(seg, 'website'));

  // Strictly vertical order (atas-bawah): Alamat -> Email -> Website -> No. Telp/HP
  return [...addresses, ...emails, ...websites, ...phones];
}

function drawMiniKopIcon(
  doc: jsPDF,
  kind: KopContactKind,
  x: number,
  y: number,
  color: [number, number, number]
) {
  const s = 1.9;
  doc.setDrawColor(color[0], color[1], color[2]);
  doc.setFillColor(color[0], color[1], color[2]);
  doc.setLineWidth(0.2);

  if (kind === 'address') {
    doc.circle(x + s * 0.5, y + s * 0.35, s * 0.27, 'S');
    doc.line(x + s * 0.25, y + s * 0.47, x + s * 0.5, y + s * 0.94);
    doc.line(x + s * 0.75, y + s * 0.47, x + s * 0.5, y + s * 0.94);
    doc.circle(x + s * 0.5, y + s * 0.35, s * 0.08, 'F');
  } else if (kind === 'phone') {
    doc.roundedRect(x + s * 0.24, y + s * 0.06, s * 0.52, s * 0.88, 0.2, 0.2, 'S');
    doc.line(x + s * 0.4, y + s * 0.22, x + s * 0.6, y + s * 0.22);
    doc.circle(x + s * 0.5, y + s * 0.77, s * 0.07, 'F');
  } else if (kind === 'email') {
    doc.rect(x + s * 0.06, y + s * 0.16, s * 0.88, s * 0.68, 'S');
    doc.line(x + s * 0.06, y + s * 0.18, x + s * 0.5, y + s * 0.54);
    doc.line(x + s * 0.94, y + s * 0.18, x + s * 0.5, y + s * 0.54);
  } else {
    doc.circle(x + s * 0.5, y + s * 0.5, s * 0.42, 'S');
    doc.line(x + s * 0.08, y + s * 0.5, x + s * 0.92, y + s * 0.5);
    doc.line(x + s * 0.5, y + s * 0.08, x + s * 0.5, y + s * 0.92);
  }
}

/**
 * Generates an official PDF directly with jsPDF matching the official paper size
 * and Pedoman Administrasi PP IPNU & IPPNU layout and downloads it cleanly via Blob.
 */
export async function downloadOfficialLetterPdf(options: OfficialLetterPdfOptions): Promise<string> {
  const paperSpec = resolveOfficialPaperSpec({
    organisasi: options.organisasi,
    templateName: options.templateName || options.letterTitle,
    templateType: options.templateType,
    templateCategory: options.templateCategory,
    templateIndeks: options.templateIndeks,
    kodeIndeksKhusus: options.kodeIndeksKhusus,
    isKeputusanTemplate: options.isKeputusanTemplate,
    bodyText: options.bodyText,
  });

  const doc = new jsPDF({
    orientation: paperSpec.orientation,
    unit: 'mm',
    format:
      paperSpec.code === 'A4' || paperSpec.code === 'A4_LANDSCAPE'
        ? 'a4'
        : [paperSpec.widthMm, paperSpec.heightMm],
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 20;
  const fontFamily = options.organisasi === 'IPPNU' ? 'times' : 'helvetica';
  const brandColor: [number, number, number] =
    options.organisasi === 'IPPNU' ? [0, 89, 46] : [0, 102, 51];

  const [logoIpnuAsset, logoIppnuAsset, stempelAsset, sigKetuaAsset, sigSekAsset, sigKetuaIppnuAsset, sigSekIppnuAsset, sigPanitiaKetuaAsset, sigPanitiaSekAsset] =
    await Promise.all([
      options.organisasi === 'IPNU' || options.organisasi === 'BERSAMA' ? loadImageAsset(LOGO_IPNU) : Promise.resolve(null),
      options.organisasi === 'IPPNU' || options.organisasi === 'BERSAMA' ? loadImageAsset(LOGO_IPPNU) : Promise.resolve(null),
      loadImageAsset(options.stempelUrl),
      loadImageAsset(options.sigKetua),
      loadImageAsset(options.sigSekretaris),
      loadImageAsset(options.sigKetuaIppnu),
      loadImageAsset(options.sigSekretarisIppnu),
      loadImageAsset(options.sigKetuaPanitia),
      loadImageAsset(options.sigSekretarisPanitia),
    ]);

  let y = 14;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 18;
    }
  };

  const renderJustifiedLines = (text: string, x: number, maxWidth: number) => {
    const clean = text.trim();
    if (!clean) return;
    const wrapped = doc.splitTextToSize(clean, maxWidth) as string[];
    wrapped.forEach((wl, wIdx) => {
      ensureSpace(lineH);
      const isLast = wIdx === wrapped.length - 1;
      const wordCount = wl.trim().split(/\s+/).filter(Boolean).length;
      if (!isLast && wordCount >= 3) {
        doc.text(wl.trim(), x, y, { align: 'justify', maxWidth });
      } else {
        doc.text(wl.trim(), x, y, { align: 'left' });
      }
      y += lineH;
    });
  };

  // --- 1. KOP SURAT (reused identically on page 1 and every added attachment page) ---
  const kopContactEntries = resolveKopContactEntries({
    alamatSekretariat: options.alamatSekretariat,
    noHpKop: options.noHpKop,
    kontakWebsite: options.kontakWebsite,
  });

  const drawOfficialKop = () => {
    const logoStartY = y;
    const logoBoxSize = options.organisasi === 'BERSAMA' ? 24 : 28;
    if (options.organisasi === 'BERSAMA') {
      drawFittedImage(doc, logoIpnuAsset, marginX, logoStartY, 24, 24);
      drawFittedImage(doc, logoIppnuAsset, marginX + 25.5, logoStartY, 24, 24);
    } else if (options.organisasi === 'IPPNU') {
      drawFittedImage(doc, logoIppnuAsset, marginX, logoStartY, 28, 28);
    } else {
      drawFittedImage(doc, logoIpnuAsset, marginX, logoStartY, 28, 28);
    }

    const kopRightX = pageWidth - marginX;
    const kopTextMaxWidth = options.organisasi === 'BERSAMA' ? contentWidth - 53 : contentWidth - 32;
    let kopY = logoStartY + 3.5;

    doc.setTextColor(brandColor[0], brandColor[1], brandColor[2]);
    doc.setFont(fontFamily, 'bold');

    if (options.isPanitiaMode) {
      doc.setFontSize(10.5);
      const panTitle = sanitizePdfText(
        `PANITIA PELAKSANA ${(options.namaAcaraPanitia || 'KEGIATAN').toUpperCase()}`
      );
      const panLines = doc.splitTextToSize(panTitle, kopTextMaxWidth) as string[];
      panLines.forEach((line) => {
        doc.text(line, kopRightX, kopY, { align: 'right' });
        kopY += 4.4;
      });
    }

    doc.setFontSize(11);
    doc.text(sanitizePdfText(options.tingkatPimpinan.toUpperCase()), kopRightX, kopY, { align: 'right' });
    kopY += 4.8;

    if (options.organisasi === 'BERSAMA') {
      doc.setFontSize(12.5);
      doc.text('IKATAN PELAJAR NAHDLATUL ULAMA', kopRightX, kopY, { align: 'right' });
      kopY += 4.8;
      doc.text('IKATAN PELAJAR PUTRI NAHDLATUL ULAMA', kopRightX, kopY, { align: 'right' });
      kopY += 4.8;
    } else {
      doc.setFontSize(14);
      doc.text(
        options.organisasi === 'IPPNU'
          ? 'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
          : 'IKATAN PELAJAR NAHDLATUL ULAMA',
        kopRightX,
        kopY,
        { align: 'right' }
      );
      kopY += 5.2;
    }

    doc.setFontSize(11);
    doc.text(sanitizePdfText(options.namaWilayah.toUpperCase()), kopRightX, kopY, { align: 'right' });
    kopY += 4.0;

    doc.setFont(fontFamily, 'normal');
    doc.setTextColor(55, 65, 81);
    doc.setFontSize(6.8);

    const miniIconSize = 1.9;
    const textRightX = kopRightX - miniIconSize - 1.2;
    const contactWrapWidth = Math.max(40, kopTextMaxWidth - (miniIconSize + 1.8));
    kopContactEntries.forEach((entry) => {
      const wrapped = doc.splitTextToSize(sanitizePdfText(entry.text), contactWrapWidth) as string[];
      wrapped.forEach((wl, idx) => {
        doc.setTextColor(55, 65, 81);
        doc.text(wl, textRightX, kopY, { align: 'right' });
        if (idx === 0) {
          drawMiniKopIcon(doc, entry.kind, kopRightX - miniIconSize, kopY - 1.7, brandColor);
        }
        kopY += 3.0;
      });
    });

    y = Math.max(kopY + 1, logoStartY + logoBoxSize + 1.5);
    doc.setDrawColor(brandColor[0], brandColor[1], brandColor[2]);
    doc.setLineWidth(0.7);
    doc.line(marginX, y, pageWidth - marginX, y);
    doc.setLineWidth(0.25);
    doc.line(marginX, y + 1.1, pageWidth - marginX, y + 1.1);
    y += 7;
  };

  drawOfficialKop();

  // --- 2. BODY SURAT ---
  doc.setTextColor(17, 24, 39);
  const bodyFontSize = options.organisasi === 'IPPNU' ? 12 : 11;
  const lineH = options.organisasi === 'IPPNU' ? 5.3 : 5.0;
  const paragraphs = sanitizePdfText(options.bodyText).split('\n\n');

  for (const rawPara of paragraphs) {
    const trimmed = rawPara.trim();
    if (!trimmed) continue;
    const lines = trimmed.split('\n');
    const firstLineUpper = lines[0].trim();

    // 2a. Centered Document Title Block
    const isDocTitle =
      /^(SURAT KEPUTUSAN|SURAT TUGAS|SURAT MANDAT|SURAT KETERANGAN|SURAT PERINGATAN|BERITA ACARA|LEMBAR PENGESAHAN)/i.test(
        firstLineUpper
      ) && firstLineUpper === firstLineUpper.toUpperCase();
    if (isDocTitle) {
      const hasCenteredNomor = lines.length >= 2 && /^nomor\s*:/i.test(lines[1].trim());
      const restLines = hasCenteredNomor ? lines.slice(2) : lines.slice(1);
      ensureSpace(16);
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(11.5);
      doc.text(firstLineUpper, pageWidth / 2, y, { align: 'center' });
      if (/^SURAT\s+/i.test(firstLineUpper)) {
        const tw = doc.getTextWidth(firstLineUpper);
        doc.setDrawColor(17, 24, 39);
        doc.setLineWidth(0.35);
        doc.line(pageWidth / 2 - tw / 2, y + 0.9, pageWidth / 2 + tw / 2, y + 0.9);
      }
      y += 5.2;

      if (hasCenteredNomor) {
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(10.5);
        doc.text(lines[1].trim(), pageWidth / 2, y, { align: 'center' });
        y += 5;
      }

      for (const rl of restLines) {
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(10.5);
        const wrapped = doc.splitTextToSize(rl.trim(), contentWidth) as string[];
        wrapped.forEach((wl) => {
          ensureSpace(lineH);
          doc.text(wl, pageWidth / 2, y, { align: 'center' });
          y += lineH;
        });
      }
      y += 3;
      continue;
    }

    // 2b. Centered SK sections (Tentang:, MEMUTUSKAN)
    if (/^Tentang\s*:/i.test(firstLineUpper) || firstLineUpper === 'MEMUTUSKAN') {
      ensureSpace(10);
      lines.forEach((line, idx) => {
        const tLine = line.trim();
        doc.setFont(fontFamily, firstLineUpper === 'MEMUTUSKAN' || idx > 0 ? 'bold' : 'normal');
        doc.setFontSize(10.5);
        const wrapped = doc.splitTextToSize(tLine, contentWidth) as string[];
        wrapped.forEach((wl) => {
          ensureSpace(lineH);
          doc.text(wl, pageWidth / 2, y, { align: 'center' });
          y += lineH;
        });
      });
      y += 2.5;
      continue;
    }

    // 2c. Pipe-delimited table
    if (lines.length >= 2 && lines.every((l) => l.includes('|'))) {
      const rows = lines.map((l) => l.split('|').map((c) => c.trim()));
      ensureSpace(24);
      autoTable(doc, {
        startY: y,
        margin: { left: marginX, right: marginX },
        head: [rows[0]],
        body: rows.slice(1),
        theme: 'grid',
        styles: { font: fontFamily, fontSize: 9.5, textColor: [17, 24, 39], lineColor: [55, 65, 81] },
        headStyles: { fillColor: [243, 244, 246], textColor: [17, 24, 39], fontStyle: 'bold' },
      });
      y = ((doc as any).lastAutoTable?.finalY || y + 20) + 4;
      continue;
    }

    // 2d. Nomor / Lampiran / Perihal Meta block
    const startsWithMeta = lines.some((l) => /^(nomor|no|lampiran|perihal|hal)\s*:/i.test(l.trim()));
    if (startsWithMeta) {
      ensureSpace(16);
      const labelW = 24;
      for (const line of lines) {
        const tLine = line.trim();
        const match = tLine.match(/^(nomor|no|lampiran|perihal|hal)\s*:\s*(.*)$/i);
        if (match) {
          const rawLabel = match[1].toLowerCase();
          const label =
            rawLabel === 'nomor' || rawLabel === 'no'
              ? 'Nomor'
              : rawLabel === 'lampiran'
              ? 'Lampiran'
              : 'Perihal';
          const val = (match[2].trim() || (label === 'Nomor' ? options.letterNumber : '-'));
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(bodyFontSize);
          doc.text(label, marginX, y);
          doc.text(':', marginX + labelW - 3, y);
          doc.setFont(fontFamily, label === 'Perihal' || label === 'Nomor' ? 'bold' : 'normal');
          const valText = label === 'Perihal' ? val.toUpperCase() : val;
          const wrapped = doc.splitTextToSize(valText, contentWidth - labelW) as string[];
          wrapped.forEach((wl) => {
            ensureSpace(lineH);
            doc.text(wl, marginX + labelW, y);
            y += lineH;
          });
        } else if (tLine) {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(bodyFontSize);
          renderJustifiedLines(tLine, marginX, contentWidth);
        }
      }
      y += 2.5;
      continue;
    }

    // 2e. Schedule / Identity / SK Dictum key-value block
    const detailKeyRegex =
      /^(hari\/tanggal|waktu|tempat|lokasi|agenda|materi|tema|penggunaan|kontribusi|jumlah peserta|nama|nia|jabatan|alamat|nama organisasi|alamat kantor|status bangunan|ditetapkan di|pada tanggal|memperhatikan|menimbang|mengingat|menetapkan|pertama|kedua|ketiga|keempat|kelima|\d+\.\s*(?:jenis rapat|waktu pelaksanaan|pimpinan sidang|notulis rapat|jumlah kehadiran|ketua|sekretaris|bendahara|ketua terpilih|demisioner|anggota formatur|calon ketua\s*(?:i|ii|1|2))|ketua sidang|sekretaris)\s*:/i;

    if (lines.some((l) => detailKeyRegex.test(l.trim()))) {
      const isSKBlock = lines.some((l) =>
        /^(MEMPERHATIKAN|MENIMBANG|MENGINGAT|MENETAPKAN|Pertama|Kedua|Ketiga)/i.test(l.trim())
      );
      const indent = isSKBlock ? 0 : 8;
      const keyW = isSKBlock ? 34 : 36;
      ensureSpace(lines.length * lineH + 4);
      for (const line of lines) {
        const tLine = line.trim();
        if (!tLine) continue;
        const colonIdx = tLine.indexOf(':');
        if (colonIdx !== -1 && (detailKeyRegex.test(tLine) || colonIdx < 36)) {
          const label = tLine.slice(0, colonIdx).trim();
          const val = tLine.slice(colonIdx + 1).trim();
          doc.setFont(fontFamily, isSKBlock ? 'bold' : 'normal');
          doc.setFontSize(bodyFontSize);
          doc.text(label, marginX + indent, y);
          doc.text(':', marginX + indent + keyW - 3, y);
          doc.setFont(fontFamily, isSKBlock ? 'normal' : 'bold');
          if (val) {
            renderJustifiedLines(val, marginX + indent + keyW, contentWidth - indent - keyW);
          } else {
            y += lineH;
          }
        } else {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(bodyFontSize);
          renderJustifiedLines(tLine, marginX + indent + keyW, contentWidth - indent - keyW);
        }
      }
      y += 2.5;
      continue;
    }

    // 2f. Standard paragraph, Recipient block, or Greetings
    const isGreeting =
      trimmed.toLowerCase().includes("assalamu'alaikum") ||
      trimmed.toLowerCase().includes('bismillah') ||
      trimmed.toLowerCase().includes('wallahul muwaffiq') ||
      trimmed.toLowerCase().includes("wassalamu'alaikum");
    const isYth = trimmed.startsWith('Yth.') || trimmed.startsWith('Kepada Yth.');

    if (isYth) {
      ensureSpace(lines.length * lineH + 2);
      lines.forEach((line, idx) => {
        doc.setFont(fontFamily, idx === 0 ? 'bold' : 'normal');
        doc.setFontSize(bodyFontSize);
        const xOffset = idx === 0 ? marginX : marginX + 5;
        const wrapped = doc.splitTextToSize(line.trim(), contentWidth - (idx === 0 ? 0 : 5)) as string[];
        wrapped.forEach((wl) => {
          ensureSpace(lineH);
          doc.text(wl, xOffset, y);
          y += lineH;
        });
      });
      y += 2.5;
      continue;
    }

    if (isGreeting) {
      lines.forEach((line) => {
        const tLine = line.trim();
        const lower = tLine.toLowerCase();
        const isItalicLine =
          lower.includes("assalamu'alaikum") ||
          lower.includes("wassalamu'alaikum") ||
          lower.includes('wallahul muwaffiq') ||
          lower.includes('bismillah');
        const hasUnderline =
          lower.includes("assalamu'alaikum") || lower.includes('wallahul muwaffiq');
        doc.setFont(fontFamily, isItalicLine ? 'bolditalic' : 'normal');
        doc.setFontSize(bodyFontSize);
        if (isItalicLine) {
          const wrapped = doc.splitTextToSize(tLine, contentWidth) as string[];
          wrapped.forEach((wl) => {
            ensureSpace(lineH);
            doc.text(wl, marginX, y);
            if (hasUnderline) {
              const tw = doc.getTextWidth(wl);
              doc.setDrawColor(17, 24, 39);
              doc.setLineWidth(0.28);
              doc.line(marginX, y + 0.9, marginX + tw, y + 0.9);
            }
            y += lineH;
          });
        } else {
          renderJustifiedLines(tLine, marginX, contentWidth);
        }
      });
      y += 2.5;
      continue;
    }

    // Regular paragraphs (supports multiple lines)
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(bodyFontSize);
    for (const line of lines) {
      renderJustifiedLines(line, marginX, contentWidth);
    }
    y += 2.5;
  }

  // --- 3. TANGGAL & BLOK TANDA TANGAN ---
  if (!options.isDokumenTemplate) {
    ensureSpace(58);
    y += 3;

    if (options.isKeputusanTemplate) {
      const blockX = pageWidth - marginX - 66;
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(10);
      doc.text('Ditetapkan di', blockX, y);
      doc.text(':', blockX + 24, y);
      doc.setFont(fontFamily, 'bold');
      doc.text(sanitizePdfText(options.kotaPenerbitan), blockX + 27, y);
      y += 4.6;

      doc.setFont(fontFamily, 'normal');
      doc.text('Pada Tanggal', blockX, y);
      doc.text(':', blockX + 24, y);
      const hijri = sanitizePdfText(options.tanggalHijriyah);
      const masehi = sanitizePdfText(`${options.tanggalMasehiLabel} M`);
      doc.text(hijri, blockX + 27, y);
      const sepW = Math.max(doc.getTextWidth(hijri), doc.getTextWidth(masehi));
      doc.setDrawColor(17, 24, 39);
      doc.setLineWidth(0.3);
      doc.line(blockX + 27, y + 1.2, blockX + 27 + sepW, y + 1.2);
      y += 4.6;
      doc.text(masehi, blockX + 27, y);
      y += 6;
    } else {
      const hijri = sanitizePdfText(options.tanggalHijriyah);
      const masehi = sanitizePdfText(`${options.tanggalMasehiLabel} M`);
      const kotaPrefix = sanitizePdfText(`${options.kotaPenerbitan}, `);
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(10);
      const dateW = Math.max(doc.getTextWidth(hijri), doc.getTextWidth(masehi));
      const kotaW = doc.getTextWidth(kotaPrefix);
      const startDateX = pageWidth - marginX - dateW;
      doc.text(kotaPrefix, startDateX - kotaW, y);
      doc.text(hijri, startDateX, y);
      doc.setDrawColor(17, 24, 39);
      doc.setLineWidth(0.3);
      doc.line(startDateX, y + 1.2, startDateX + dateW, y + 1.2);
      y += 4.6;
      doc.text(masehi, startDateX, y);
      y += 6;
    }

    const drawCenteredOrgTitleBlock = (withPanitiaHeader: boolean) => {
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(10);
      if (withPanitiaHeader) {
        doc.text(
          sanitizePdfText(`PANITIA PELAKSANA ${(options.namaAcaraPanitia || 'KEGIATAN').toUpperCase()}`),
          pageWidth / 2,
          y,
          { align: 'center' }
        );
        y += 4.5;
      } else if (!options.isKeputusanTemplate && options.isMengetahuiMode) {
        doc.text('MENGETAHUI,', pageWidth / 2, y, { align: 'center' });
        y += 4.5;
      }
      doc.text(sanitizePdfText(options.tingkatPimpinan.toUpperCase()), pageWidth / 2, y, { align: 'center' });
      y += 4.5;
      if (options.organisasi === 'BERSAMA') {
        doc.text('IKATAN PELAJAR NAHDLATUL ULAMA', pageWidth / 2, y, { align: 'center' });
        y += 4.5;
        doc.text('IKATAN PELAJAR PUTRI NAHDLATUL ULAMA', pageWidth / 2, y, { align: 'center' });
        y += 4.5;
      } else {
        doc.text(
          options.organisasi === 'IPPNU'
            ? 'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
            : 'IKATAN PELAJAR NAHDLATUL ULAMA',
          pageWidth / 2,
          y,
          { align: 'center' }
        );
        y += 4.5;
      }
      doc.text(sanitizePdfText(options.namaWilayah.toUpperCase()), pageWidth / 2, y, { align: 'center' });
      y += 5;
    };

    const drawSignatoryRow = (
      left: { name: string; role: string; nia?: string; sig?: LoadedImageAsset | null },
      right: { name: string; role: string; nia?: string; sig?: LoadedImageAsset | null },
      withStempel: boolean
    ) => {
      ensureSpace(34);
      const colLeftCenter = marginX + contentWidth * 0.25;
      const colRightCenter = marginX + contentWidth * 0.75;

      if (withStempel && stempelAsset) {
        drawFittedImage(doc, stempelAsset, pageWidth / 2 - 14, y - 2, 28, 28);
      }

      if (left.sig) {
        drawFittedImage(doc, left.sig, colLeftCenter - 18, y, 36, 16);
      }
      if (right.sig) {
        drawFittedImage(doc, right.sig, colRightCenter - 18, y, 36, 16);
      }
      y += 18;

      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(10);
      doc.text(sanitizePdfText(left.name.toUpperCase()), colLeftCenter, y, { align: 'center' });
      doc.text(sanitizePdfText(right.name.toUpperCase()), colRightCenter, y, { align: 'center' });
      y += 4.2;

      doc.setFont(fontFamily, 'italic');
      doc.setFontSize(9.2);
      doc.text(sanitizePdfText(left.role), colLeftCenter, y, { align: 'center' });
      doc.text(sanitizePdfText(right.role), colRightCenter, y, { align: 'center' });
      y += 4;

      if (left.nia || right.nia) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(8.5);
        if (left.nia) doc.text(sanitizePdfText(`NIA. ${left.nia}`), colLeftCenter, y, { align: 'center' });
        if (right.nia) doc.text(sanitizePdfText(`NIA. ${right.nia}`), colRightCenter, y, { align: 'center' });
        y += 4.5;
      }
    };

    if (options.isPanitiaMode) {
      drawCenteredOrgTitleBlock(true);
      drawSignatoryRow(
        {
          name: options.namaKetuaPanitia || '[NAMA KETUA PANITIA]',
          role: 'Ketua Panitia',
          sig: sigPanitiaKetuaAsset,
        },
        {
          name: options.namaSekretarisPanitia || '[NAMA SEKRETARIS PANITIA]',
          role: 'Sekretaris Panitia',
          sig: sigPanitiaSekAsset,
        },
        true
      );
      y += 4;
      ensureSpace(46);
      drawCenteredOrgTitleBlock(false);
      if (options.organisasi === 'BERSAMA') {
        drawSignatoryRow(
          { name: options.namaKetua || '[NAMA KETUA IPNU]', role: 'Ketua IPNU', nia: options.niaKetua, sig: sigKetuaAsset },
          { name: options.namaKetuaIppnu || '[NAMA KETUA IPPNU]', role: 'Ketua IPPNU', nia: options.niaKetuaIppnu, sig: sigKetuaIppnuAsset },
          true
        );
      } else {
        drawSignatoryRow(
          { name: options.namaKetua || '[NAMA KETUA]', role: 'Ketua', nia: options.niaKetua, sig: sigKetuaAsset },
          { name: options.namaSekretaris || '[NAMA SEKRETARIS]', role: 'Sekretaris', nia: options.niaSekretaris, sig: sigSekAsset },
          true
        );
      }
    } else if (options.organisasi === 'BERSAMA') {
      drawCenteredOrgTitleBlock(false);
      drawSignatoryRow(
        { name: options.namaKetua || '[NAMA KETUA IPNU]', role: 'Ketua IPNU', nia: options.niaKetua, sig: sigKetuaAsset },
        { name: options.namaKetuaIppnu || '[NAMA KETUA IPPNU]', role: 'Ketua IPPNU', nia: options.niaKetuaIppnu, sig: sigKetuaIppnuAsset },
        true
      );
      if (options.showBersamaSekretaris) {
        y += 3;
        drawSignatoryRow(
          { name: options.namaSekretaris || '[NAMA SEKRETARIS IPNU]', role: 'Sekretaris IPNU', nia: options.niaSekretaris, sig: sigSekAsset },
          { name: options.namaSekretarisIppnu || '[NAMA SEKRETARIS IPPNU]', role: 'Sekretaris IPPNU', nia: options.niaSekretarisIppnu, sig: sigSekIppnuAsset },
          false
        );
      }
    } else {
      drawCenteredOrgTitleBlock(false);
      drawSignatoryRow(
        { name: options.namaKetua || '[NAMA KETUA]', role: 'Ketua', nia: options.niaKetua, sig: sigKetuaAsset },
        { name: options.namaSekretaris || '[NAMA SEKRETARIS]', role: 'Sekretaris', nia: options.niaSekretaris, sig: sigSekAsset },
        true
      );
    }
  }

  // --- 4. MOTTO ORGANISASI ---
  ensureSpace(10);
  y += 4;
  doc.setFont(fontFamily, 'bolditalic');
  doc.setFontSize(9.5);
  doc.setTextColor(brandColor[0], brandColor[1], brandColor[2]);
  doc.text('Belajar, Berjuang, Bertakwa', marginX, y);

  // --- 5. LEMBAR LAMPIRAN TAMBAHAN (MULTI-HALAMAN) ---
  const attachments = Array.isArray(options.attachments) ? options.attachments : [];
  if (attachments.length > 0) {
    for (let attIdx = 0; attIdx < attachments.length; attIdx += 1) {
      const att = attachments[attIdx];
      doc.addPage();
      y = 14;
      drawOfficialKop();

      const roman = toRomanNumeral(attIdx + 1);
      const orgLabel = options.organisasi === 'BERSAMA' ? 'IPNU - IPPNU' : options.organisasi;

      // Right-aligned official Lampiran meta header
      const metaX = pageWidth - marginX - 78;
      doc.setTextColor(17, 24, 39);
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(9.5);
      doc.text(`LAMPIRAN ${roman}`, metaX, y);
      y += 4.2;

      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(9);
      const docTitleLines = doc.splitTextToSize(
        sanitizePdfText(
          `Surat ${options.tingkatPimpinan} ${orgLabel} ${options.namaWilayah}`
        ),
        78
      ) as string[];
      docTitleLines.forEach((line) => {
        doc.text(line, metaX, y);
        y += 3.8;
      });
      doc.text(sanitizePdfText(`Nomor : ${options.letterNumber}`), metaX, y);
      y += 3.8;
      if (att.subtitle) {
        const subLines = doc.splitTextToSize(sanitizePdfText(`Tentang : ${att.subtitle}`), 78) as string[];
        subLines.forEach((line) => {
          doc.text(line, metaX, y);
          y += 3.8;
        });
      }

      y += 1.5;
      doc.setDrawColor(156, 163, 175);
      doc.setLineWidth(0.35);
      doc.line(metaX, y, pageWidth - marginX, y);
      y += 6;

      // Attachment Main Heading
      if (att.title?.trim()) {
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(11.5);
        doc.setTextColor(17, 24, 39);
        const titleLines = doc.splitTextToSize(sanitizePdfText(att.title.trim().toUpperCase()), contentWidth) as string[];
        titleLines.forEach((line) => {
          ensureSpace(5.5);
          doc.text(line, pageWidth / 2, y, { align: 'center' });
          y += 5.2;
        });
        y += 2;
      }

      if (att.introText?.trim()) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(10.5);
        doc.setTextColor(17, 24, 39);
        sanitizePdfText(att.introText.trim())
          .split('\n')
          .forEach((line) => {
            renderJustifiedLines(line, marginX, contentWidth);
          });
        y += 3;
      }

      // Attachment Table
      if (att.columns && att.columns.length > 0 && att.kind !== 'dokumen_teks') {
        const cleanHead = att.columns.map((c) => sanitizePdfText(c));
        const cleanBody = (att.rows || []).map((row) =>
          cleanHead.map((_, colIdx) => sanitizePdfText(row[colIdx] ?? ''))
        );
        const isRabSheet = att.kind === 'rincian_anggaran';
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX, top: 18, bottom: 20 },
          head: [cleanHead],
          body: cleanBody.length > 0 ? cleanBody : [cleanHead.map(() => '-')],
          theme: 'grid',
          styles: {
            font: fontFamily,
            fontSize: 9.5,
            textColor: [17, 24, 39],
            lineColor: [55, 65, 81],
            cellPadding: 2.5,
          },
          headStyles: {
            fillColor: [243, 244, 246],
            textColor: [17, 24, 39],
            fontStyle: 'bold',
          },
          columnStyles: isRabSheet
            ? {
                0: { cellWidth: 14, halign: 'center' },
                3: { cellWidth: 38, halign: 'right' },
              }
            : cleanHead[0]?.toLowerCase() === 'no'
            ? { 0: { cellWidth: 12, halign: 'center' } }
            : undefined,
          didParseCell: isRabSheet
            ? (hookData) => {
                if (hookData.section !== 'body') return;
                const rowVals = cleanBody[hookData.row.index] || [];
                const col0 = (rowVals[0] || '').trim();
                const col1 = (rowVals[1] || '').trim().toLowerCase();
                const isGroupHeader = /^\d+$/.test(col0) && !(rowVals[2] || '').trim() && !(rowVals[3] || '').trim();
                const isSubtotal = col1.startsWith('subtotal');
                const isTotal = col1.startsWith('total');
                if (isGroupHeader || isTotal) {
                  hookData.cell.styles.fontStyle = 'bold';
                  hookData.cell.styles.fillColor = isTotal ? [236, 253, 245] : [241, 245, 249];
                } else if (isSubtotal) {
                  hookData.cell.styles.fontStyle = 'bold';
                  hookData.cell.styles.fillColor = [248, 250, 252];
                }
              }
            : undefined,
        });
        y = ((doc as any).lastAutoTable?.finalY || y + 20) + 6;
      }

      // Attachment Narrative Continuation Body
      if (att.bodyText?.trim()) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(17, 24, 39);
        const attParas = sanitizePdfText(att.bodyText).split('\n\n');
        for (const para of attParas) {
          const pLines = para.split('\n');
          for (const pl of pLines) {
            renderJustifiedLines(pl, marginX, contentWidth);
          }
          y += 2.5;
        }
      }

      // Optional Signatory Block on Attachment Page
      if (att.includeSignatory && !options.isDokumenTemplate) {
        ensureSpace(46);
        y += 3;
        const hijri = sanitizePdfText(options.tanggalHijriyah);
        const masehi = sanitizePdfText(`${options.tanggalMasehiLabel} M`);
        const kotaPrefix = sanitizePdfText(`${options.kotaPenerbitan}, `);
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9.5);
        const dateW = Math.max(doc.getTextWidth(hijri), doc.getTextWidth(masehi));
        const kotaW = doc.getTextWidth(kotaPrefix);
        const startDateX = pageWidth - marginX - dateW;
        doc.text(kotaPrefix, startDateX - kotaW, y);
        doc.text(hijri, startDateX, y);
        doc.setDrawColor(17, 24, 39);
        doc.setLineWidth(0.28);
        doc.line(startDateX, y + 1.1, startDateX + dateW, y + 1.1);
        y += 4.3;
        doc.text(masehi, startDateX, y);
        y += 6;

        const colLeftCenter = marginX + contentWidth * 0.25;
        const colRightCenter = marginX + contentWidth * 0.75;
        if (stempelAsset) {
          drawFittedImage(doc, stempelAsset, pageWidth / 2 - 12, y - 1, 24, 24);
        }
        if (sigKetuaAsset) {
          drawFittedImage(doc, sigKetuaAsset, colLeftCenter - 16, y, 32, 14);
        }
        if (options.organisasi === 'BERSAMA' ? sigKetuaIppnuAsset : sigSekAsset) {
          drawFittedImage(
            doc,
            options.organisasi === 'BERSAMA' ? sigKetuaIppnuAsset : sigSekAsset,
            colRightCenter - 16,
            y,
            32,
            14
          );
        }
        y += 16;

        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(9.5);
        const leftName = options.namaKetua || (options.organisasi === 'BERSAMA' ? '[NAMA KETUA IPNU]' : '[NAMA KETUA]');
        const rightName =
          options.organisasi === 'BERSAMA'
            ? options.namaKetuaIppnu || '[NAMA KETUA IPPNU]'
            : options.namaSekretaris || '[NAMA SEKRETARIS]';
        const leftRole = options.organisasi === 'BERSAMA' ? 'Ketua IPNU' : 'Ketua';
        const rightRole = options.organisasi === 'BERSAMA' ? 'Ketua IPPNU' : 'Sekretaris';

        doc.text(sanitizePdfText(leftName.toUpperCase()), colLeftCenter, y, { align: 'center' });
        doc.text(sanitizePdfText(rightName.toUpperCase()), colRightCenter, y, { align: 'center' });
        y += 4;
        doc.setFont(fontFamily, 'italic');
        doc.setFontSize(9);
        doc.text(leftRole, colLeftCenter, y, { align: 'center' });
        doc.text(rightRole, colRightCenter, y, { align: 'center' });
      }
    }
  }

  const safeNumber = (options.letterNumber || 'Surat_Resmi')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const safeTitle = (options.letterTitle || 'Surat')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const filename = `${safeTitle}_${safeNumber || 'Resmi'}.pdf`;

  const blob = doc.output('blob');
  triggerBlobDownload(blob, filename, 'application/pdf');
  return filename;
}

/**
 * Generates an official archive summary PDF for Surat Masuk / Surat Keluar items
 * when no uploaded attachment exists (or as an offline-safe document record).
 */
export function downloadSuratSummaryPdf(options: SuratSummaryPdfOptions): string {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const nowStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const startY = addBrandedHeader(doc, {
    title: `ARSIP ${options.jenis.toUpperCase()}`,
    subtitle: 'Dokumen Ringkasan Agenda Persuratan Caruban Core',
    date: nowStr,
  });

  const rows: string[][] = [
    ['Nomor Surat', options.nomorSurat || '-'],
    [options.tanggalUtamaLabel, options.tanggalUtamaValue || '-'],
  ];

  if (options.tanggalSekunderLabel && options.tanggalSekunderValue) {
    rows.push([options.tanggalSekunderLabel, options.tanggalSekunderValue]);
  }

  rows.push([options.pihakLabel, options.pihakValue || '-']);
  if (options.emailPengirim) {
    rows.push(['Email Pengirim', options.emailPengirim]);
  }
  rows.push(['Perihal', options.perihal || '-']);
  if (options.keteranganLabel && options.keteranganValue) {
    rows.push([options.keteranganLabel, options.keteranganValue]);
  }
  rows.push(['Status', options.status || '-']);
  if (options.catatan) {
    rows.push(['Catatan Peninjauan', options.catatan]);
  }

  autoTable(doc, {
    startY: startY + 4,
    head: [['Atribut Dokumen', 'Keterangan']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
    },
    styles: { fontSize: 10, cellPadding: 4 },
  });

  const safeNomor = (options.nomorSurat || 'Arsip')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const prefix = options.jenis === 'Surat Masuk' ? 'Surat_Masuk' : 'Surat_Keluar';
  const filename = `${prefix}_${safeNomor || 'Dokumen'}.pdf`;

  const blob = doc.output('blob');
  triggerBlobDownload(blob, filename, 'application/pdf');
  return filename;
}

export function downloadNotulensiPdf(params: {
  workspace: Workspace;
  notulensi: WorkspaceNotulensi;
}): string {
  const { workspace, notulensi } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const subtitle = `${workspace.tingkatan} ${workspace.banom} ${workspace.nama_lembaga} · ${notulensi.jenis_rapat}`;
  let y =
    addBrandedHeader(doc, {
      title: 'NOTULENSI RAPAT / DISKUSI',
      subtitle: sanitizePdfText(subtitle),
      date: sanitizePdfText(notulensi.tanggal || '-'),
    }) + 4;

  const waktuLabel =
    notulensi.waktu_mulai || notulensi.waktu_selesai
      ? `${notulensi.waktu_mulai || '--:--'} s.d. ${notulensi.waktu_selesai || 'Selesai'} WIB`
      : '-';

  const metaRows: string[][] = [
    ['Judul Rapat / Diskusi', sanitizePdfText(notulensi.judul_rapat || '-')],
    ['Jenis Forum', sanitizePdfText(notulensi.jenis_rapat || '-')],
    ['Hari / Tanggal', sanitizePdfText(notulensi.tanggal || '-')],
    ['Waktu', sanitizePdfText(waktuLabel)],
    ['Tempat / Media', sanitizePdfText(notulensi.tempat || '-')],
    ['Pimpinan Rapat', sanitizePdfText(notulensi.pimpinan_rapat || '-')],
    ['Notulis', sanitizePdfText(notulensi.notulis_nama || '-')],
    ['Status Dokumen', sanitizePdfText(notulensi.status || 'Draft')],
  ];
  if (notulensi.linked_agenda_title) {
    metaRows.push(['Agenda Tertaut', sanitizePdfText(notulensi.linked_agenda_title)]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Informasi Forum', 'Keterangan']],
    body: metaRows,
    theme: 'grid',
    headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
    },
    styles: { fontSize: 9.5, cellPadding: 3 },
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 30) + 6;
  const pageHeight = doc.internal.pageSize.getHeight();
  const ensurePage = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Peserta Hadir
  ensurePage(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);
  doc.text(`1. Daftar Peserta Hadir (${notulensi.peserta_hadir?.length || 0} Orang)`, 14, y);
  y += 4;
  if (notulensi.peserta_hadir && notulensi.peserta_hadir.length > 0) {
    const attendeeRows = notulensi.peserta_hadir.map((entry, idx) => {
      const parsed = parseAttendeeLabel(entry);
      return [
        String(idx + 1),
        sanitizePdfText(parsed.nama || entry),
        sanitizePdfText(parsed.unsur || '-'),
        'Hadir',
      ];
    });
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['No', 'Nama Peserta', 'Jabatan / Unsur', 'Keterangan']],
      body: attendeeRows,
      theme: 'grid',
      headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: 'auto', fontStyle: 'bold' },
        2: { cellWidth: 62 },
        3: { cellWidth: 24, halign: 'center' },
      },
      styles: { fontSize: 9, cellPadding: 2.5 },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 18) + 6;
  } else {
    y += 1;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text('Belum ada daftar hadir tercatat.', 14, y);
    y += 6;
  }

  // Pembahasan
  ensurePage(18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. Pokok Pembahasan & Dinamika Diskusi', 14, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const discussionLines = doc.splitTextToSize(
    sanitizePdfText(notulensi.pembahasan || '-'),
    182
  ) as string[];
  discussionLines.forEach((line) => {
    ensurePage(5);
    doc.text(line, 14, y);
    y += 4.5;
  });
  y += 4;

  // Keputusan Rapat
  ensurePage(18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('3. Poin Keputusan / Kesimpulan Rapat', 14, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  if (notulensi.keputusan_rapat && notulensi.keputusan_rapat.length > 0) {
    notulensi.keputusan_rapat.forEach((dec, idx) => {
      const wrapped = doc.splitTextToSize(`${idx + 1}. ${sanitizePdfText(dec)}`, 180) as string[];
      wrapped.forEach((line) => {
        ensurePage(5);
        doc.text(line, 15, y);
        y += 4.5;
      });
    });
  } else {
    doc.text('Tidak ada poin keputusan terpisah.', 14, y);
    y += 5;
  }
  y += 4;

  // Rencana Tindak Lanjut
  if (notulensi.tindak_lanjut && notulensi.tindak_lanjut.length > 0) {
    ensurePage(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('4. Rencana Tindak Lanjut (RTL)', 14, y);
    y += 4;
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['No', 'Agenda Tindak Lanjut', 'Penanggung Jawab', 'Tenggat', 'Status']],
      body: notulensi.tindak_lanjut.map((rtl, idx) => [
        String(idx + 1),
        sanitizePdfText(rtl.tugas),
        sanitizePdfText(rtl.penanggung_jawab || '-'),
        sanitizePdfText(rtl.tenggat || '-'),
        sanitizePdfText(rtl.status || 'Belum'),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        3: { cellWidth: 26 },
        4: { cellWidth: 22 },
      },
      styles: { fontSize: 9, cellPadding: 2.5 },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 20) + 10;
  } else {
    y += 6;
  }

  // Signature Footer
  ensurePage(28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Pimpinan Rapat,', 45, y, { align: 'center' });
  doc.text('Notulis,', 160, y, { align: 'center' });
  y += 16;
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(notulensi.pimpinan_rapat || '-'), 45, y, { align: 'center' });
  doc.text(sanitizePdfText(notulensi.notulis_nama || '-'), 160, y, { align: 'center' });

  const safeTitle = (notulensi.judul_rapat || 'Notulensi')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const safeDate = (notulensi.tanggal || 'Rapat').replace(/[^0-9-]+/g, '');
  const filename = `Notulensi_${safeTitle || 'Rapat'}_${safeDate || 'Doc'}.pdf`;

  const blob = doc.output('blob');
  triggerBlobDownload(blob, filename, 'application/pdf');
  return filename;
}

export interface ActivityTorPdfOptions {
  title: string;
  categoryLabel?: string;
  organizer?: string;
  unitBidang?: string;
  tanggalLabel?: string;
  waktuLabel?: string;
  tempat?: string;
  pjName?: string;
  estimasiBiaya?: number;
  tor: ActivityTor;
}

export async function downloadActivityTorPdf(
  options: ActivityTorPdfOptions
): Promise<string> {
  const {
    title,
    categoryLabel,
    organizer,
    unitBidang,
    tanggalLabel,
    waktuLabel,
    tempat,
    pjName,
    estimasiBiaya,
    tor,
  } = options;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = 16;

  const ensurePage = (needed = 14) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(6, 78, 59);
  doc.text('KERANGKA ACUAN KERJA (TERM OF REFERENCE)', pageWidth / 2, y, { align: 'center' });
  y += 6;

  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(
    sanitizePdfText((title || 'KEGIATAN ORGANISASI').toUpperCase()),
    176
  ) as string[];
  titleLines.forEach((line) => {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 5;
  });

  if (tor.tema) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    const temaLines = doc.splitTextToSize(
      `"${sanitizePdfText(tor.tema)}"`,
      174
    ) as string[];
    temaLines.forEach((line) => {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += 4.3;
    });
  }

  y += 1.5;
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.6);
  doc.line(14, y, pageWidth - 14, y);
  y += 6;

  // Metadata summary table
  const { groups: rabGroups, grandTotal: rabTotal } = computeTorRabByCategory(tor);
  const hasAnyRab = rabGroups.some((g) => g.items.length > 0);
  const effectiveBudget = rabTotal > 0 ? rabTotal : Number(estimasiBiaya || 0);

  const metaRows: string[][] = [];
  if (organizer) metaRows.push(['Penyelenggara', sanitizePdfText(organizer)]);
  if (unitBidang) metaRows.push(['Unit / Bidang Pengampu', sanitizePdfText(unitBidang)]);
  if (categoryLabel) metaRows.push(['Jenis Kegiatan', sanitizePdfText(categoryLabel)]);
  if (tanggalLabel) metaRows.push(['Hari / Tanggal', sanitizePdfText(tanggalLabel)]);
  if (waktuLabel) metaRows.push(['Waktu Pelaksanaan', sanitizePdfText(waktuLabel)]);
  if (tempat) metaRows.push(['Tempat / Venue', sanitizePdfText(tempat)]);
  if (pjName) metaRows.push(['Penanggung Jawab', sanitizePdfText(pjName)]);
  if (effectiveBudget > 0) metaRows.push(['Estimasi Anggaran', sanitizePdfText(formatRupiahTor(effectiveBudget))]);

  if (metaRows.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      body: metaRows,
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 2.2, textColor: [15, 23, 42] },
      columnStyles: {
        0: { cellWidth: 48, fontStyle: 'bold', fillColor: [241, 245, 249] },
        1: { cellWidth: 'auto' },
      },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 18) + 6;
  }

  let sectionIdx = 0;
  const sectionLetter = () => String.fromCharCode(65 + sectionIdx++);

  const writeTextSection = (heading: string, content?: string) => {
    const clean = sanitizePdfText(content || '').trim();
    if (!clean) return;
    ensurePage(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sectionLetter()}. ${heading}`, 14, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    const wrapped = doc.splitTextToSize(clean, 182) as string[];
    wrapped.forEach((line) => {
      ensurePage(5.5);
      doc.text(line, 14, y);
      y += 4.5;
    });
    y += 3.5;
  };

  writeTextSection('Latar Belakang / Dasar Pemikiran', tor.latar_belakang);
  writeTextSection('Tujuan Kegiatan', tor.tujuan);
  writeTextSection('Sasaran Peserta', tor.sasaran_peserta);
  writeTextSection('Metode Pelaksanaan', tor.metode_pelaksanaan);
  writeTextSection('Indikator Keberhasilan', tor.indikator_keberhasilan);
  writeTextSection('Kepanitiaan / Pelaksana Kegiatan', tor.panitia_pelaksana);

  const rundown = normalizeRundownItems(tor.susunan_acara);
  if (rundown.length > 0) {
    ensurePage(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sectionLetter()}. Susunan Acara (Rundown)`, 14, y);
    y += 4;

    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['No', 'Waktu', 'Agenda / Sesi Kegiatan', 'Pengisi / PIC']],
      body: rundown.map((item, idx) => [
        String(idx + 1),
        sanitizePdfText(item.waktu || '-'),
        sanitizePdfText(item.agenda || '-'),
        sanitizePdfText(item.pengisi || '-'),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 32 },
        2: { cellWidth: 'auto', fontStyle: 'bold' },
        3: { cellWidth: 44 },
      },
      styles: { fontSize: 9, cellPadding: 2.3 },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 20) + 6;
  }

  if (hasAnyRab) {
    ensurePage(28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sectionLetter()}. Rencana Anggaran Biaya (RAB — 3 Bagian)`, 14, y);
    y += 4;

    const rabBody: string[][] = [];
    const headerRowIndices = new Set<number>();
    const subtotalRowIndices = new Set<number>();

    rabGroups.forEach((group) => {
      headerRowIndices.add(rabBody.length);
      rabBody.push([
        String(group.number),
        sanitizePdfText(group.shortLabel.toUpperCase()),
        '',
        '',
      ]);
      if (group.items.length === 0) {
        rabBody.push(['-', 'Belum ada rincian kebutuhan', '-', sanitizePdfText(formatRupiahTor(0))]);
      } else {
        group.items.forEach((item, idx) => {
          rabBody.push([
            `${group.number}.${idx + 1}`,
            sanitizePdfText(item.uraian),
            sanitizePdfText(item.volume || '-'),
            sanitizePdfText(formatRupiahTor(item.nominal)),
          ]);
        });
      }
      subtotalRowIndices.add(rabBody.length);
      rabBody.push([
        '',
        sanitizePdfText(`Subtotal ${group.shortLabel}`),
        '',
        sanitizePdfText(formatRupiahTor(group.subtotal)),
      ]);
    });

    const totalRowIdx = rabBody.length;
    rabBody.push([
      '',
      'Total Estimasi Keseluruhan RAB',
      '',
      sanitizePdfText(formatRupiahTor(rabTotal)),
    ]);

    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['No', 'Uraian Kebutuhan', 'Volume', 'Nominal']],
      body: rabBody,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 14, halign: 'center' },
        1: { cellWidth: 'auto' },
        2: { cellWidth: 36 },
        3: { cellWidth: 36, halign: 'right' },
      },
      styles: { fontSize: 9, cellPadding: 2.3 },
      didParseCell: (hookData) => {
        if (hookData.section !== 'body') return;
        const rIdx = hookData.row.index;
        if (headerRowIndices.has(rIdx)) {
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.fillColor = [241, 245, 249];
        } else if (subtotalRowIndices.has(rIdx)) {
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.fillColor = [248, 250, 252];
        } else if (rIdx === totalRowIdx) {
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.fillColor = [236, 253, 245];
        }
      },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 20) + 8;
  }

  // Closing & Signature
  ensurePage(32);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${sectionLetter()}. Penutup`, 14, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const closingLines = doc.splitTextToSize(
    sanitizePdfText(
      `Demikian Kerangka Acuan Kerja (TOR) ini disusun sebagai pedoman pelaksanaan "${title}". Atas perhatian, dukungan, dan kerja sama seluruh pihak kami ucapkan terima kasih.`
    ),
    182
  ) as string[];
  closingLines.forEach((line) => {
    ensurePage(5);
    doc.text(line, 14, y);
    y += 4.5;
  });

  y += 8;
  ensurePage(24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Mengetahui,', 46, y, { align: 'center' });
  doc.text('Penyusun / Penanggung Jawab,', 158, y, { align: 'center' });
  y += 16;
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(organizer || 'Pimpinan Organisasi'), 46, y, { align: 'center' });
  doc.text(sanitizePdfText(pjName || 'Ketua Pelaksana'), 158, y, { align: 'center' });

  const safeTitle = (title || 'Kegiatan')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 46);
  const safeDate = (tanggalLabel || '').replace(/[^0-9A-Za-z_-]+/g, '').slice(0, 16);
  const filename = `TOR_${safeTitle || 'Kegiatan'}${safeDate ? `_${safeDate}` : ''}.pdf`;

  const blob = doc.output('blob');
  triggerBlobDownload(blob, filename, 'application/pdf');
  return filename;
}

