import express from 'express';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import multer from 'multer';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import {
  computeMasterPkStatusAktif,
  flatStrukturToGrouped,
  formatPacInduk,
  inferJenisLembaga,
  JenisLembaga,
  KelengkapanArsipSk,
  mapStatusAktifToLegacyStatus,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  normalizeInstitutionMatchKey,
  PkStrukturItem,
} from '../utils/masterPkUtils';

export type ParsedSkStrukturItem = PkStrukturItem & {
  kategori: 'Pelindung & Pembina' | 'Badan Pengurus Harian' | 'Departemen' | 'Lembaga';
};

export interface ParsedDrivePkRecord {
  driveFileId: string;
  driveFileName: string;
  driveFileUrl: string;
  folderName?: string;
  namaPK: string;
  jenisLembaga: JenisLembaga;
  pacInduk: string;
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  zona: string;
  koorzon: string;
  namaKetua: string;
  namaSekretaris: string;
  namaPembina: string;
  strukturKepengurusan: ParsedSkStrukturItem[];
  struktur: MasterPkStrukturGrouped;
  nomor_sk: string;
  masaKhidmat: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  kelengkapanArsip: KelengkapanArsipSk;
  fileSpUrl: string;
  fileLampiranUrl: string;
  statusAktif: MasterPkStatusAktif;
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
  statusAktif: MasterPkStatusAktif;
  status: 'Aktif' | 'Vakum' | 'Non Aktif';
  status_sk: 'active' | 'expired';
} {
  const statusAktif = computeMasterPkStatusAktif(tglBerakhir, masaKhidmat);
  return {
    statusAktif,
    status: mapStatusAktifToLegacyStatus(statusAktif),
    status_sk: statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
  };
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

const DECREE_NOISE_LABEL_REGEX = /^(Lampiran|Nomor|Tentang|Menimbang|Mengingat|Memperhatikan|Memutuskan|Menetapkan|Pertama|Kedua|Ketiga|Keempat|Kelima|Ditetapkan|Pada\s+tanggal|Tembusan|Surat\s+Pengesahan|Masa\s+Khidmat|Berlaku|Bismillah|Assalamu|Dengan\s+senantiasa|Wallahul|Salinan|Arsip|Ketua\s+Umum|Sekretaris\s+Umum|Pimpinan\s+Cabang|Tanggal|Hijriyah|Hijriah|Masehi)/i;
const DECREE_NOISE_VALUE_REGEX = /^(Bahwa\b|Undang|Peraturan|Keputusan|Kongres|Konferensi|Mengesahkan\b|Berlaku\b|Ditetapkan\b|Surat\s+Pengesahan|Assalamu|Bismillah|Wallahul|Menimbang\b|Mengingat\b|Memutuskan\b|Tembusan\b|Jakarta\b|Cirebon\b|Arsip\b)/i;

function parseStrukturFromContent(content: ExtractedDocContent): ParsedSkStrukturItem[] {
  const items: ParsedSkStrukturItem[] = [];

  const pushEntry = (rawJabatan: string, rawNama: string, forcedCategory?: ParsedSkStrukturItem['kategori']) => {
    const jabatan = rawJabatan.replace(/[:]+$/g, '').replace(/\s+/g, ' ').trim();
    const nama = cleanPersonName(rawNama);
    if (!jabatan || !nama || isSkFooterNoise(nama)) return;
    if (DECREE_NOISE_LABEL_REGEX.test(jabatan) || DECREE_NOISE_VALUE_REGEX.test(nama)) return;
    if (nama.length < 2 || nama.length > 90) return;
    if (/^[-–—_./\\:]+$/.test(nama) || /^\d+$/.test(nama)) return;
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

interface SpOnlyHint {
  namaPK: string;
  organisasi: 'IPNU' | 'IPPNU';
  masaKhidmat: string;
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  fileSpUrl: string;
}

function parseDocumentCommonFields(
  plainText: string,
  meta: { driveFileId: string; driveFileName: string; driveFileUrl: string; folderName?: string }
) {
  const combinedSource = `${plainText}\n${meta.driveFileName}\n${meta.folderName || ''}`;
  const isIpnuAndIppnu = /\bIPNU\s*(?:&|\/|DAN|-)\s*IPPNU\b/i.test(combinedSource);
  const isIppnu =
    /IKATAN\s+PELAJAR\s+PUTRI\s+NAHDLATUL\s+ULAMA/i.test(combinedSource) ||
    /PC\.?\s*IPPNU/i.test(combinedSource) ||
    /PIMPINAN\s+KOMISARIAT\s+IPPNU/i.test(plainText) ||
    /\bPK\.?\s*IPPNU\b/i.test(plainText) ||
    /PK\.?\s*IPPNU/i.test(meta.driveFileName) ||
    (!isIpnuAndIppnu && /\bIPPNU\b/i.test(meta.driveFileName));
  const organisasi: 'IPNU' | 'IPPNU' = isIppnu ? 'IPPNU' : 'IPNU';

  const nomorMatch =
    plainText.match(/Lampiran\s+(?:Nomor\s+SP|SP\s+Nomor)\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    plainText.match(/SURAT\s+PENGESAHAN[\s\S]{0,160}?Nomor\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    plainText.match(/Nomor\s+SP\s*:\s*([0-9A-Za-z./\-]+)/i);
  const rawNomor = (nomorMatch?.[1] || '').trim();
  const nomor_sk = rawNomor && rawNomor !== '-' ? rawNomor : '-';

  const khidmatMatch =
    plainText.match(/MASA\s+KHIDMAT\s*[:\s]*(\d{4}\s*[-–]\s*\d{4})/i) ||
    meta.driveFileName.match(/(?:MASA\s*KHIDMAT\s*[:\s\-_]*)?(\d{4}\s*[-–]\s*\d{4})/i);
  const masaKhidmat = (khidmatMatch?.[1] || '').replace(/\s+/g, '').replace('–', '-');

  let rawLembaga = '';
  const tentangMatch = plainText.match(
    /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?\s+PIMPINAN\s+KOMISARIAT\s+IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA\s+([^\n]+(?:\n(?!(?:MASA\s+KHIDMAT|Bismillah|PELINDUNG))[^\n]+)?)/i
  );
  if (tentangMatch?.[1]) {
    rawLembaga = tentangMatch[1].replace(/\n/g, ' ').trim();
  }
  if (!rawLembaga) {
    const shortHeaderMatch = plainText.match(
      /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?\s+PIMPINAN\s+KOMISARIAT\s+(?:IPNU|IPPNU)?\s*([^\n]+?)(?:\s+MASA\s+KHIDMAT|\n)/i
    );
    if (shortHeaderMatch?.[1]) {
      rawLembaga = shortHeaderMatch[1].trim();
    }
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
      .replace(/_/g, ' ')
      .replace(/^\d+\s+/, '')
      .replace(/^(?:Surat\s+Pengesah(?:an)?|SP|Susunan\s+(?:Ke)?pengurus(?:an)?)\s*[-–:]?\s*/i, '')
      .replace(/\b\d{4}\s*[-–]\s*\d{4}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const namaPK = formatInstitutionName(rawLembaga, organisasi);

  const kecMatch =
    plainText.match(/Kecamatan\s+([A-Za-z\s]{3,35}?)(?=\s+(?:Kabupaten|Masa|,|\.|\n|MASA))/i) ||
    plainText.match(/Kec\.\s*([A-Za-z\s]{3,35}?)(?=\s+(?:Kabupaten|Nomor|,|\.|\n))/i);
  const rawKec = (kecMatch?.[1] || '').trim();
  const zoneInfo = matchZonaAndKecamatan(rawKec, organisasi);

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

  return {
    organisasi,
    nomor_sk,
    masaKhidmat,
    namaPK,
    zoneInfo,
    tgl_mulai_sk,
    tgl_berakhir_sk,
  };
}

export function parseSkTextToRecord(
  content: ExtractedDocContent,
  meta: {
    driveFileId: string;
    driveFileName: string;
    driveFileUrl: string;
    folderName?: string;
    description?: string;
  }
): ParsedDrivePkRecord | null {
  const { plainText } = content;
  if (!plainText || plainText.length < 60) return null;

  const folderHint = (meta.folderName || '').trim();
  const descHint = (meta.description || '').trim();
  const hasSusunanFolder = /susunan\s+(?:ke)?pengurus(?:an)?/i.test(folderHint);
  const hasSusunanTag = /TIPE\s*:\s*SUSUNAN_PENGURUS/i.test(`${plainText}\n${descHint}`);
  const hasSusunanHeading =
    /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(plainText) ||
    /BADAN\s+PENGURUS\s+HARIAN/i.test(plainText);
  const hasSuratPengesahan = /SURAT\s+PENGESAHAN/i.test(plainText);

  const isSkDoc =
    hasSuratPengesahan ||
    hasSusunanFolder ||
    hasSusunanTag ||
    (hasSusunanHeading &&
      /PIMPINAN\s+KOMISARIAT|PK\.?\s*IPP?NU/i.test(
        `${plainText}\n${meta.driveFileName}\n${folderHint}`
      ));
  if (!isSkDoc) return null;

  // Struktur Kepengurusan & Nama Ketua — dokumen SP saja tanpa daftar pengurus tidak dimasukkan
  const strukturKepengurusan = parseStrukturFromContent(content) as ParsedSkStrukturItem[];
  const hasRealUnitPengurus = strukturKepengurusan.some(
    (s) =>
      s.kategori === 'Badan Pengurus Harian' ||
      s.kategori === 'Departemen' ||
      s.kategori === 'Lembaga'
  );
  const fileNameIndicatesSp = /(?:^|[\s_\-])(?:surat[\s_\-]*pengesahan|sp)(?:[\s_\-.]|$)/i.test(
    meta.driveFileName
  );
  const hasSuratPengesahanOnly =
    (hasSuratPengesahan || fileNameIndicatesSp) &&
    (strukturKepengurusan.length < 2 || !hasRealUnitPengurus);
  if (strukturKepengurusan.length === 0 || hasSuratPengesahanOnly) {
    return null;
  }

  const common = parseDocumentCommonFields(plainText, meta);
  const { statusAktif, status, status_sk } = evaluateSkValidityStatus(
    common.tgl_berakhir_sk,
    common.masaKhidmat
  );

  // Tentukan kelengkapan arsip:
  // Arsip Susunan Pengurus jika berasal dari folder Susunan Kepengurusan, punya tag TIPE:SUSUNAN_PENGURUS, atau tidak memiliki naskah Surat Pengesahan / Nomor SP
  const isSusunanArchiveOnly =
    hasSusunanFolder ||
    hasSusunanTag ||
    !hasSuratPengesahan ||
    !common.nomor_sk ||
    common.nomor_sk === '-';

  const kelengkapanArsip: KelengkapanArsipSk = isSusunanArchiveOnly
    ? 'Arsip Susunan Pengurus'
    : 'SK Lengkap';
  const finalNomorSp = common.nomor_sk && common.nomor_sk !== '-' ? common.nomor_sk : '-';
  const fileSpUrl = kelengkapanArsip === 'SK Lengkap' ? meta.driveFileUrl : '';
  const fileLampiranUrl = meta.driveFileUrl;

  const groupedStruktur = flatStrukturToGrouped(strukturKepengurusan);
  const ketuaItem = strukturKepengurusan.find((s) => /^ketua$/i.test(s.jabatan));
  const sekItem = strukturKepengurusan.find((s) => /^sekretaris$/i.test(s.jabatan));
  const pembinaItems = strukturKepengurusan.filter((s) => /pembina/i.test(s.jabatan));

  const jenisLembaga = inferJenisLembaga(common.namaPK);
  const pacInduk = formatPacInduk(common.zoneInfo.kecamatan, common.organisasi);

  return {
    driveFileId: meta.driveFileId,
    driveFileName: meta.driveFileName,
    driveFileUrl: meta.driveFileUrl,
    folderName: folderHint || undefined,
    namaPK: common.namaPK,
    jenisLembaga,
    pacInduk,
    organisasi: common.organisasi,
    kecamatan: common.zoneInfo.kecamatan,
    zona: common.zoneInfo.zona,
    koorzon: common.zoneInfo.koorzon,
    namaKetua: ketuaItem?.nama || '',
    namaSekretaris: sekItem?.nama || '',
    namaPembina: pembinaItems.map((p) => p.nama).join(', '),
    strukturKepengurusan,
    struktur: groupedStruktur,
    nomor_sk: finalNomorSp,
    masaKhidmat: common.masaKhidmat,
    tgl_mulai_sk: common.tgl_mulai_sk,
    tgl_berakhir_sk: common.tgl_berakhir_sk,
    kelengkapanArsip,
    fileSpUrl,
    fileLampiranUrl,
    statusAktif,
    status,
    status_sk,
  };
}

function parseSpOnlyHint(
  content: ExtractedDocContent,
  meta: { driveFileId: string; driveFileName: string; driveFileUrl: string; folderName?: string }
): SpOnlyHint | null {
  if (!/SURAT\s+PENGESAHAN/i.test(content.plainText)) return null;
  const common = parseDocumentCommonFields(content.plainText, meta);
  if (!common.namaPK || (!common.nomor_sk || common.nomor_sk === '-')) return null;
  return {
    namaPK: common.namaPK,
    organisasi: common.organisasi,
    masaKhidmat: common.masaKhidmat,
    nomor_sk: common.nomor_sk,
    tgl_mulai_sk: common.tgl_mulai_sk,
    tgl_berakhir_sk: common.tgl_berakhir_sk,
    fileSpUrl: meta.driveFileUrl,
  };
}

export async function extractAndParseSkBuffer(
  buf: Buffer,
  fileName: string,
  meta: { driveFileId: string; driveFileUrl: string; folderName?: string }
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
    folderName: meta.folderName,
  });
}

async function extractBufferAndParseWithSpHint(
  buf: Buffer,
  fileName: string,
  meta: { driveFileId: string; driveFileUrl: string; folderName?: string; isGoogleDoc?: boolean }
): Promise<{ record: ParsedDrivePkRecord | null; spHint: SpOnlyHint | null }> {
  const lower = fileName.toLowerCase();
  let content: ExtractedDocContent;
  if (lower.endsWith('.docx') || meta.isGoogleDoc) {
    content = await extractDocxContent(buf);
  } else if (lower.endsWith('.doc')) {
    content = extractLegacyDocContent(buf);
  } else if (lower.endsWith('.pdf')) {
    content = await extractPdfContent(buf);
  } else {
    return { record: null, spHint: null };
  }

  const record = parseSkTextToRecord(content, {
    driveFileId: meta.driveFileId,
    driveFileName: fileName,
    driveFileUrl: meta.driveFileUrl,
    folderName: meta.folderName,
  });
  const spHint = !record
    ? parseSpOnlyHint(content, {
        driveFileId: meta.driveFileId,
        driveFileName: fileName,
        driveFileUrl: meta.driveFileUrl,
        folderName: meta.folderName,
      })
    : null;
  return { record, spHint };
}

interface DriveFolderEntry {
  id: string;
  name: string;
  webViewLink: string;
  isFolder: boolean;
  isGoogleDoc?: boolean;
  folderName?: string;
}

async function listDriveFolderEntries(folderId: string): Promise<{
  folderName: string;
  entries: DriveFolderEntry[];
}> {
  const viewRes = await fetch(
    `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!viewRes.ok) {
    throw new Error(`Google Drive folder HTTP ${viewRes.status}`);
  }
  const html = await viewRes.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const folderName = decodeHtmlEntities((titleMatch?.[1] || 'Folder SK Komisariat').trim());
  const rawBlocks = html.split('<div class="flip-entry"').slice(1);
  if (
    rawBlocks.length === 0 &&
    /ServiceLogin|accounts\.google\.com|Sign in|Request access|Akses ditolak/i.test(html)
  ) {
    throw new Error(
      "Folder Google Drive tidak dapat diakses publik. Pastikan izin folder disetel 'Siapa saja yang memiliki link'."
    );
  }
  const entries: DriveFolderEntry[] = [];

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
    const isGoogleDoc =
      !isFolder &&
      (webViewLink.includes('docs.google.com/document/') ||
        iconUrl.includes('google-apps.document') ||
        iconUrl.includes('type=document'));
    entries.push({ id, name, webViewLink, isFolder, isGoogleDoc, folderName });
  }
  return { folderName, entries };
}

function selectUniqueSkFiles(entries: DriveFolderEntry[]) {
  // Filter out folders, Word lock files (~$), and obvious non-SK manuals
  const candidates = entries.filter((e) => {
    if (e.isFolder) return false;
    const n = e.name.trim();
    if (!e.isGoogleDoc && !/\.(docx|doc|pdf)$/i.test(n)) return false;
    if (n.includes('~$')) return false;
    if (/^PEDOMAN\b/i.test(n)) return false;
    return true;
  });

  // Deduplicate "Salinan ..." and multiple extensions (.doc / .pdf / .docx / Google Docs) per file base within folder
  const byKey = new Map<string, DriveFolderEntry>();
  const rankExt = (entry: DriveFolderEntry) => {
    const name = entry.name;
    const lower = name.toLowerCase();
    let score = lower.endsWith('.docx')
      ? 30
      : entry.isGoogleDoc
        ? 25
        : lower.endsWith('.pdf')
          ? 20
          : 10;
    if (!/^salinan\s+/i.test(name)) score += 100;
    if (/(?:susunan|struktur)/i.test(name)) score += 10;
    return score;
  };

  for (const c of candidates) {
    const normFolder = (c.folderName || 'root').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normBase = c.name
      .replace(/^Salinan\s+/i, '')
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const normKey = `${normFolder}::${normBase}`;
    const existing = byKey.get(normKey);
    if (!existing || rankExt(c) > rankExt(existing)) {
      byKey.set(normKey, c);
    }
  }
  return Array.from(byKey.values());
}

async function fetchDriveFileBuffer(fileId: string, isGoogleDoc = false): Promise<Buffer> {
  fs.mkdirSync(SK_CACHE_DIR, { recursive: true });
  const cachePath = path.join(SK_CACHE_DIR, `${fileId}${isGoogleDoc ? '_gdoc' : ''}.bin`);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 512) {
    return fs.readFileSync(cachePath);
  }

  const downloadUrls = isGoogleDoc
    ? [`https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=docx`]
    : [
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      ];

  let lastErr: Error | null = null;
  for (const url of downloadUrls) {
    try {
      const dlRes = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      if (!dlRes.ok) {
        lastErr = new Error(`Download failed HTTP ${dlRes.status}`);
        continue;
      }
      const ct = (dlRes.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        lastErr = new Error('Drive returned HTML instead of binary');
        continue;
      }
      const buf = Buffer.from(await dlRes.arrayBuffer());
      if (buf.length > 512) {
        fs.writeFileSync(cachePath, buf);
      }
      return buf;
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr || new Error('Download failed');
}

export function registerSkDriveParserRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler
) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
  });

  app.get('/api/drive-pk/scan', requireAuth, async (req, res) => {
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
      const allEntries: DriveFolderEntry[] = root.entries.map((e) => ({
        ...e,
        folderName: root.folderName,
      }));
      const visitedFolders = new Set<string>([folderId]);
      const folderQueue: Array<{ id: string; name: string; depth: number }> = root.entries
        .filter((e) => e.isFolder)
        .map((e) => ({ id: e.id, name: e.name, depth: 1 }));

      while (folderQueue.length > 0 && visitedFolders.size < 40) {
        const sub = folderQueue.shift()!;
        if (visitedFolders.has(sub.id)) continue;
        visitedFolders.add(sub.id);
        try {
          const subRes = await listDriveFolderEntries(sub.id);
          const resolvedName = sub.name || subRes.folderName;
          allEntries.push(
            ...subRes.entries.map((e) => ({
              ...e,
              folderName: resolvedName,
            }))
          );
          if (sub.depth < 2) {
            for (const nested of subRes.entries) {
              if (nested.isFolder && !visitedFolders.has(nested.id)) {
                folderQueue.push({ id: nested.id, name: nested.name, depth: sub.depth + 1 });
              }
            }
          }
        } catch {
          // Ignore inaccessible subfolder
        }
      }

      const uniqueFiles = selectUniqueSkFiles(allEntries);
      const parsedRaw: ParsedDrivePkRecord[] = [];
      const spHints: SpOnlyHint[] = [];
      let skippedWithoutStrukturCount = 0;

      // Process in batches of 8 for speed without overwhelming upstream
      const BATCH_SIZE = 8;
      for (let i = 0; i < uniqueFiles.length; i += BATCH_SIZE) {
        const batch = uniqueFiles.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (f) => {
            try {
              const buf = await fetchDriveFileBuffer(f.id, Boolean(f.isGoogleDoc));
              return await extractBufferAndParseWithSpHint(buf, f.name, {
                driveFileId: f.id,
                driveFileUrl: f.webViewLink,
                folderName: f.folderName,
                isGoogleDoc: Boolean(f.isGoogleDoc),
              });
            } catch (err: any) {
              console.warn(`SK parse skip [${f.name}]:`, err?.message || err);
              return { record: null, spHint: null };
            }
          })
        );
        for (const resItem of batchResults) {
          const rec = resItem.record;
          const hasValidStruktur =
            rec &&
            Array.isArray(rec.strukturKepengurusan) &&
            rec.strukturKepengurusan.length > 0 &&
            rec.strukturKepengurusan.some(
              (s) =>
                s.kategori === 'Badan Pengurus Harian' ||
                s.kategori === 'Departemen' ||
                s.kategori === 'Lembaga'
            );
          if (rec && hasValidStruktur) {
            parsedRaw.push(rec);
          } else {
            if (resItem.spHint) spHints.push(resItem.spHint);
            skippedWithoutStrukturCount++;
          }
        }
      }

      // Attach companion SP metadata if a separate SP file matches the same (PK + organisasi + masaKhidmat)
      for (const rec of parsedRaw) {
        if (rec.kelengkapanArsip === 'SK Lengkap' && rec.fileSpUrl && rec.nomor_sk !== '-') continue;
        const recInstKey = normalizeInstitutionMatchKey(rec.namaPK);
        const matchedHint = spHints.find((h) => {
          if (h.organisasi !== rec.organisasi) return false;
          if (normalizeInstitutionMatchKey(h.namaPK) !== recInstKey) return false;
          if (rec.masaKhidmat && h.masaKhidmat) {
            return rec.masaKhidmat === h.masaKhidmat;
          }
          return true;
        });
        if (matchedHint) {
          rec.nomor_sk = matchedHint.nomor_sk || rec.nomor_sk;
          rec.fileSpUrl = matchedHint.fileSpUrl;
          rec.kelengkapanArsip = 'SK Lengkap';
          if (matchedHint.tgl_mulai_sk && !rec.tgl_mulai_sk) rec.tgl_mulai_sk = matchedHint.tgl_mulai_sk;
          if (matchedHint.tgl_berakhir_sk) {
            rec.tgl_berakhir_sk = matchedHint.tgl_berakhir_sk;
            const evaluated = evaluateSkValidityStatus(rec.tgl_berakhir_sk, rec.masaKhidmat);
            rec.statusAktif = evaluated.statusAktif;
            rec.status = evaluated.status;
            rec.status_sk = evaluated.status_sk;
          }
        }
      }

      // Deduplicate by (institutionKey + organisasi + periodKey) so all distinct historical periods are preserved!
      const byPeriod = new Map<string, ParsedDrivePkRecord>();
      for (const rec of parsedRaw) {
        const instKey = normalizeInstitutionMatchKey(rec.namaPK);
        const periodKey =
          (rec.masaKhidmat || '').replace(/[^0-9]/g, '') ||
          (rec.nomor_sk && rec.nomor_sk !== '-' ? rec.nomor_sk.toLowerCase() : '') ||
          rec.driveFileId;
        const compositeKey = `${instKey}::${rec.organisasi}::${periodKey}`;
        const existing = byPeriod.get(compositeKey);
        if (!existing) {
          byPeriod.set(compositeKey, rec);
        } else {
          const scoreOf = (r: ParsedDrivePkRecord) =>
            (r.kelengkapanArsip === 'SK Lengkap' ? '2' : '1') +
            '_' +
            (r.tgl_berakhir_sk || '0000-00-00') +
            '_' +
            String(r.strukturKepengurusan.length).padStart(3, '0') +
            (r.namaKetua ? '1' : '0');
          if (scoreOf(rec) > scoreOf(existing)) {
            byPeriod.set(compositeKey, rec);
          }
        }
      }

      const records = Array.from(byPeriod.values()).sort((a, b) => {
        const nameCmp = a.namaPK.localeCompare(b.namaPK, 'id');
        if (nameCmp !== 0) return nameCmp;
        return String(b.tgl_berakhir_sk || b.masaKhidmat || '').localeCompare(
          String(a.tgl_berakhir_sk || a.masaKhidmat || '')
        );
      });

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

  app.post('/api/drive-pk/parse-upload', requireAuth, upload.single('file'), async (req, res) => {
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
