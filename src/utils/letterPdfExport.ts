import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_IPNU, LOGO_IPPNU, addBrandedHeader } from './pdfUtils';
import { triggerBlobDownload } from './safeDownload';
import { resolveOfficialPaperSpec } from './letterPaperRules';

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

function splitKopLines(raw: string): string[] {
  return String(raw || '')
    .split(/\r?\n|\||;/)
    .map((part) => part.trim())
    .filter(Boolean);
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

  // --- 1. KOP SURAT ---
  const logoStartY = y;
  if (options.organisasi === 'BERSAMA') {
    drawFittedImage(doc, logoIpnuAsset, marginX, logoStartY, 19, 19);
    drawFittedImage(doc, logoIppnuAsset, marginX + 21, logoStartY, 19, 19);
  } else if (options.organisasi === 'IPPNU') {
    drawFittedImage(doc, logoIppnuAsset, marginX, logoStartY + 1, 22, 22);
  } else {
    drawFittedImage(doc, logoIpnuAsset, marginX, logoStartY + 1, 22, 22);
  }

  const kopRightX = pageWidth - marginX;
  const kopTextMaxWidth = options.organisasi === 'BERSAMA' ? contentWidth - 44 : contentWidth - 26;
  let kopY = logoStartY + 3;

  doc.setTextColor(brandColor[0], brandColor[1], brandColor[2]);
  doc.setFont(fontFamily, 'bold');

  if (options.isPanitiaMode) {
    doc.setFontSize(10);
    const panTitle = sanitizePdfText(
      `PANITIA PELAKSANA ${(options.namaAcaraPanitia || 'KEGIATAN').toUpperCase()}`
    );
    const panLines = doc.splitTextToSize(panTitle, kopTextMaxWidth) as string[];
    panLines.forEach((line) => {
      doc.text(line, kopRightX, kopY, { align: 'right' });
      kopY += 4.4;
    });
  }

  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(options.tingkatPimpinan.toUpperCase()), kopRightX, kopY, { align: 'right' });
  kopY += 5;

  if (options.organisasi === 'BERSAMA') {
    doc.setFontSize(12);
    doc.text('IKATAN PELAJAR NAHDLATUL ULAMA', kopRightX, kopY, { align: 'right' });
    kopY += 4.8;
    doc.text('IKATAN PELAJAR PUTRI NAHDLATUL ULAMA', kopRightX, kopY, { align: 'right' });
    kopY += 4.8;
  } else {
    doc.setFontSize(13.5);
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

  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(options.namaWilayah.toUpperCase()), kopRightX, kopY, { align: 'right' });
  kopY += 4.2;

  doc.setFont(fontFamily, 'normal');
  doc.setTextColor(55, 65, 81);
  doc.setFontSize(8.2);

  const addrLines = splitKopLines(options.alamatSekretariat);
  const phoneLines = splitKopLines(options.noHpKop || '').map((line) =>
    /^(no\.?\s*hp|hp|telp|telepon|wa|whatsapp)\b/i.test(line) ? line : `No. HP: ${line}`
  );
  const webLines = splitKopLines(options.kontakWebsite || '').flatMap((segment) =>
    segment
      .split(/\s+(?=(?:Website|Web|Email|E-mail|No\.?\s*HP|Telp\.?|HP|WA)\s*[:.])/i)
      .map((part) => part.trim())
      .filter(Boolean)
  );

  [...addrLines, ...phoneLines, ...webLines].forEach((line) => {
    const wrapped = doc.splitTextToSize(sanitizePdfText(line), kopTextMaxWidth) as string[];
    wrapped.forEach((wl) => {
      doc.text(wl, kopRightX, kopY, { align: 'right' });
      kopY += 3.5;
    });
  });

  y = Math.max(kopY, logoStartY + 25) + 1.5;
  doc.setDrawColor(brandColor[0], brandColor[1], brandColor[2]);
  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.25);
  doc.line(marginX, y + 1.1, pageWidth - marginX, y + 1.1);
  y += 7;

  // --- 2. BODY SURAT ---
  doc.setTextColor(17, 24, 39);
  const bodyFontSize = 10.5;
  const lineH = 4.9;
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
          const wrapped = doc.splitTextToSize(tLine, contentWidth) as string[];
          wrapped.forEach((wl) => {
            ensureSpace(lineH);
            doc.text(wl, marginX, y);
            y += lineH;
          });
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
          const valLines = doc.splitTextToSize(val || ' ', contentWidth - indent - keyW) as string[];
          valLines.forEach((vl) => {
            ensureSpace(lineH);
            doc.text(vl, marginX + indent + keyW, y);
            y += lineH;
          });
        } else {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(bodyFontSize);
          const wrapped = doc.splitTextToSize(tLine, contentWidth - indent - keyW) as string[];
          wrapped.forEach((wl) => {
            ensureSpace(lineH);
            doc.text(wl, marginX + indent + keyW, y);
            y += lineH;
          });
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
        doc.setFont(fontFamily, isItalicLine ? 'bolditalic' : 'normal');
        doc.setFontSize(bodyFontSize);
        const wrapped = doc.splitTextToSize(tLine, contentWidth) as string[];
        wrapped.forEach((wl) => {
          ensureSpace(lineH);
          doc.text(wl, marginX, y);
          y += lineH;
        });
      });
      y += 2.5;
      continue;
    }

    // Regular paragraphs (supports multiple lines)
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(bodyFontSize);
    for (const line of lines) {
      const wrapped = doc.splitTextToSize(line.trim(), contentWidth) as string[];
      wrapped.forEach((wl, wIdx) => {
        ensureSpace(lineH);
        const isLastOfLine = wIdx === wrapped.length - 1;
        doc.text(wl, marginX, y, {
          align: !isLastOfLine && wl.length > 42 ? 'justify' : 'left',
          maxWidth: contentWidth,
        });
        y += lineH;
      });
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
