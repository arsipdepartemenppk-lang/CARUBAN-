import express from 'express';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import multer from 'multer';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';

export interface ParsedSkStrukturItem {
  jabatan: string;
  nama: string;
  kategori: 'Pelindung & Pembina' | 'Badan Pengurus Harian' | 'Departemen' | 'Lembaga';
}

export interface ParsedDrivePkRecord {
  driveFileId: string;
  driveFileName: string;
  driveFileUrl: string;
  namaPK: string;
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  zona: string;
  koorzon: string;
  namaKetua: string;
  namaSekretaris: string;
  namaPembina: string;
  strukturKepengurusan: ParsedSkStrukturItem[];
  nomor_sk: string;
  masaKhidmat: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  status: 'Aktif' | 'Vakum' | 'Non Aktif';
  status_sk: 'active' | 'expired';
}

const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{10,80}$/;
const SK_CACHE_DIR = '/tmp/drive_sk_cache';
const folderScanCache = new Map<
  string,
  {
    timestamp: number;
    records: ParsedDrivePkRecord[];
    totalFilesScanned: number;
    skippedWithoutStrukturCount: number;
    folderName: string;
  }
>();

const MONTHS_ID: Record<string, number> = {
  januari: 1, jan: 1,
  februari: 2, pebruari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agust: 8, agu: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10,
  november: 11, nopember: 11, nov: 11,
  desember: 12, des: 12, dec: 12,
};

