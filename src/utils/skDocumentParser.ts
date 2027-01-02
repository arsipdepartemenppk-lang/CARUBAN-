import JSZip from 'jszip';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import {
  computeMasterPkStatusAktif,
  flatStrukturToGrouped,
  formatPacInduk,
  inferJenisLembaga,
  isKonsideranOrNoiseStrukturEntry,
  JenisLembaga,
  KelengkapanArsipSk,
  mapStatusAktifToLegacyStatus,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  normalizeInstitutionMatchKey,
  PkStrukturItem,
} from './masterPkUtils';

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

export interface SpOnlyHint {
  namaPK: string;
  organisasi: 'IPNU' | 'IPPNU';
  masaKhidmat: string;
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  fileSpUrl: string;
}

export interface DriveFolderEntry {
  id: string;
  name: string;
  webViewLink: string;
  isFolder: boolean;
  isGoogleDoc?: boolean;
  folderName?: string;
}

export interface ExtractedDocContent {
  plainText: string;
  lampiranRows: { cells: string[][] }[];
  lampiranTailLines: string[];
}

export const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{8,100}$/;
export const DEFAULT_PK_DRIVE_FOLDER_ID = '1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx';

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

const HIJRI_MONTHS_REGEX =
  /(muharram|safar|sapar|rabi|robi|jumadil|rajab|rojab|sya['’`]?ban|ramadhan|romadhon|ramadan|syawal|dzul|zul)/i;

const UPPERCASE_WORDS = new Set([
  'PK', 'IPNU', 'IPPNU', 'SMA', 'SMAN', 'SMK', 'SMKN', 'MA', 'MAN', 'MANU',
  'MTS', 'MTSN', 'SMP', 'SMPN', 'IT', 'NU', 'DH', 'BIQ', 'BPC', 'KHAS', 'KH', 'PP',
]);

const DECREE_NOISE_LABEL_REGEX =
  /^(?:[a-z0-9]+[.)]\s*)?(Lampiran|Nomor|Tentang|Menimbang|Mengingat|Memperhatikan|Memutuskan|Menetapkan|Mengetahui|Menyetujui|Mengesahkan|Membaca|Berdasarkan|Merujuk|Kesatu|Pertama|Kedua|Ketiga|Keempat|Kelima|Keenam|Ditetapkan|Pada\s+tanggal|Tembusan|Ditembuskan|Di\s*tembuskan|Surat\s+Pengesahan|Surat\s+Keputusan|Masa\s+Khidmat|Masa\s+Bakti|Berlaku|Bismillah|Assalamu|Dengan\s+senantiasa|Wallahul|Salinan|Arsip|Ketua\s+Umum|Sekretaris\s+Umum|Pimpinan\s+Cabang|Tanggal|Hijriyah|Hijriah|Masehi|Yth|Kepada)/i;

const DECREE_NOISE_VALUE_REGEX =
  /^(?:[a-z0-9]+[.)]\s*)?(Bahwa\b|Undang|Peraturan|Keputusan|Ketetapan|Kongres|Konferensi|Konfercab|Konferancab|Mengesahkan\b|Menimbang\b|Mengingat\b|Memperhatikan\b|Memutuskan\b|Menetapkan\b|Mengetahui\b|Berlaku\b|Ditetapkan\b|Surat\s+Pengesahan|Surat\s+Keputusan|Berita\s+Acara|Hasil\s+(?:Rapat|Konfer|Musyawarah|Makesta)|Rekomendasi\b|Assalamu|Bismillah|Wallahul|Tembusan\b|Ditembuskan\b|Jakarta\b|Cirebon\b|Arsip\b|Salinan\b)/i;

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