const HIJRI_MONTHS_REGEX = /(muharram|safar|sapar|rabi|robi|jumadil|rajab|rojab|sya['’`]?ban|ramadhan|romadhon|ramadan|syawal|dzul|zul)/i;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function parseIndoDateToIso(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.replace(/\s+/g, ' ').replace(/[.,]/g, ' ').trim();
  const match = cleaned.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!match) return '';
  const day = parseInt(match[1], 10);
  const monthKey = match[2].toLowerCase();
  const year = parseInt(match[3], 10);
  const month = MONTHS_ID[monthKey];
  if (!month || day < 1 || day > 31 || year < 1990 || year > 2100) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function evaluateSkValidityStatus(tglBerakhir?: string, masaKhidmat?: string): {
  status: 'Aktif' | 'Vakum' | 'Non Aktif';
  status_sk: 'active' | 'expired';
} {
  const todayStr = new Date().toISOString().slice(0, 10);
  if (tglBerakhir && /^\d{4}-\d{2}-\d{2}$/.test(tglBerakhir)) {
    if (todayStr <= tglBerakhir) {
      return { status: 'Aktif', status_sk: 'active' };
    }
    const diffDays = Math.floor(
      (new Date(todayStr).getTime() - new Date(tglBerakhir).getTime()) / (1000 * 60 * 60 * 24)
    );
    return {
      status: diffDays <= 365 ? 'Vakum' : 'Non Aktif',
      status_sk: 'expired',
    };
  }

  // Fallback using Masa Khidmat end year if exact date wasn't stated
  const yearMatch = (masaKhidmat || '').match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (yearMatch) {
    const endYear = parseInt(yearMatch[2], 10);
    const currentYear = new Date().getFullYear();
    if (currentYear < endYear) {
      return { status: 'Aktif', status_sk: 'active' };
    }
    if (currentYear === endYear) {
      return { status: 'Vakum', status_sk: 'expired' };
    }
    return { status: 'Non Aktif', status_sk: 'expired' };
  }

  return { status: 'Vakum', status_sk: 'expired' };
}

const UPPERCASE_WORDS = new Set([
  'PK', 'IPNU', 'IPPNU', 'SMA', 'SMAN', 'SMK', 'SMKN', 'MA', 'MAN', 'MANU',
  'MTS', 'MTSN', 'SMP', 'SMPN', 'IT', 'NU', 'DH', 'BIQ', 'BPC', 'KHAS', 'KH', 'PP'
]);

function formatInstitutionName(raw: string, organisasi: 'IPNU' | 'IPPNU'): string {
  let cleaned = raw
    .replace(/\bDESA\b\s+/gi, '')
    .replace(/\bKABUPATEN\s+CIREBON\b/gi, '')
    .replace(/\bKECAMATAN\s+[A-Za-z\s]+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading PK / Pimpinan Komisariat / IPNU / IPPNU to normalize cleanly
  cleaned = cleaned
    .replace(/^(PIMPINAN\s+KOMISARIAT|PK)\s+/i, '')
    .replace(/^(IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA|IPNU\s*\/?\s*IPPNU|IPNU|IPPNU)\s+/i, '')
    .trim();

  const words = cleaned.split(' ').filter(Boolean).map((w) => {
    const upper = w.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (UPPERCASE_WORDS.has(upper)) {
      if (upper === 'MTS') return 'MTs';
      if (upper === 'MTSN') return 'MTsN';
      return w.toUpperCase();
    }
    if (/^[0-9]+$/.test(w)) return w;
    if (w.includes('-')) {
      return w
        .split('-')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join('-');
    }
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  });

  const body = words.join(' ').trim();
  if (!body) return `PK ${organisasi}`;
  return `PK ${organisasi} ${body}`;
}

function matchZonaAndKecamatan(rawKec: string, organisasi: 'IPNU' | 'IPPNU'): {
  kecamatan: string;
  zona: string;
  koorzon: string;
} {
  const zones = organisasi === 'IPNU' ? IPNU_ZONES : IPPNU_ZONES;
  const norm = rawKec.toLowerCase().replace(/[^a-z]/g, '');
  if (norm) {
    for (const z of zones) {
      for (const k of z.kecamatan) {
        const kNorm = k.toLowerCase().replace(/[^a-z]/g, '');
        if (kNorm === norm || norm.includes(kNorm) || kNorm.includes(norm)) {
          return { kecamatan: k, zona: z.zona, koorzon: z.koorzon };
        }
      }
    }
  }
  return {
    kecamatan: rawKec ? rawKec.trim() : 'Kab. Cirebon',
    zona: 'Zona 1',
    koorzon: 'Koorzon 1',
  };
}

interface ExtractedDocContent {
  plainText: string;
  lampiranRows: { cells: string[][] }[];
  lampiranTailLines: string[];
}

function extractLinesFromXmlParagraphs(xmlFragment: string): string[] {
  return (xmlFragment.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [])
    .map((p) =>
      decodeHtmlEntities(
        p
          .replace(/<w:tab\b[^>]*\/>/g, ' ')
          .replace(/<w:br\b[^>]*\/>/g, '\n')
          .replace(/<[^>]+>/g, '')
      )
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
}

async function extractDocxContent(buf: Buffer): Promise<ExtractedDocContent> {
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('word/document.xml not found');
  const xml = await docFile.async('string');

  // Remove header/footer drawing boxes noise like <wp:docPr .../> or shape text if unneeded,
  // actually simple tag stripping already leaves plain text; strip numeric shape coordinate junk (<wp:extent...> etc has attributes only, wait: <a:off>, <v:...> attributes are inside tags; <wp:posOffset> has numbers!).
  const cleanedXml = xml
    .replace(/<wp:posOffset>[^<]*<\/wp:posOffset>/g, '')
    .replace(/<w:drawing>[\s\S]*?<\/w:drawing>/g, '')
    .replace(/<w:pict>[\s\S]*?<\/w:pict>/g, '');

  const plainText = decodeHtmlEntities(
    cleanedXml
      .replace(/<\/w:tc>/g, ' | ')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\b[^>]*\/>/g, ' ')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

  // Isolate Lampiran / Susunan Kepengurusan section cleanly without falling back onto Surat Pengesahan body
  const lampRegex = /(?:Lampiran\s*(?:Nomor|SP|SK|:)|(?:^|>)[^<]*(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?|BADAN\s+PENGURUS\s+HARIAN)/gi;
  let startIdx = -1;
  let m: RegExpExecArray | null;
  while ((m = lampRegex.exec(cleanedXml)) !== null) {
    const pStart = cleanedXml.lastIndexOf('<w:p', m.index);
    const beforeInPara = cleanedXml
      .slice(pStart > -1 ? pStart : Math.max(0, m.index - 300), m.index)
      .replace(/<[^>]+>/g, '');
    // Skip inline phrase "Mengesahkan Susunan Pengurus" or "pada Lampiran" inside MEMUTUSKAN
    if (/mengesahkan\s*$/i.test(beforeInPara) || /(?:pada|dalam|di|sebagaimana)\s*$/i.test(beforeInPara)) {
      continue;
    }
    startIdx = m.index;
  }

  const hasSuratPengesahan = /SURAT\s+PENGESAHAN/i.test(plainText);
  if (startIdx === -1) {
    if (hasSuratPengesahan) {
      // Surat Pengesahan-only document without an actual Lampiran/Susunan Kepengurusan section
      return { plainText, lampiranRows: [], lampiranTailLines: [] };
    }
    startIdx = 0;
  }

  const tailXml = cleanedXml.slice(startIdx);

  // Extract all tables in Lampiran
  const tables = tailXml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) || [];
  const lampiranRows: { cells: string[][] }[] = [];
  for (const tbl of tables) {
    const rows = tbl.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || [];
    for (const row of rows) {
      const cells = (row.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || []).map((cell) =>
        extractLinesFromXmlParagraphs(cell)
      );
      if (cells.some((c) => c.length > 0)) {
        lampiranRows.push({ cells });
      }
    }
  }

  // Extract paragraphs that sit AFTER the last table in Lampiran (or all paragraphs if no table in Lampiran)
  const afterLastTbl =
    tables.length > 0
      ? tailXml.slice(tailXml.lastIndexOf('</w:tbl>') + 8)
      : tailXml;
  const lampiranTailLines = extractLinesFromXmlParagraphs(afterLastTbl);

  return { plainText, lampiranRows, lampiranTailLines };
}

function extractLegacyDocContent(buf: Buffer): ExtractedDocContent {
  // Word .doc binary stores readable paragraphs separated by \r and table cells by \x07.
  const latin = buf.toString('latin1');
  // Find best section starting from SURAT PENGESAHAN or SUSUNAN PENGURUS
  const startMatch = latin.search(/SURAT\s+PENGESAHAN|PIMPINAN\s+KOMISARIAT/i);
  const slice = startMatch > -1 ? latin.slice(startMatch) : latin;
  // Cut off Word binary formatting / font table noise near the end
  const cleaned = slice
    .replace(/\x07\x07/g, '\n')
    .replace(/\x07/g, ' | ')
    .replace(/\r/g, '\n')
    .replace(/[^\x20-\x7E\n]/g, ' ');

  const lines = cleaned
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1 && !/^(bjbj|Normal|Default Paragraph|Times New Roman|Calibri|Cambria|Symbol)/i.test(l));

  // Stop at PC IPNU KABUPATEN CIREBON footer in Lampiran if followed by binary style junk
  const plainLines: string[] = [];
  let sawLampiran = false;
  for (const line of lines) {
    if (/Lampiran/i.test(line)) sawLampiran = true;
    plainLines.push(line);
    if (sawLampiran && /KABUPATEN CIREBON/i.test(line) && plainLines.length > 20) {
      break;
    }
  }

  const plainText = plainLines.join('\n');
  const findSusunanLine = (linesArr: string[]) => {
    for (let idx = linesArr.length - 1; idx >= 0; idx--) {
      const l = linesArr[idx];
      if (/mengesahkan\s+(?:susunan|struktur)/i.test(l)) continue;
      if (/^Lampiran\b/i.test(l) || /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(l) || /^BADAN\s+PENGURUS\s+HARIAN/i.test(l)) {
        return idx;
      }
    }
    return -1;
  };
  const susunanStartLine = findSusunanLine(plainLines);
  const hasSuratPengesahan = /SURAT\s+PENGESAHAN/i.test(plainText);
  if (susunanStartLine === -1 && hasSuratPengesahan) {
    return { plainText, lampiranRows: [], lampiranTailLines: [] };
  }
  const startLine = susunanStartLine > -1 ? susunanStartLine : 0;
  const lampLines = plainLines.slice(startLine);

  const lampiranRows: { cells: string[][] }[] = [];
  const lampiranTailLines: string[] = [];

  for (const l of lampLines) {
    if (l.includes(' | ')) {
      const parts = l.split(' | ').map((p) => [p.trim()]).filter((p) => p[0]);
      if (parts.length > 0) lampiranRows.push({ cells: parts });
    } else {
      lampiranTailLines.push(l);
    }
  }

  return { plainText, lampiranRows, lampiranTailLines };
}

async function extractPdfContent(buf: Buffer): Promise<ExtractedDocContent> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buf),
    useSystemFonts: true,
    verbosity: 0,
  });
  const pdfDoc = await loadingTask.promise;
  const allLines: string[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    let currentLine = '';
    for (const item of content.items as any[]) {
      const str = String(item.str || '');
      currentLine += str;
      if (item.hasEOL) {
        const trimmed = currentLine.replace(/\s+/g, ' ').trim();
        if (trimmed) allLines.push(trimmed);
        currentLine = '';
      } else {
        currentLine += ' ';
      }
    }
    if (currentLine.trim()) {
      allLines.push(currentLine.replace(/\s+/g, ' ').trim());
    }
  }

  const plainText = allLines.join('\n');
  let susunanStartLine = -1;
  for (let idx = allLines.length - 1; idx >= 0; idx--) {
    const l = allLines[idx];
    if (/mengesahkan\s+(?:susunan|struktur)/i.test(l)) continue;
    if (/^Lampiran\b/i.test(l) || /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(l) || /^BADAN\s+PENGURUS\s+HARIAN/i.test(l)) {
      susunanStartLine = idx;
      break;
    }
  }
  if (susunanStartLine === -1 && /SURAT\s+PENGESAHAN/i.test(plainText)) {
    return {
      plainText,
      lampiranRows: [],
      lampiranTailLines: [],
    };
  }
  const startLine = susunanStartLine > -1 ? susunanStartLine : 0;
  return {
    plainText,
    lampiranRows: [],
    lampiranTailLines: allLines.slice(startLine),
  };
}