export function extractCleanDriveFolderId(
  raw?: string,
  fallbackId = DEFAULT_PK_DRIVE_FOLDER_ID
): string {
  let cleaned = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!cleaned) return fallbackId;
  const embedded = cleaned.match(/https?:\/\/[^\s<>"'`]+/i);
  if (embedded) {
    cleaned = embedded[0];
  }
  const folderMatch = cleaned.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idMatch = cleaned.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];
  return cleaned.replace(/[/?#].*$/, '').trim() || fallbackId;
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

export function evaluateSkValidityStatus(
  tglBerakhir?: string,
  masaKhidmat?: string
): {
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

function formatInstitutionName(raw: string, organisasi: 'IPNU' | 'IPPNU'): string {
  let cleaned = raw
    .replace(/\bDESA\b\s+/gi, '')
    .replace(/\bKABUPATEN\s+CIREBON\b/gi, '')
    .replace(/\bKECAMATAN\s+[A-Za-z\s]+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  cleaned = cleaned
    .replace(/^(PIMPINAN\s+KOMISARIAT|PK)\s+/i, '')
    .replace(
      /^(IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA|IPNU\s*\/?\s*IPPNU|IPNU|IPPNU)\s+/i,
      ''
    )
    .trim();

  const words = cleaned
    .split(' ')
    .filter(Boolean)
    .map((w) => {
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

function matchZonaAndKecamatan(
  rawKec: string,
  organisasi: 'IPNU' | 'IPPNU'
): {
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

export async function extractDocxContent(bytes: Uint8Array): Promise<ExtractedDocContent> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('word/document.xml not found');
  const xml = await docFile.async('string');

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

  const lampRegex =
    /(?:Lampiran\s+(?:Nomor|SP|SK|Surat)|(?:^|>)[^<]*(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?|BADAN\s+PENGURUS\s+HARIAN)/gi;
  let startIdx = -1;
  let m: RegExpExecArray | null;
  while ((m = lampRegex.exec(cleanedXml)) !== null) {
    const pStart = cleanedXml.lastIndexOf('<w:p', m.index);
    const beforeInPara = cleanedXml
      .slice(pStart > -1 ? pStart : Math.max(0, m.index - 300), m.index)
      .replace(/<[^>]+>/g, '');
    const contextBefore = cleanedXml
      .slice(Math.max(0, m.index - 220), m.index)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    const afterMatch = cleanedXml
      .slice(m.index, Math.min(cleanedXml.length, m.index + 80))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    if (
      /mengesahkan\s*$/i.test(beforeInPara) ||
      /(?:pada|dalam|di|sebagaimana|tentang|pengesahan)\s*$/i.test(beforeInPara) ||
      /\b(?:tentang|pengesahan|mengesahkan|menetapkan)\s*[:\-–]?\s*$/i.test(contextBefore) ||
      /^Lampiran\s*:\s*\d+\s*(?:berkas|lembar|bendel|eks|eksemplar|halaman)/i.test(afterMatch)
    ) {
      continue;
    }
    startIdx = m.index;
    break;
  }

  const hasSuratPengesahan = /SURAT\s+PENGESAHAN/i.test(plainText);
  if (startIdx === -1) {
    if (hasSuratPengesahan) {
      return { plainText, lampiranRows: [], lampiranTailLines: [] };
    }
    startIdx = 0;
  }

  const tailXml = cleanedXml.slice(startIdx);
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

  // Keep non-table paragraphs from the entire Lampiran section (not only after the last table)
  // so headings/inline entries between tables are never dropped.
  const nonTableTailXml = tailXml.replace(/<w:tbl\b[\s\S]*?<\/w:tbl>/g, '');
  const lampiranTailLines = extractLinesFromXmlParagraphs(nonTableTailXml);

  return { plainText, lampiranRows, lampiranTailLines };
}

export function extractLegacyDocContent(bytes: Uint8Array): ExtractedDocContent {
  const latin = new TextDecoder('latin1').decode(bytes);
  const startMatch = latin.search(/SURAT\s+PENGESAHAN|PIMPINAN\s+KOMISARIAT/i);
  const slice = startMatch > -1 ? latin.slice(startMatch) : latin;
  const cleaned = slice
    .replace(/\x07\x07/g, '\n')
    .replace(/\x07/g, ' | ')
    .replace(/\r/g, '\n')
    .replace(/[^\x20-\x7E\n]/g, ' ');

  const lines = cleaned
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(
      (l) =>
        l.length > 1 &&
        !/^(bjbj|Normal|Default Paragraph|Times New Roman|Calibri|Cambria|Symbol)/i.test(l)
    );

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
      if (/(?:mengesahkan|pengesahan|tentang\s*:?)\s+(?:susunan|struktur)/i.test(l)) continue;
      if (
        /^Lampiran\b/i.test(l) ||
        /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(l) ||
        /^BADAN\s+PENGURUS\s+HARIAN/i.test(l)
      ) {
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

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, ' ')
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextOperatorsFromPdfStream(streamText: string, outLines: string[]): void {
  const operatorRe = /\[([\s\S]*?)\]\s*TJ|\(([^()]*(?:\\.[^()]*)*)\)\s*Tj/g;
  let currentLine = '';
  let m: RegExpExecArray | null;
  while ((m = operatorRe.exec(streamText)) !== null) {
    if (m[1] !== undefined) {
      const litRe = /\(([^()]*(?:\\.[^()]*)*)\)/g;
      let lm: RegExpExecArray | null;
      while ((lm = litRe.exec(m[1])) !== null) {
        currentLine += unescapePdfLiteral(lm[1]);
      }
      currentLine += ' ';
    } else if (m[2] !== undefined) {
      currentLine += unescapePdfLiteral(m[2]) + ' ';
    }
    if (currentLine.includes('\n')) {
      const parts = currentLine.split('\n');
      for (let i = 0; i < parts.length - 1; i++) {
        const clean = parts[i].replace(/\s+/g, ' ').trim();
        if (clean) outLines.push(clean);
      }
      currentLine = parts[parts.length - 1];
    }
  }
  const tail = currentLine.replace(/\s+/g, ' ').trim();
  if (tail) outLines.push(tail);
}

export async function extractPdfContentLite(bytes: Uint8Array): Promise<ExtractedDocContent> {
  const rawLatin = new TextDecoder('latin1').decode(bytes);
  const allLines: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;
  let foundStreams = 0;

  while ((match = streamRe.exec(rawLatin)) !== null && foundStreams < 80) {
    foundStreams++;
    const bodyStart = match.index + match[0].indexOf(match[1]);
    const bodyEnd = bodyStart + match[1].length;
    const chunkBytes = bytes.slice(bodyStart, bodyEnd);
    let textStream = match[1];

    if (typeof DecompressionStream !== 'undefined' && chunkBytes.length > 2) {
      try {
        const ds = new DecompressionStream('deflate');
        const writer = ds.writable.getWriter();
        writer.write(chunkBytes).catch(() => {});
        writer.close().catch(() => {});
        const decompressed = await new Response(ds.readable).arrayBuffer();
        textStream = new TextDecoder('latin1').decode(decompressed);
      } catch {
        // Not deflate-compressed or incomplete stream; inspect raw stream
      }
    }
    extractTextOperatorsFromPdfStream(textStream, allLines);
  }

  if (allLines.length === 0) {
    extractTextOperatorsFromPdfStream(rawLatin, allLines);
  }

  const plainText = allLines.join('\n');
  let susunanStartLine = -1;
  for (let idx = allLines.length - 1; idx >= 0; idx--) {
    const l = allLines[idx];
    if (/(?:mengesahkan|pengesahan|tentang\s*:?)\s+(?:susunan|struktur)/i.test(l)) continue;
    if (
      /^Lampiran\b/i.test(l) ||
      /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(l) ||
      /^BADAN\s+PENGURUS\s+HARIAN/i.test(l)
    ) {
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
    lower === '|' ||
    lower === 'pc ipnu' ||
    lower === 'pc ippnu' ||
    lower === 'kabupaten cirebon' ||
    lower === 'ketua' ||
    lower === 'sekretaris' ||
    lower === 'ahmad yusuf' ||
    lower === 'sihabudin' ||
    /^nia\.?\s*10\./i.test(lower) ||
    /^pc\.?\s*ipp?nu/i.test(lower) ||
    /^pimpinan\s+cabang\b/i.test(lower) ||
    /^ikatan\s+pelajar\s+(?:putri\s+)?nahdlatul\s+ulama\b/i.test(lower) ||
    /^sekretariat\s*[:\-]/i.test(lower) ||
    /^e-?mail\s*[:\-]/i.test(lower) ||
    /^(?:telp|telepon|hp|wa|whatsapp|website|web)\s*[:\-]/i.test(lower) ||
    /^kode\s*pos\s*[:\-]?\s*\d+/i.test(lower) ||
    /^halaman\s+\d+/i.test(lower)
  );
}

function isRepeatedKopHeaderLine(line: string): boolean {
  const trimmed = line.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) return false;
  return (
    /^(?:PC\.?\s*IPP?NU|PIMPINAN\s+CABANG|IKATAN\s+PELAJAR\s+(?:PUTRI\s+)?NAHDLATUL\s+ULAMA|KABUPATEN\s+CIREBON|SEKRETARIAT\b|JL\.?\s+DEWI\s+SARTIKA|E-?MAIL\b|TELP\b|WHATSAPP\b|KODE\s+POS\b)/i.test(
      trimmed
    ) ||
    /(?:PIMPINAN\s+CABANG\s+IKATAN\s+PELAJAR|KODE\s+POS\s*[:\-]?\s*45\d{3})/i.test(trimmed)
  );
}

export function findSusunanStartLineIndex(lines: string[]): number {
  let fallbackLampiranIdx = -1;
  for (let idx = 0; idx < lines.length; idx++) {
    const l = lines[idx].trim();
    if (!l) continue;
    if (/(?:mengesahkan|pengesahan|tentang\s*:?)\s+(?:susunan|struktur)/i.test(l)) continue;
    if (/^Lampiran\s*:\s*\d+\s*(?:berkas|lembar|bendel|eks|eksemplar|halaman)/i.test(l)) continue;
    if (
      /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(l) ||
      /^BADAN\s+PENGURUS\s+HARIAN\b/i.test(l)
    ) {
      return idx;
    }
    if (
      fallbackLampiranIdx === -1 &&
      /^Lampiran\b(?:\s+(?:Nomor|SP|SK|Surat|Pengesahan|I|1|II|2))?/i.test(l)
    ) {
      fallbackLampiranIdx = idx;
    }
  }
  return fallbackLampiranIdx;
}

function isTableIndexCell(lines: string[]): boolean {
  const joined = lines.join(' ').trim();
  if (!joined) return true;
  return /^(?:no\.?|\d{1,3}[.)]?|[a-z][.)]|[ivxlcdm]+[.)])$/i.test(joined);
}

function isTableColonOnlyCell(lines: string[]): boolean {
  const joined = lines.join(' ').trim();
  return /^[:\-–—|]+$/.test(joined);
}

export function parseStrukturFromContent(content: ExtractedDocContent): ParsedSkStrukturItem[] {
  const items: ParsedSkStrukturItem[] = [];

  const pushEntry = (
    rawJabatan: string,
    rawNama: string,
    forcedCategory?: ParsedSkStrukturItem['kategori']
  ) => {
    const jabatan = rawJabatan.replace(/[:]+$/g, '').replace(/\s+/g, ' ').trim();
    const nama = cleanPersonName(rawNama);
    if (!jabatan || !nama || isSkFooterNoise(nama)) return;
    if (DECREE_NOISE_LABEL_REGEX.test(jabatan) || DECREE_NOISE_VALUE_REGEX.test(nama)) return;
    if (isKonsideranOrNoiseStrukturEntry(jabatan, nama)) return;
    if (nama.length < 2 || nama.length > 90) return;
    if (/^[-–—_./\\:]+$/.test(nama) || /^\d+$/.test(nama)) return;
    const kategori = forcedCategory || classifyRoleCategory(jabatan);
    items.push({ jabatan, nama, kategori });
  };

  for (const row of content.lampiranRows) {
    let nonEmptyCells = row.cells.filter((c) =>
      c.some((line) => line.replace(/[:|\s]/g, '').length > 0)
    );
    // Drop leading index/number columns (e.g. "No | Jabatan | Nama" or "1 | Ketua | Budi")
    while (nonEmptyCells.length >= 3 && isTableIndexCell(nonEmptyCells[0])) {
      nonEmptyCells = nonEmptyCells.slice(1);
    }
    // Drop colon-only separator columns (e.g. "Jabatan | : | Nama")
    nonEmptyCells = nonEmptyCells.filter((c) => !isTableColonOnlyCell(c));
    if (nonEmptyCells.length === 0) continue;

    if (nonEmptyCells.length >= 2) {
      const labelLines = nonEmptyCells[0].map((l) => l.replace(/:/g, '').trim()).filter(Boolean);
      const valueLines = nonEmptyCells[1]
        .map((l) => l.replace(/^:\s*/, '').trim())
        .filter((l) => l && l !== ':');
      // Skip table header rows like "Jabatan | Nama"
      if (
        labelLines.length === 1 &&
        valueLines.length === 1 &&
        /^(?:jabatan|posisi|bidang|no)$/i.test(labelLines[0]) &&
        /^(?:nama|nama\s+lengkap|pengurus|anggota)$/i.test(valueLines[0])
      ) {
        continue;
      }

      if (labelLines.length > 0 && valueLines.length > 0) {
        if (
          labelLines.some((l) =>
            /^(?:[0-9]+[.)]\s*|[a-z][.)]\s*)?(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|menyetujui|membaca|merujuk|berdasarkan|tembusan|ditembuskan|ditetapkan(?:\s+di)?|pada\s+tanggal|lampiran|nomor|tentang)\b/i.test(
              l
            )
          )
        ) {
          continue;
        }
        if (
          labelLines.some((l) =>
            /^(AHMAD YUSUF|SIHABUDIN|NIA\.|PC\.?\s*IPP?NU|PIMPINAN\s+CABANG)/i.test(l)
          )
        ) {
          continue;
        }
        if (
          valueLines.some((l) =>
            /^(AHMAD YUSUF|SIHABUDIN|NIA\.|PC\.?\s*IPP?NU|PIMPINAN\s+CABANG)/i.test(l)
          )
        ) {
          continue;
        }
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

  let currentSectionCategory: ParsedSkStrukturItem['kategori'] | null = null;
  let currentUnitTitle = '';
  let inSusunan = false;

  const lines = content.lampiranTailLines;
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Normalize pipe-separated cells produced by coordinate-aware PDF extractors
    const pipeParts = rawLine.includes('|')
      ? rawLine
          .split('|')
          .map((p) => p.replace(/\s+/g, ' ').trim())
          .filter((p) => p && p !== ':')
      : [];
    const strippedLine = rawLine.replace(/^\s*(?:[•\-–—*]|\d+[.)]|[a-z][.)])\s+/i, '').trim();
    const line = pipeParts.length >= 2 ? pipeParts.join(' : ') : strippedLine;
    if (!line) continue;

    // Skip repeated running Kop Surat headers on pages 2, 3, etc. instead of truncating!
    if (isRepeatedKopHeaderLine(rawLine) || isRepeatedKopHeaderLine(line)) {
      continue;
    }

    if (
      /^(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|bismillah|surat\s+pengesahan)\b/i.test(
        line
      )
    ) {
      currentSectionCategory = null;
      currentUnitTitle = '';
      continue;
    }
    if (
      /(?:SUSUNAN|STRUKTUR)\s+(?:KE)?PENGURUS(?:AN)?/i.test(line) &&
      !/(?:mengesahkan|pengesahan|tentang)/i.test(line)
    ) {
      inSusunan = true;
      continue;
    }
    if (/^Lampiran\b/i.test(line)) {
      if (!/^Lampiran\s*:\s*\d+\s*(?:berkas|lembar|bendel|eks|eksemplar|halaman)/i.test(line)) {
        inSusunan = true;
      }
      continue;
    }
    // Only stop at true closing/signature blocks (NOT repeated Kop Surat headers!)
    if (
      /^(?:DITETAPKAN\s+DI|TEMBUSAN\b|DITEMBUSKAN\b|DI\s*TEMBUS(?:KAN)?\b|WALLAHUL\s+MUWAFFIQ)/i.test(
        line
      ) &&
      (items.length > 0 || currentUnitTitle)
    ) {
      break;
    }
    if (/^(?:PADA\s+TANGGAL|MENGETAHUI\b)/i.test(line) && items.length >= 2) {
      break;
    }
    if (/^(?:AHMAD\s+YUSUF|SIHABUDIN|NIA\.\s*10\.)/i.test(line)) {
      continue;
    }

    if (/^BADAN\s+PENGURUS\s+HARIAN/i.test(line)) {
      currentSectionCategory = 'Badan Pengurus Harian';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }
    if (/^DEPARTEMEN[\s\-–]*DEPARTEMEN|^BIDANG[\s\-–]*DEPARTEMEN/i.test(line)) {
      currentSectionCategory = 'Departemen';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }
    if (/^LEMBAGA[\s\-–]*LEMBAGA|^BADAN[\s\-–]*LEMBAGA/i.test(line)) {
      currentSectionCategory = 'Lembaga';
      currentUnitTitle = '';
      inSusunan = true;
      continue;
    }

    // Handle pipe-delimited multi-column rows cleanly (e.g. "1 | Ketua | Nur Hikmah" or "Ketua | Nur Hikmah")
    if (pipeParts.length >= 2) {
      let cols = [...pipeParts];
      while (cols.length >= 3 && isTableIndexCell([cols[0]])) {
        cols = cols.slice(1);
      }
      if (cols.length >= 2) {
        const left = cols[0].replace(/[:]+$/g, '').trim();
        const right = cols[1].replace(/^:\s*/, '').trim();
        if (
          left &&
          right &&
          !/^(?:jabatan|posisi|bidang|no)$/i.test(left) &&
          !/^(?:nama|nama\s+lengkap)$/i.test(right) &&
          !isSkFooterNoise(left) &&
          !isSkFooterNoise(right) &&
          !isRepeatedKopHeaderLine(left) &&
          !isRepeatedKopHeaderLine(right)
        ) {
          if (
            currentUnitTitle &&
            /^(Ko+rdinator|Wakil\s+Ko+rdinator|Ketua|Wakil\s+Ketua|Komandan|Wakil\s+Komandan|Direktur|Wakil\s+Direktur|Sekretaris|Bendahara|Anggota|Staf)$/i.test(
              left
            )
          ) {
            pushEntry(
              `${currentUnitTitle} (${left})`,
              right,
              currentSectionCategory || classifyRoleCategory(currentUnitTitle)
            );
            inSusunan = true;
            continue;
          }
          if (
            /^(PELINDUNG|DEWAN\s+PEMBINA|MAJELIS\s+PEMBINA|PEMBINA|PENASIHAT|KETUA|WAKIL\s+KETUA|SEKRETARIS|WAKIL\s+SEKRETARIS|BENDAHARA|WAKIL\s+BENDAHARA|KO+RDINATOR|KOMANDAN|DIREKTUR|ANGGOTA|DEPARTEMEN|LEMBAGA|CBP|KPP|LPP)/i.test(
              left
            )
          ) {
            pushEntry(left, right);
            inSusunan = true;
            continue;
          }
        }
      }
    }

    const inlineMatch = line.match(
      /^(PELINDUNG|DEWAN\s+PEMBINA|MAJELIS\s+PEMBINA|PEMBINA|PENASIHAT|KETUA(?:\s+(?:UMUM|KOMISARIAT|PK|BIDANG\s+[A-Za-z&/\s]+))?|WAKIL\s+KETUA(?:\s*[0-9IVX]+|\s+(?:BIDANG\s+)?[A-Za-z&/\s]+)?|SEKRETARIS(?:\s+(?:UMUM|KOMISARIAT|PK|BIDANG\s+[A-Za-z&/\s]+))?|WAKIL\s+SEKRETARIS(?:\s*[0-9IVX]+|\s+(?:BIDANG\s+)?[A-Za-z&/\s]+)?|BENDAHARA(?:\s*[0-9IVX]+)?|WAKIL\s+BENDAHARA(?:\s*[0-9IVX]+)?)\s*:\s*(.+)$/i
    );
    if (inlineMatch) {
      inSusunan = true;
      pushEntry(inlineMatch[1], inlineMatch[2]);
      continue;
    }

    const subRoleMatch = line.match(
      /^(Ko+rdinator|Wakil\s+Ko+rdinator|Ketua|Wakil\s+Ketua|Komandan|Wakil\s+Komandan|Direktur|Wakil\s+Direktur|Sekretaris|Bendahara|Anggota|Staf)\s*:\s*(.+)$/i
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

    // Handle sub-role without colon when inside a Departemen/Lembaga (e.g., "Koordinator Budi Santoso")
    const unitHeadingMatch = line.match(
      /^((?:Departemen|Lembaga)\s+[^:]+|Corp(?:s)?\s+Brigade\s+Pembangunan(?:\s*\(CBP\))?|Korps\s+Pelajar\s+Putri(?:\s*\(KPP\))?|CBP\b[^:]*|KPP\b[^:]*|LPP\b[^:]*|DKP\b[^:]*)(?:\s*:\s*(.*))?$/i
    );
    if (unitHeadingMatch) {
      const unitTitle = unitHeadingMatch[1].trim();
      const trailingVal = (unitHeadingMatch[2] || '').trim();
      const cat = classifyRoleCategory(unitTitle);
      currentSectionCategory = cat;
      currentUnitTitle = unitTitle;
      inSusunan = true;
      if (trailingVal && !isSkFooterNoise(trailingVal)) {
        pushEntry(unitTitle, trailingVal, cat);
      }
      continue;
    }

    if (
      currentUnitTitle &&
      !isSkFooterNoise(line) &&
      !isRepeatedKopHeaderLine(line) &&
      !/MASA\s+KHIDMAT|IKATAN\s+PELAJAR|KABUPATEN\s+CIREBON/i.test(line) &&
      !DECREE_NOISE_VALUE_REGEX.test(line) &&
      !isKonsideranOrNoiseStrukturEntry(currentUnitTitle, line)
    ) {
      // Skip bare numbered headers or standalone colons
      if (/^(?:No\.?|Nama|Jabatan|Anggota|Pengurus)\s*:?$/i.test(line)) continue;
      // Split inline "Koordinator Nama" or "Anggota Nama" inside a unit
      const splitRole = line.match(
        /^(Ko+rdinator|Ketua|Komandan|Direktur|Sekretaris|Bendahara|Anggota)\s+([A-Z][A-Za-z.'`\s]{2,})$/i
      );
      if (splitRole) {
        pushEntry(
          `${currentUnitTitle} (${splitRole[1]})`,
          splitRole[2],
          currentSectionCategory || classifyRoleCategory(currentUnitTitle)
        );
      } else {
        pushEntry(
          currentUnitTitle,
          line,
          currentSectionCategory || classifyRoleCategory(currentUnitTitle)
        );
      }
      continue;
    }

    if (
      inSusunan &&
      /^(PELINDUNG|DEWAN\s+PEMBINA|MAJELIS\s+PEMBINA|PEMBINA|PENASIHAT|KETUA(?:\s+(?:UMUM|KOMISARIAT|PK))?|WAKIL\s+KETUA(?:\s*[0-9IVX]+)?|SEKRETARIS|WAKIL\s+SEKRETARIS(?:\s*[0-9IVX]+)?|BENDAHARA|WAKIL\s+BENDAHARA(?:\s*[0-9IVX]+)?)\s*:?$/i.test(
        line
      )
    ) {
      const nextLine = lines[i + 1]?.trim();
      if (
        nextLine &&
        !isRepeatedKopHeaderLine(nextLine) &&
        !/^(PELINDUNG|DEWAN\s+PEMBINA|KETUA|SEKRETARIS|BENDAHARA|DEPARTEMEN|LEMBAGA)/i.test(
          nextLine
        )
      ) {
        const cleanVal = nextLine.replace(/^[:|\s]+/, '').trim();
        if (cleanVal && !isSkFooterNoise(cleanVal)) {
          pushEntry(line.replace(/:/g, '').trim(), cleanVal);
          i++;
        }
      }
    }
  }

  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.jabatan.toLowerCase()}::${item.nama.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseDocumentCommonFields(
  plainText: string,
  meta: { driveFileId: string; driveFileName: string; driveFileUrl: string; folderName?: string }
) {
  const combinedSource = `${plainText}\n${meta.driveFileName}\n${meta.folderName || ''}`;
  const isIpnuAndIppnu = /\bIPNU\s*(?:&|\/|DAN|-)\s*IPPNU\b/i.test(combinedSource);
  const isIppnu =
    /IKATAN\s+PELAJAR\s+PUTRI\s+NAHDLATUL\s+ULAMA/i.test(combinedSource) ||
    /PC\.?\s*IPPNU\b/i.test(combinedSource) ||
    /PAC\.?\s*IPPNU\b/i.test(combinedSource) ||
    /PIMPINAN\s+KOMISARIAT\s+(?:IKATAN\s+PELAJAR\s+PUTRI|IPPNU)/i.test(combinedSource) ||
    /\bPK\.?\s*IPPNU\b/i.test(combinedSource) ||
    /\bI\.P\.P\.N\.U\.?\b/i.test(combinedSource) ||
    (!isIpnuAndIppnu && /\bIPPNU\b/i.test(combinedSource));
  const organisasi: 'IPNU' | 'IPPNU' = isIppnu ? 'IPPNU' : 'IPNU';

  const nomorMatch =
    plainText.match(/Lampiran\s+(?:Nomor\s+SP|SP\s+Nomor)\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    plainText.match(/SURAT\s+PENGESAHAN[\s\S]{0,200}?Nomor\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    plainText.match(/Nomor\s+(?:SP|Surat\s+Pengesahan)\s*:\s*([0-9A-Za-z./\-]+)/i) ||
    (/(?:SURAT\s+PENGESAHAN|\bSP\b)/i.test(`${plainText}\n${meta.driveFileName}`)
      ? plainText.match(/\bNomor\s*:\s*([0-9A-Za-z./\-]+)/i)
      : null);
  const rawNomor = (nomorMatch?.[1] || '').trim();
  const nomor_sk = rawNomor && rawNomor !== '-' ? rawNomor : '-';

  const khidmatMatch =
    plainText.match(/MASA\s+(?:KHIDMAT|BAKTI)\s*[:\s]*(\d{4}\s*[-–]\s*\d{4})/i) ||
    meta.driveFileName.match(/(?:MASA\s*(?:KHIDMAT|BAKTI)\s*[:\s\-_]*)?(\d{4}\s*[-–]\s*\d{4})/i);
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
      /Pimpinan\s+Komisariat\s+(?:Ikatan\s+Pelajar\s+(?:Putri\s+)?Nahdlatul\s+Ulama\s+|IPNU\s+|IPPNU\s+)?([^\n,]+?)(?:\s+(?:Kecamatan|Kec\.|Kabupaten|Masa\s+Khidmat|Masa\s+Bakti)|,|\n|$)/i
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
      .replace(
        /^(?:Surat\s+Pengesah(?:an)?|Surat\s+Keputusan|SP|SK|Susunan\s+(?:Ke)?pengurus(?:an)?)\s*[-–:]?\s*/i,
        ''
      )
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

  const normalizedSpaceText = plainText.replace(/\s+/g, ' ');
  const berlakuRange = normalizedSpaceText.match(
    /berlaku\s+(?:mulai|sejak)\s+(?:tanggal\s+)?(.{1,60}?)\s+sampai\s+(?:dengan\s+)?(?:tanggal\s+)?(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i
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
      normalizedSpaceText.match(/Ditetapkan\s+di\s*[:\-]?\s*[^.]{0,180}/i)?.[0] ||
      normalizedSpaceText.match(/Pada\s*tanggal\s*[:\-]?\s*[^.]{0,140}/i)?.[0] ||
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

  const strukturKepengurusan = parseStrukturFromContent(content);
  const hasRealUnitPengurus = strukturKepengurusan.some(
    (s) =>
      s.kategori === 'Badan Pengurus Harian' ||
      s.kategori === 'Departemen' ||
      s.kategori === 'Lembaga'
  );
  const fileNameIndicatesSp =
    /(?:^|[\s_\-])(?:surat[\s_\-]*pengesahan|sp)(?:[\s_\-.]|$)/i.test(meta.driveFileName);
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
  const ketuaItem = strukturKepengurusan.find(
    (s) =>
      /^ketua(?:\s+(?:umum|komisariat|pk))?$/i.test(s.jabatan.trim()) &&
      !/wakil/i.test(s.jabatan)
  );
  const sekItem = strukturKepengurusan.find(
    (s) =>
      /^sekretaris(?:\s+(?:umum|komisariat|pk))?$/i.test(s.jabatan.trim()) &&
      !/wakil/i.test(s.jabatan)
  );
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

export function parseSpOnlyHint(
  content: ExtractedDocContent,
  meta: { driveFileId: string; driveFileName: string; driveFileUrl: string; folderName?: string }
): SpOnlyHint | null {
  if (!/SURAT\s+PENGESAHAN/i.test(content.plainText)) return null;
  const common = parseDocumentCommonFields(content.plainText, meta);
  if (!common.namaPK || !common.nomor_sk || common.nomor_sk === '-') return null;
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

export async function extractBufferAndParseWithSpHint(
  bytes: Uint8Array,
  fileName: string,
  meta: { driveFileId: string; driveFileUrl: string; folderName?: string; isGoogleDoc?: boolean },
  customPdfExtractor?: (bytes: Uint8Array) => Promise<ExtractedDocContent>
): Promise<{ record: ParsedDrivePkRecord | null; spHint: SpOnlyHint | null }> {
  const lower = fileName.toLowerCase();
  let content: ExtractedDocContent;
  if (lower.endsWith('.docx') || meta.isGoogleDoc) {
    content = await extractDocxContent(bytes);
  } else if (lower.endsWith('.doc')) {
    content = extractLegacyDocContent(bytes);
  } else if (lower.endsWith('.pdf')) {
    content = customPdfExtractor
      ? await customPdfExtractor(bytes)
      : await extractPdfContentLite(bytes);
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

export function parseSpUploadContent(
  content: ExtractedDocContent,
  meta: {
    driveFileId: string;
    driveFileName: string;
    driveFileUrl: string;
    folderName?: string;
    description?: string;
  }
): { record: ParsedDrivePkRecord | null; isSpOnly: boolean; isScanOnly: boolean } {
  const fullRecord = parseSkTextToRecord(content, meta);
  if (fullRecord) {
    const fileIndicatesSp = /(?:surat[\s_\-]*pengesahan|\bsp\b)/i.test(
      `${content.plainText}\n${meta.driveFileName}`
    );
    return {
      record: {
        ...fullRecord,
        kelengkapanArsip: fileIndicatesSp ? 'SK Lengkap' : fullRecord.kelengkapanArsip,
        fileSpUrl: fullRecord.fileSpUrl || (fileIndicatesSp ? meta.driveFileUrl : ''),
      },
      isSpOnly: false,
      isScanOnly: false,
    };
  }

  const plainText = String(content.plainText || '').trim();
  const isScanLike =
    plainText.length < 25 ||
    !/SURAT\s+PENGESAHAN|PIMPINAN\s+KOMISARIAT|MASA\s+(?:KHIDMAT|BAKTI)|IPNU|IPPNU|NOMOR|SUSUNAN|PENGURUS/i.test(
      `${plainText}\n${meta.driveFileName}`
    );

  if (isScanLike && plainText.length < 25) {
    return { record: null, isSpOnly: true, isScanOnly: true };
  }

  const common = parseDocumentCommonFields(plainText, meta);
  const strukturKepengurusan = parseStrukturFromContent(content);
  const groupedStruktur = flatStrukturToGrouped(strukturKepengurusan);
  const ketuaItem = strukturKepengurusan.find(
    (s) =>
      /^ketua(?:\s+(?:umum|komisariat|pk))?$/i.test(s.jabatan.trim()) &&
      !/wakil/i.test(s.jabatan)
  );
  const sekItem = strukturKepengurusan.find(
    (s) =>
      /^sekretaris(?:\s+(?:umum|komisariat|pk))?$/i.test(s.jabatan.trim()) &&
      !/wakil/i.test(s.jabatan)
  );
  const pembinaItems = strukturKepengurusan.filter((s) => /pembina/i.test(s.jabatan));
  const { statusAktif, status, status_sk } = evaluateSkValidityStatus(
    common.tgl_berakhir_sk,
    common.masaKhidmat
  );
  const jenisLembaga = inferJenisLembaga(common.namaPK);
  const pacInduk = formatPacInduk(common.zoneInfo.kecamatan, common.organisasi);

  const hasUsefulMetadata =
    Boolean(common.nomor_sk && common.nomor_sk !== '-') ||
    Boolean(common.masaKhidmat) ||
    Boolean(common.tgl_mulai_sk) ||
    Boolean(common.tgl_berakhir_sk) ||
    strukturKepengurusan.length > 0 ||
    /SURAT\s+PENGESAHAN|PIMPINAN\s+KOMISARIAT|\bPK\b/i.test(plainText);

  if (!hasUsefulMetadata) {
    return { record: null, isSpOnly: true, isScanOnly: true };
  }

  return {
    record: {
      driveFileId: meta.driveFileId,
      driveFileName: meta.driveFileName,
      driveFileUrl: meta.driveFileUrl,
      folderName: meta.folderName || undefined,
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
      nomor_sk: common.nomor_sk,
      masaKhidmat: common.masaKhidmat,
      tgl_mulai_sk: common.tgl_mulai_sk,
      tgl_berakhir_sk: common.tgl_berakhir_sk,
      kelengkapanArsip: 'SK Lengkap',
      fileSpUrl: meta.driveFileUrl,
      fileLampiranUrl: meta.driveFileUrl,
      statusAktif,
      status,
      status_sk,
    },
    isSpOnly: strukturKepengurusan.length < 2,
    isScanOnly: false,
  };
}

export async function extractBufferForSpUpload(
  bytes: Uint8Array,
  fileName: string,
  meta: {
    driveFileId: string;
    driveFileUrl: string;
    folderName?: string;
    isGoogleDoc?: boolean;
    overridePlainText?: string;
    mimeType?: string;
  },
  customPdfExtractor?: (bytes: Uint8Array) => Promise<ExtractedDocContent>
): Promise<{ record: ParsedDrivePkRecord | null; isSpOnly: boolean; isScanOnly: boolean }> {
  const lower = String(fileName || '').toLowerCase();
  const mime = String(meta.mimeType || '').toLowerCase().split(';')[0].trim();
  const isPdfMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46;
  const isZipMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  const isImage =
    mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lower);
  const isDocx =
    meta.isGoogleDoc ||
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    (isZipMagic && !lower.endsWith('.pdf'));
  const isDoc =
    lower.endsWith('.doc') || mime === 'application/msword';
  const isPdf =
    lower.endsWith('.pdf') || mime === 'application/pdf' || isPdfMagic;

  if (isImage && !isPdf && !isDocx) {
    return { record: null, isSpOnly: true, isScanOnly: true };
  }

  let content: ExtractedDocContent;
  if (isDocx) {
    content = await extractDocxContent(bytes);
  } else if (isDoc) {
    content = extractLegacyDocContent(bytes);
  } else if (isPdf) {
    content = customPdfExtractor
      ? await customPdfExtractor(bytes)
      : await extractPdfContentLite(bytes);
    const override = String(meta.overridePlainText || '').trim();
    if (
      override.length > 0 &&
      (override.length >= content.plainText.length * 0.9 ||
        content.lampiranTailLines.length === 0)
    ) {
      const overrideLines = override
        .split('\n')
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      const overrideStartIdx = findSusunanStartLineIndex(overrideLines);
      const overrideTail =
        overrideStartIdx > -1 ? overrideLines.slice(overrideStartIdx) : overrideLines;
      content = {
        plainText: override.length >= content.plainText.length ? override : content.plainText,
        lampiranRows: content.lampiranRows,
        lampiranTailLines: overrideTail,
      };
    }
  } else {
    throw new Error('Format berkas SP harus .pdf, .docx, .doc, atau gambar (.jpg/.png/.webp).');
  }

  return parseSpUploadContent(content, {
    driveFileId: meta.driveFileId,
    driveFileName: fileName,
    driveFileUrl: meta.driveFileUrl,
    folderName: meta.folderName,
  });
}

export function parseDriveFolderEntriesHtml(html: string): {
  folderName: string;
  entries: DriveFolderEntry[];
} {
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
    const isFolder =
      webViewLink.includes('/drive/folders/') || iconUrl.includes('google-apps.folder');
    const isGoogleDoc =
      !isFolder &&
      (webViewLink.includes('docs.google.com/document/') ||
        iconUrl.includes('google-apps.document') ||
        iconUrl.includes('type=document'));
    entries.push({ id, name, webViewLink, isFolder, isGoogleDoc, folderName });
  }
  return { folderName, entries };
}

export function selectUniqueSkFiles(entries: DriveFolderEntry[]): DriveFolderEntry[] {
  const candidates = entries.filter((e) => {
    if (e.isFolder) return false;
    const n = e.name.trim();
    if (!e.isGoogleDoc && !/\.(docx|doc|pdf)$/i.test(n)) return false;
    if (n.includes('~$')) return false;
    if (/^PEDOMAN\b/i.test(n)) return false;
    return true;
  });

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

export function attachSpHintsAndDeduplicate(
  parsedRaw: ParsedDrivePkRecord[],
  spHints: SpOnlyHint[]
): ParsedDrivePkRecord[] {
  const cloned = parsedRaw.map((r) => ({ ...r }));

  for (const rec of cloned) {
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

  const byPeriod = new Map<string, ParsedDrivePkRecord>();
  for (const rec of cloned) {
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

  return Array.from(byPeriod.values()).sort((a, b) => {
    const nameCmp = a.namaPK.localeCompare(b.namaPK, 'id');
    if (nameCmp !== 0) return nameCmp;
    return String(b.tgl_berakhir_sk || b.masaKhidmat || '').localeCompare(
      String(a.tgl_berakhir_sk || a.masaKhidmat || '')
    );
  });
}