function classifyRoleCategory(jabatan: string): ParsedSkStrukturItem['kategori'] {
  const j = jabatan.toLowerCase();
  if (j.includes('pelindung') || j.includes('pembina')) return 'Pelindung & Pembina';
  if (j.includes('departemen')) return 'Departemen';
  if (
    j.includes('lembaga') ||
    j.includes('corp') ||
    j.includes('brigade') ||
    j.includes('cbp') ||
    j.includes('kpp')
  ) {
    return 'Lembaga';
  }
  return 'Badan Pengurus Harian';
}

function cleanPersonName(val: string): string {
  return val
    .replace(/^[:\-\.\s]+/, '')
    .replace(/^\d+\.\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSkFooterNoise(line: string): boolean {
  const lower = line.trim().toLowerCase();
  return (
    !lower ||
    lower === ':' ||
    lower === 'pc ipnu' ||
    lower === 'pc ippnu' ||
    lower === 'kabupaten cirebon' ||
    lower === 'ketua' ||
    lower === 'sekretaris' ||
    lower === 'ahmad yusuf' ||
    lower === 'sihabudin' ||
    /^nia\.?\s*10\./i.test(lower) ||
    /^pc\.?\s*ipp?nu/i.test(lower)
  );
}

const DECREE_NOISE_LABEL_REGEX = /^(Lampiran|Nomor|Tentang|Menimbang|Mengingat|Memperhatikan|Memutuskan|Menetapkan|Pertama|Kedua|Ketiga|Keempat|Kelima|Ditetapkan|Pada\s+tanggal|Tembusan|Surat\s+Pengesahan|Masa\s+Khidmat|Berlaku)/i;
const DECREE_NOISE_VALUE_REGEX = /^(Bahwa\b|Undang|Peraturan|Keputusan|Kongres|Konferensi|Mengesahkan\b|Berlaku\b|Ditetapkan\b|Surat\s+Pengesahan)/i;

function parseStrukturFromContent(content: ExtractedDocContent): ParsedSkStrukturItem[] {
  const items: ParsedSkStrukturItem[] = [];

  const pushEntry = (rawJabatan: string, rawNama: string, forcedCategory?: ParsedSkStrukturItem['kategori']) => {
    const jabatan = rawJabatan.replace(/[:]+$/g, '').replace(/\s+/g, ' ').trim();
    const nama = cleanPersonName(rawNama);
    if (!jabatan || !nama || isSkFooterNoise(nama)) return;
    if (DECREE_NOISE_LABEL_REGEX.test(jabatan) || DECREE_NOISE_VALUE_REGEX.test(nama)) return;
    if (nama.length > 90) return;
    const kategori = forcedCategory || classifyRoleCategory(jabatan);
    items.push({ jabatan, nama, kategori });
  };

  // 1. Parse table rows from Lampiran
  for (const row of content.lampiranRows) {
    const nonEmptyCells = row.cells.filter((c) => c.some((line) => line.replace(/[:|\s]/g, '').length > 0));
    if (nonEmptyCells.length === 0) continue;

    // Case A: Standard 2-or-3-column row [labelCell, (colonCell), valueCell]
    if (nonEmptyCells.length >= 2) {
      const labelLines = nonEmptyCells[0].map((l) => l.replace(/:/g, '').trim()).filter(Boolean);
      const valueLines = nonEmptyCells[nonEmptyCells.length - 1]
        .map((l) => l.replace(/^:\s*/, '').trim())
        .filter((l) => l && l !== ':');

      if (labelLines.length > 0 && valueLines.length > 0) {
        // Ignore PC signature rows (2-column Ketua | Sekretaris signature blocks or PC names)
        if (labelLines.some((l) => /^(AHMAD YUSUF|SIHABUDIN|NIA\.|PC\.?\s*IPP?NU|PIMPINAN\s+CABANG)/i.test(l))) continue;
        if (valueLines.some((l) => /^(AHMAD YUSUF|SIHABUDIN|NIA\.|PC\.?\s*IPP?NU|PIMPINAN\s+CABANG)/i.test(l))) continue;
        if (
          /^(?:Ketua|Sekretaris)(?:\s+Umum)?$/i.test(labelLines[0]) &&
          /^(?:Sekretaris|Ketua)(?:\s+Umum)?$/i.test(valueLines[0])
        ) {
          continue;
        }

        if (labelLines.length > 1 && labelLines.length === valueLines.length) {
          for (let i = 0; i < labelLines.length; i++) {
            pushEntry(labelLines[i], valueLines[i]);
          }
        } else if (labelLines.length === 1) {
          const jLabel = labelLines[0];
          for (const v of valueLines) {
            pushEntry(jLabel, v);
          }
        } else {
          // Pair as many as possible
          const maxLen = Math.max(labelLines.length, valueLines.length);
          for (let i = 0; i < maxLen; i++) {
            const lbl = labelLines[Math.min(i, labelLines.length - 1)];
            const val = valueLines[Math.min(i, valueLines.length - 1)];
            if (lbl && val && !valueLines.includes(lbl)) {
              pushEntry(lbl, val);
            }
          }
        }
        continue;
      }
    }

    // Case B: Single-cell line with colon e.g. ["KETUA : Agung"]
    if (nonEmptyCells.length === 1) {
      for (const line of nonEmptyCells[0]) {
        const colonIdx = line.indexOf(':');
        if (colonIdx > 0 && colonIdx < 45) {
          const left = line.slice(0, colonIdx).trim();
          const right = line.slice(colonIdx + 1).trim();
          if (left && right && !/^(Lampiran|Nomor)/i.test(left)) {
            pushEntry(left, right);
          }
        }
      }
    }
  }

  // 2. Parse remaining paragraphs (BPH fallback if no table + DEPARTEMEN-DEPARTEMEN + LEMBAGA-LEMBAGA)
  let currentSectionCategory: ParsedSkStrukturItem['kategori'] | null = null;
  let currentUnitTitle = '';
  let inSusunan = false;

  const lines = content.lampiranTailLines;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (/(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(line) && !/mengesahkan/i.test(line)) {
      inSusunan = true;
      continue;
    }
    if (/^Lampiran/i.test(line)) {
      inSusunan = true;
      continue;
    }
    if (
      /^(PC\.?\s*IPP?NU|KABUPATEN CIREBON|AHMAD YUSUF|SIHABUDIN)/i.test(line) &&
      (items.length > 0 || currentUnitTitle)
    ) {
      break;
    }

    // Detect section headers
    if (/^BADAN PENGURUS HARIAN/i.test(line)) {
      currentSectionCategory = 'Badan Pengurus Harian';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }
    if (/^DEPARTEMEN[\s\-–]*DEPARTEMEN/i.test(line)) {
      currentSectionCategory = 'Departemen';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }
    if (/^LEMBAGA[\s\-–]*LEMBAGA/i.test(line)) {
      currentSectionCategory = 'Lembaga';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }

    // Check inline "Role : Name"
    const inlineMatch = line.match(
      /^(PELINDUNG|DEWAN PEMBINA|PEMBINA|KETUA|WAKIL KETUA(?:\s*[0-9IVX]+)?|SEKRETARIS|WAKIL SEKRETARIS(?:\s*[0-9IVX]+)?|BENDAHARA|WAKIL BENDAHARA(?:\s*[0-9IVX]+)?)\s*:\s*(.+)$/i
    );
    if (inlineMatch) {
      inSusunan = true;
      pushEntry(inlineMatch[1], inlineMatch[2]);
      continue;
    }

    // Check inline "Kordinator : X" or "Anggota : Y" or "Komandan : Z" or "Direktur : W" under a Departemen/Lembaga
    const subRoleMatch = line.match(
      /^(Ko+rdinator|Ketua|Komandan|Direktur|Sekretaris|Anggota)\s*:\s*(.+)$/i
    );
    if (subRoleMatch && currentUnitTitle) {
      const rolePrefix = subRoleMatch[1];
      const personName = cleanPersonName(subRoleMatch[2]);
      if (personName) {
        pushEntry(
          `${currentUnitTitle} (${rolePrefix})`,
          personName,
          currentSectionCategory || classifyRoleCategory(currentUnitTitle)
        );
      }
      continue;
    }

    // Check Departemen / Lembaga heading lines
    if (
      /^(Departemen\s+.+|Lembaga\s+.+|Corp(?:s)?\s+Brigade\s+Pembangunan.*|CBP\b.*|KPP\b.*)$/i.test(line)
    ) {
      // Handle rare single-line e.g. "Departemen Organisasi : Ahmad"
      const unitColon = line.match(/^((?:Departemen|Lembaga)\s+[^:]+)\s*:\s*(.+)$/i);
      const cat = classifyRoleCategory(line);
      currentSectionCategory = cat;
      if (unitColon) {
        currentUnitTitle = unitColon[1].trim();
        pushEntry(currentUnitTitle, unitColon[2], cat);
      } else {
        currentUnitTitle = line.trim();
      }
      inSusunan = true;
      continue;
    }

    // Plain member name under an active Departemen / Lembaga heading
    if (currentUnitTitle && !isSkFooterNoise(line) && !/MASA KHIDMAT|IKATAN PELAJAR/i.test(line)) {
      pushEntry(currentUnitTitle, line, currentSectionCategory || classifyRoleCategory(currentUnitTitle));
      continue;
    }

    // Handle stacked label-then-value lines if no table was detected (e.g. PDF text extraction)
    if (inSusunan && /^(PELINDUNG|DEWAN PEMBINA|PEMBINA|KETUA|WAKIL KETUA(?:\s*[0-9IVX]+)?|SEKRETARIS|WAKIL SEKRETARIS|BENDAHARA|WAKIL BENDAHARA)\s*:?$/i.test(line)) {
      const nextLine = lines[i + 1]?.trim();
      if (nextLine && !/^(PELINDUNG|DEWAN PEMBINA|KETUA|SEKRETARIS|BENDAHARA|DEPARTEMEN|LEMBAGA)/i.test(nextLine)) {
        const cleanVal = nextLine.replace(/^:\s*/, '').trim();
        if (cleanVal && !isSkFooterNoise(cleanVal)) {
          pushEntry(line.replace(/:/g, '').trim(), cleanVal);
          i++;
        }
      }
    }
  }

  // Deduplicate identical (jabatan + nama) pairs while keeping order
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.jabatan.toLowerCase()}::${item.nama.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseSkTextToRecord(
  content: ExtractedDocContent,
  meta: { driveFileId: string; driveFileName: string; driveFileUrl: string }
): ParsedDrivePkRecord | null {
  const { plainText } = content;
  if (!plainText || plainText.length < 80) return null;

  // Verify this is a PK Komisariat document (skip non-komisariat manuals like PEDOMAN MOP)
  const hasSusunanHeading =
    /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(plainText) ||
    /BADAN\s+PENGURUS\s+HARIAN/i.test(plainText);
  const isSkDoc =
    /SURAT\s+PENGESAHAN/i.test(plainText) ||
    (hasSusunanHeading && /PIMPINAN\s+KOMISARIAT|PK\.?\s*IPP?NU/i.test(`${plainText}\n${meta.driveFileName}`));
  if (!isSkDoc) return null;

  // Struktur Kepengurusan & Nama Ketua — wajib ada data struktur kepengurusan.
  // Dokumen Surat Pengesahan saja (tanpa data struktur kepengurusan) tidak dimasukkan.
  const strukturKepengurusan = parseStrukturFromContent(content);
  const hasSuratPengesahanOnly = /SURAT\s+PENGESAHAN/i.test(plainText) && strukturKepengurusan.length < 2;
  if (strukturKepengurusan.length === 0 || hasSuratPengesahanOnly) {
    return null;
  }

  const isIppnu =
    /IKATAN\s+PELAJAR\s+PUTRI\s+NAHDLATUL\s+ULAMA/i.test(plainText) ||
    /PC\.?\s*IPPNU/i.test(plainText) ||
    /PK\.?\s*IPPNU/i.test(meta.driveFileName);
  const organisasi: 'IPNU' | 'IPPNU' = isIppnu ? 'IPPNU' : 'IPNU';

  // Nomor SK
  const nomorMatch =
    plainText.match(/Lampiran\s+(?:Nomor\s+SP|SP\s+Nomor)\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    plainText.match(/SURAT\s+PENGESAHAN[\s\S]{0,120}?Nomor\s*:\s*([0-9A-Za-z./\-]+)/i);
  const nomor_sk = (nomorMatch?.[1] || '').trim();

  // Masa Khidmat
  const khidmatMatch = plainText.match(/MASA\s+KHIDMAT\s*[:\s]*(\d{4}\s*[-–]\s*\d{4})/i);
  const masaKhidmat = (khidmatMatch?.[1] || '').replace(/\s+/g, '');

  // Nama Lembaga
  let rawLembaga = '';
  const tentangMatch = plainText.match(
    /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?\s+PIMPINAN\s+KOMISARIAT\s+IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA\s+([^\n]+(?:\n(?!(?:MASA\s+KHIDMAT|Bismillah|PELINDUNG))[^\n]+)?)/i
  );
  if (tentangMatch?.[1]) {
    rawLembaga = tentangMatch[1].replace(/\n/g, ' ').trim();
  }
  if (!rawLembaga) {
    const menimbangMatch = plainText.match(
      /Pimpinan\s+Komisariat\s+(?:IPNU|IPPNU)?\s*([^\n,]+?)\s*(?:Kecamatan|Kabupaten|,|\n)/i
    );
    if (menimbangMatch?.[1]) {
      rawLembaga = menimbangMatch[1].trim();
    }
  }
  if (!rawLembaga) {
    rawLembaga = meta.driveFileName
      .replace(/\.[^/.]+$/, '')
      .replace(/^\d+\s+/, '')
      .replace(/^(Surat\s+Pengesah(?:an)?|SP)\s+/i, '')
      .trim();
  }
  const namaPK = formatInstitutionName(rawLembaga, organisasi);

  // Kecamatan
  const kecMatch =
    plainText.match(/Kecamatan\s+([A-Za-z\s]{3,35}?)(?=\s+(?:Kabupaten|Masa|,|\.|\n|MASA))/i) ||
    plainText.match(/Kec\.\s*([A-Za-z\s]{3,35}?)(?=\s+(?:Kabupaten|Nomor|,|\.|\n))/i);
  const rawKec = (kecMatch?.[1] || '').trim();
  const zoneInfo = matchZonaAndKecamatan(rawKec, organisasi);

  // Tanggal Mulai & Tanggal Berakhir SK
  let tgl_mulai_sk = '';
  let tgl_berakhir_sk = '';

  const berlakuRange = plainText.match(
    /berlaku\s+mulai\s+tanggal\s+([^\n]+?)\s+sampai\s+(?:dengan\s+)?(?:tanggal\s+)?(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i
  );
  if (berlakuRange) {
    const startPart = berlakuRange[1].trim();
    if (!/ditetapkan/i.test(startPart)) {
      tgl_mulai_sk = parseIndoDateToIso(startPart);
    }
    tgl_berakhir_sk = parseIndoDateToIso(berlakuRange[2]);
  }

  if (!tgl_mulai_sk) {
    // Look at Ditetapkan / Pada tanggal date block (skip Hijri month line)
    const ditetapkanBlock =
      plainText.match(/Ditetapkan\s+di\s+[^\n]+[\s\S]{0,160}/i)?.[0] ||
      plainText.match(/Pada\s*tanggal\s*:?[\s\S]{0,140}/i)?.[0] ||
      plainText.match(/Cirebon\s*:\s*\d{1,2}\s+[^\n]+[\s\S]{0,80}/i)?.[0] ||
      '';
    const candidateDates = ditetapkanBlock.match(/\d{1,2}\s+[A-Za-z]+\s+\d{4}/g) || [];
    for (const d of candidateDates) {
      if (HIJRI_MONTHS_REGEX.test(d)) continue;
      const iso = parseIndoDateToIso(d);
      if (iso) {
        tgl_mulai_sk = iso;
        break;
      }
    }
  }

  if (!tgl_berakhir_sk && masaKhidmat) {
    const m = masaKhidmat.match(/(\d{4})\s*[-–]\s*(\d{4})/);
    if (m) {
      if (!tgl_mulai_sk) tgl_mulai_sk = `${m[1]}-01-01`;
      tgl_berakhir_sk = `${m[2]}-12-31`;
    }
  }

  const { status, status_sk } = evaluateSkValidityStatus(tgl_berakhir_sk, masaKhidmat);

  // Nama Ketua, Sekretaris, Pembina dari strukturKepengurusan yang sudah tervalidasi
  const ketuaItem = strukturKepengurusan.find((s) => /^ketua$/i.test(s.jabatan));
  const sekItem = strukturKepengurusan.find((s) => /^sekretaris$/i.test(s.jabatan));
  const pembinaItems = strukturKepengurusan.filter((s) => /pembina/i.test(s.jabatan));

  return {
    driveFileId: meta.driveFileId,
    driveFileName: meta.driveFileName,
    driveFileUrl: meta.driveFileUrl,
    namaPK,
    organisasi,
    kecamatan: zoneInfo.kecamatan,
    zona: zoneInfo.zona,
    koorzon: zoneInfo.koorzon,
    namaKetua: ketuaItem?.nama || '',
    namaSekretaris: sekItem?.nama || '',
    namaPembina: pembinaItems.map((p) => p.nama).join(', '),
    strukturKepengurusan,
    nomor_sk,
    masaKhidmat,
    tgl_mulai_sk,
    tgl_berakhir_sk,
    status,
    status_sk,
  };
}

export async function extractAndParseSkBuffer(
  buf: Buffer,
  fileName: string,
  meta: { driveFileId: string; driveFileUrl: string }
): Promise<ParsedDrivePkRecord | null> {
  const lower = fileName.toLowerCase();
  let content: ExtractedDocContent;
  if (lower.endsWith('.docx')) {
    content = await extractDocxContent(buf);
  } else if (lower.endsWith('.doc')) {
    content = extractLegacyDocContent(buf);
  } else if (lower.endsWith('.pdf')) {
    content = await extractPdfContent(buf);
  } else {
    return null;
  }

  return parseSkTextToRecord(content, {
    driveFileId: meta.driveFileId,
    driveFileName: fileName,
    driveFileUrl: meta.driveFileUrl,
  });
}

async function listDriveFolderEntries(folderId: string): Promise<{
  folderName: string;
  entries: { id: string; name: string; webViewLink: string; isFolder: boolean }[];
}> {
  const viewRes = await fetch(
    `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`,
    { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' } }
  );
  if (!viewRes.ok) {
    throw new Error(`Google Drive folder HTTP ${viewRes.status}`);
  }
  const html = await viewRes.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const folderName = decodeHtmlEntities((titleMatch?.[1] || 'Folder SK Komisariat').trim());
  const rawBlocks = html.split('<div class="flip-entry"').slice(1);
  const entries: { id: string; name: string; webViewLink: string; isFolder: boolean }[] = [];

  for (const block of rawBlocks) {
    const idMatch = block.match(/id="entry-([a-zA-Z0-9_-]+)"/);
    const hrefMatch = block.match(/<a[^>]+href="([^"]+)"/);
    const nameMatch = block.match(/<div class="flip-entry-title">([^<]+)<\/div>/);
    const iconMatch = block.match(/<div class="flip-entry-list-icon"><img[^>]+src="([^"]+)"/);
    if (!idMatch || !nameMatch) continue;
    const id = idMatch[1];
    const name = decodeHtmlEntities(nameMatch[1].trim());
    const webViewLink = decodeHtmlEntities(
      hrefMatch?.[1] || `https://drive.google.com/file/d/${id}/view`
    );
    const iconUrl = iconMatch?.[1] || '';
    const isFolder = webViewLink.includes('/drive/folders/') || iconUrl.includes('google-apps.folder');
    entries.push({ id, name, webViewLink, isFolder });
  }
  return { folderName, entries };
}

function selectUniqueSkFiles(entries: { id: string; name: string; webViewLink: string; isFolder: boolean }[]) {
  // Filter out folders, Word lock files (~$), and obvious non-SK manuals
  const candidates = entries.filter((e) => {
    if (e.isFolder) return false;
    const n = e.name.trim();
    if (!/\.(docx|doc|pdf)$/i.test(n)) return false;
    if (n.includes('~$')) return false;
    if (/^PEDOMAN\b/i.test(n)) return false;
    return true;
  });

  // Deduplicate "Salinan ..." and multiple extensions (.doc / .pdf / .docx) for the same base filename
  const byKey = new Map<string, (typeof candidates)[0]>();
  const rankExt = (name: string) => {
    const lower = name.toLowerCase();
    let score = lower.endsWith('.docx') ? 30 : lower.endsWith('.pdf') ? 20 : 10;
    if (!/^salinan\s+/i.test(name)) score += 100;
    if (/(?:susunan|struktur)/i.test(name)) score += 10;
    return score;
  };

  for (const c of candidates) {
    const normKey = c.name
      .replace(/^Salinan\s+/i, '')
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const existing = byKey.get(normKey);
    if (!existing || rankExt(c.name) > rankExt(existing.name)) {
      byKey.set(normKey, c);
    }
  }
  return Array.from(byKey.values());
}

async function fetchDriveFileBuffer(fileId: string): Promise<Buffer> {
  fs.mkdirSync(SK_CACHE_DIR, { recursive: true });
  const cachePath = path.join(SK_CACHE_DIR, `${fileId}.bin`);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 512) {
    return fs.readFileSync(cachePath);
  }

  const dlRes = await fetch(
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
      redirect: 'follow',
    }
  );
  if (!dlRes.ok) {
    throw new Error(`Download failed HTTP ${dlRes.status}`);
  }
  const ct = (dlRes.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new Error('Drive returned HTML instead of binary');
  }
  const buf = Buffer.from(await dlRes.arrayBuffer());
  if (buf.length > 512) {
    fs.writeFileSync(cachePath, buf);
  }
  return buf;
}

export function registerSkDriveParserRoutes(app: express.Express) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
  });

  app.get('/api/drive-pk/scan', async (req, res) => {
    try {
      const rawFolderId = String(req.query.folderId || '1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx').trim();
      const folderMatch = rawFolderId.match(/\/folders\/([a-zA-Z0-9_-]+)/);
      const folderId = folderMatch ? folderMatch[1] : rawFolderId;
      if (!DRIVE_ID_REGEX.test(folderId)) {
        return res.status(400).json({ error: 'ID Folder Google Drive tidak valid' });
      }

      const forceRefresh = req.query.refresh === '1';
      const cached = folderScanCache.get(folderId);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
        return res.json({
          folderId,
          folderName: cached.folderName,
          totalFilesScanned: cached.totalFilesScanned,
          skippedWithoutStrukturCount: cached.skippedWithoutStrukturCount,
          records: cached.records,
        });
      }

      const root = await listDriveFolderEntries(folderId);
      let allEntries = [...root.entries];
      const subfolders = root.entries.filter((e) => e.isFolder).slice(0, 10);
      for (const sub of subfolders) {
        try {
          const subRes = await listDriveFolderEntries(sub.id);
          allEntries.push(...subRes.entries);
        } catch {
          // Ignore inaccessible subfolder
        }
      }

      const uniqueFiles = selectUniqueSkFiles(allEntries);
      const parsedRaw: ParsedDrivePkRecord[] = [];
      let skippedWithoutStrukturCount = 0;

      // Process in batches of 8 for speed without overwhelming upstream
      const BATCH_SIZE = 8;
      for (let i = 0; i < uniqueFiles.length; i += BATCH_SIZE) {
        const batch = uniqueFiles.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (f) => {
            try {
              const buf = await fetchDriveFileBuffer(f.id);
              return await extractAndParseSkBuffer(buf, f.name, {
                driveFileId: f.id,
                driveFileUrl: f.webViewLink,
              });
            } catch (err: any) {
              console.warn(`SK parse skip [${f.name}]:`, err?.message || err);
              return null;
            }
          })
        );
        for (const r of batchResults) {
          if (r && r.strukturKepengurusan.length > 0) {
            parsedRaw.push(r);
          } else {
            skippedWithoutStrukturCount++;
          }
        }
      }

      // Deduplicate parsed records by normalized namaPK (keep the newest SK / richest struktur)
      const normalizeInstitutionDedupKey = (name: string) =>
        name
          .toLowerCase()
          .replace(/\bpondok\s+pesantren\b/g, 'ponpes')
          .replace(/\bpon-?pes\b/g, 'ponpes')
          .replace(/\bmadrasah\s+tsanawiyah\b/g, 'mts')
          .replace(/\bmadrasah\s+aliyah\b/g, 'ma')
          .replace(/\bnahdlatul\s+ulama\b/g, 'nu')
          .replace(/\bcirebon\b/g, '')
          .replace(/[^a-z0-9]/g, '');

      const byInstitution = new Map<string, ParsedDrivePkRecord>();
      for (const rec of parsedRaw) {
        const key = normalizeInstitutionDedupKey(rec.namaPK);
        const existing = byInstitution.get(key);
        if (!existing) {
          byInstitution.set(key, rec);
        } else {
          const existingScore =
            (existing.tgl_berakhir_sk || '0000-00-00') +
            '_' +
            String(existing.strukturKepengurusan.length).padStart(3, '0') +
            (existing.namaKetua ? '1' : '0');
          const nextScore =
            (rec.tgl_berakhir_sk || '0000-00-00') +
            '_' +
            String(rec.strukturKepengurusan.length).padStart(3, '0') +
            (rec.namaKetua ? '1' : '0');
          if (nextScore > existingScore) {
            byInstitution.set(key, rec);
          }
        }
      }

      const records = Array.from(byInstitution.values()).sort((a, b) =>
        a.namaPK.localeCompare(b.namaPK, 'id')
      );

      folderScanCache.set(folderId, {
        timestamp: Date.now(),
        folderName: root.folderName,
        totalFilesScanned: uniqueFiles.length,
        skippedWithoutStrukturCount,
        records,
      });

      return res.json({
        folderId,
        folderName: root.folderName,
        totalFilesScanned: uniqueFiles.length,
        skippedWithoutStrukturCount,
        records,
      });
    } catch (error: any) {
      console.error('SK Drive Scan Error:', error);
      return res.status(502).json({
        error: error?.message || 'Gagal membaca dokumen SK dari folder Google Drive',
      });
    }
  });

  app.post('/api/drive-pk/parse-upload', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'Berkas SK (.docx / .doc / .pdf) wajib diunggah' });
      }
      const parsed = await extractAndParseSkBuffer(file.buffer, file.originalname, {
        driveFileId: '',
        driveFileUrl: '',
      });
      if (!parsed || parsed.strukturKepengurusan.length === 0) {
        return res.status(422).json({
          error: 'Dokumen tidak memiliki data Struktur Kepengurusan (Surat Pengesahan tanpa struktur tidak dimasukkan).',
        });
      }
      return res.json({ record: parsed });
    } catch (error: any) {
      console.error('SK Upload Parse Error:', error);
      return res.status(500).json({ error: error?.message || 'Gagal membaca berkas SK' });
    }
  });
}
