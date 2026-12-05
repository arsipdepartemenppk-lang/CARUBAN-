import JSZip from 'jszip';
import { OPS } from 'pdfjs-dist';
import type * as pdfjsLib from 'pdfjs-dist';

export type EbookBlockType =
  | 'title'
  | 'heading'
  | 'subheading'
  | 'paragraph'
  | 'list-item'
  | 'quote';

export interface EbookBlock {
  type: EbookBlockType;
  text: string;
  isRtl?: boolean;
}

export interface EbookPageData {
  pageNumber: number;
  chapterTitle?: string;
  blocks: EbookBlock[];
  rawText: string;
  isScannedOrVisual?: boolean;
  hasEmbeddedVisual?: boolean;
}

export interface ExtractedEbookResult {
  pages: EbookPageData[];
  chapters: { title: string; pageNumber: number }[];
  formatSource: 'PDF' | 'EPUB' | 'DOCX' | 'PPTX' | 'TXT';
}

interface RawPdfTextChunk {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hasEOL: boolean;
}

interface ReconstructedLine {
  y: number;
  x: number;
  fontSize: number;
  text: string;
}

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_CHAR_REGEX = /[A-Za-z0-9]/g;

export function isPredominantlyRtl(text: string): boolean {
  const arabicMatches = text.match(ARABIC_CHAR_REGEX);
  if (!arabicMatches || arabicMatches.length < 3) return false;
  const latinMatches = text.match(LATIN_CHAR_REGEX);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return arabicMatches.length > latinCount;
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function isListOrClauseStart(line: string): boolean {
  return /^(\d{1,3}[\.\)]\s|[a-zA-Z][\.\)]\s|[•\-–—\*]\s+|Pasal\s+\d+|BAB\s+[IVXLCDM\d]+|Bab\s+[IVXLCDM\d]+|BAGIAN\s+\d+|Bagian\s+\d+)/i.test(
    line.trim()
  );
}

function classifyPdfBlockType(
  text: string,
  fontSize: number,
  bodyFontSize: number,
  lineCount: number
): EbookBlockType {
  const trimmed = text.trim();
  if (fontSize >= bodyFontSize * 1.38 && trimmed.length <= 160 && lineCount <= 3) {
    return 'title';
  }
  if (
    (fontSize >= bodyFontSize * 1.14 && trimmed.length <= 160 && lineCount <= 3) ||
    (/^(BAB|BAGIAN|PASAL)\s+[IVXLCDM\d]+/i.test(trimmed) && trimmed.length <= 120)
  ) {
    return 'heading';
  }
  if (
    fontSize >= bodyFontSize * 1.05 &&
    trimmed.length <= 95 &&
    lineCount === 1 &&
    !/[.,;]$/.test(trimmed)
  ) {
    return 'subheading';
  }
  if (isListOrClauseStart(trimmed)) {
    return 'list-item';
  }
  return 'paragraph';
}

/**
 * Extracts exact, verbatim text from a single PDF page and reconstructs
 * paragraphs, headings, and list items purely from spatial coordinates—
 * never rewriting, summarizing, or modifying any wording.
 */
export async function extractPdfPageVerbatim(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number
): Promise<EbookPageData> {
  const page = await pdfDoc.getPage(pageNumber);
  const textContent = await page.getTextContent();

  // Inspect PDF operator list to detect diagrams, illustrations, photos, or scanned pages
  let imageOpCount = 0;
  let formXObjCount = 0;
  let pathOpCount = 0;
  try {
    const opList = await page.getOperatorList();
    const fns = opList?.fnArray || [];
    for (let i = 0; i < fns.length; i++) {
      const fn = fns[i];
      if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject ||
        fn === OPS.paintImageXObjectRepeat ||
        fn === OPS.paintInlineImageXObjectGroup ||
        fn === OPS.paintImageMaskXObjectRepeat
      ) {
        imageOpCount++;
      } else if (fn === OPS.paintFormXObjectBegin) {
        formXObjCount++;
      } else if (
        fn === OPS.constructPath ||
        fn === OPS.stroke ||
        fn === OPS.fill ||
        fn === OPS.eoFill
      ) {
        pathOpCount++;
      }
    }
  } catch {
    // Ignore operator list failures cleanly
  }
  const hasRasterImages = imageOpCount > 0;
  const hasVisualContainers = hasRasterImages || formXObjCount > 0 || pathOpCount >= 35;

  const TEMPLATE_PLACEHOLDER_RE =
    /^\[\s*(?:DOCUMENT\s+TITLE|Document\s+subtitle|DATE|COMPANY\s+NAME|Company\s+address|Abstract|Type\s+text|Type\s+the\s+(?:document\s+)?(?:title|subtitle)|Enter\s+text)\s*\]$/i;

  const rawChunks: RawPdfTextChunk[] = [];
  for (const item of textContent.items) {
    if (!('str' in item)) continue;
    if (TEMPLATE_PLACEHOLDER_RE.test(item.str.trim())) continue;
    const tx = Array.isArray(item.transform) ? item.transform[4] : 0;
    const ty = Array.isArray(item.transform) ? item.transform[5] : 0;
    const scaleA = Array.isArray(item.transform) ? item.transform[0] : 0;
    const scaleB = Array.isArray(item.transform) ? item.transform[1] : 0;
    const derivedHeight =
      Math.hypot(scaleA, scaleB) || (typeof item.height === 'number' && item.height > 0 ? item.height : 12);

    if (item.str.length === 0 && !item.hasEOL) continue;

    rawChunks.push({
      str: item.str,
      x: tx,
      y: ty,
      width: typeof item.width === 'number' ? item.width : 0,
      height: derivedHeight,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  // Group chunks into visual lines by vertical coordinate (Y descending from top to bottom)
  rawChunks.sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 3.5) return dy;
    return a.x - b.x;
  });

  // Remove exact overlapping Canva/Illustrator/Corel drop-shadow duplicate text layers
  const normalizeShadowCheck = (s: string) =>
    s.replace(/[\u2010-\u2015\-–—\s]+/g, '').toLowerCase();

  const chunks: RawPdfTextChunk[] = [];
  for (const chunk of rawChunks) {
    const trimmed = chunk.str.trim();
    if (trimmed.length > 0) {
      const isShadowDup = chunks.slice(-18).some(
        (prev) =>
          (prev.str.trim() === trimmed ||
            (trimmed.length >= 4 && normalizeShadowCheck(prev.str) === normalizeShadowCheck(trimmed))) &&
          Math.abs(prev.x - chunk.x) <= 9.5 &&
          Math.abs(prev.y - chunk.y) <= 9.5
      );
      if (isShadowDup) continue;
    }
    chunks.push(chunk);
  }

  const lineGroups: RawPdfTextChunk[][] = [];
  for (const chunk of chunks) {
    if (chunk.str.trim() === '' && !chunk.hasEOL) continue;
    const lastGroup = lineGroups[lineGroups.length - 1];
    if (!lastGroup) {
      lineGroups.push([chunk]);
      continue;
    }
    const refY = lastGroup[0].y;
    const tolerance = Math.max(3.5, Math.min(lastGroup[0].height, chunk.height) * 0.48);
    if (Math.abs(chunk.y - refY) <= tolerance) {
      lastGroup.push(chunk);
    } else {
      lineGroups.push([chunk]);
    }
  }

  const dedupeAdjacentPhrase = (lineStr: string): string => {
    const trimmed = lineStr.trim();
    if (trimmed.length < 8 || trimmed.length > 160) return trimmed;
    const norm = (s: string) => s.replace(/[\u2010-\u2015\-–—\s]+/g, '').toLowerCase();
    for (let split = Math.floor(trimmed.length * 0.35); split <= Math.ceil(trimmed.length * 0.65); split++) {
      const left = trimmed.slice(0, split).trim();
      const right = trimmed.slice(split).trim();
      if (left.length >= 4 && right.length >= 4 && norm(left) === norm(right)) {
        return left;
      }
    }
    return trimmed;
  };

  const lines: ReconstructedLine[] = [];
  for (const group of lineGroups) {
    group.sort((a, b) => a.x - b.x);
    let lineText = '';
    let prevEndX: number | null = null;
    const fontSizes: number[] = [];

    for (const part of group) {
      const textPart = part.str;
      if (!textPart) continue;
      fontSizes.push(part.height);

      if (lineText.length === 0) {
        lineText = textPart;
        prevEndX = part.x + part.width;
      } else {
        const partNorm = textPart.replace(/[\u2010-\u2015\-–—\s]+/g, '').toLowerCase();
        const lineTailNorm = lineText
          .slice(-Math.max(textPart.length * 2, 24))
          .replace(/[\u2010-\u2015\-–—\s]+/g, '')
          .toLowerCase();

        // Canva / Illustrator shadow-stroke layers often place an overlapping chunk over the exact end of the previous chunk
        const overlapsExistingTail =
          prevEndX !== null &&
          part.x < prevEndX - Math.max(4, part.width * 0.45) &&
          partNorm.length >= 4 &&
          lineTailNorm.endsWith(partNorm);

        if (overlapsExistingTail) {
          continue;
        }

        const isArabicMark = /^[\u064B-\u065F\u0670\u06D6-\u06ED]+$/.test(textPart.trim());
        const avgCharW =
          textPart.length > 0 && part.width > 0
            ? part.width / textPart.length
            : part.height * 0.45;
        const gap = prevEndX !== null ? part.x - prevEndX : 0;
        const isColumnSeparator =
          !isArabicMark &&
          gap > Math.max(part.height * 3.0, 36) &&
          lineText.trim().length > 0 &&
          textPart.trim().length > 0 &&
          !/[|]$/.test(lineText.trim());
        const needsSpace =
          !isArabicMark &&
          !isColumnSeparator &&
          gap > Math.max(1.5, avgCharW * 0.28) &&
          !/\s$/.test(lineText) &&
          !/^\s/.test(textPart);
        lineText += (isColumnSeparator ? ' | ' : needsSpace ? ' ' : '') + textPart;
        prevEndX = Math.max(prevEndX ?? 0, part.x + part.width);
      }
    }

    const cleaned = dedupeAdjacentPhrase(lineText.replace(/\s+/g, ' ').trim());
    if (cleaned.length > 0 && !TEMPLATE_PLACEHOLDER_RE.test(cleaned)) {
      lines.push({
        y: group[0].y,
        x: group[0].x,
        fontSize: median(fontSizes, 12),
        text: cleaned,
      });
    }
  }

  const rawText = lines.map((l) => l.text).join('\n');
  const trimmedLen = rawText.trim().length;
  const nonSpaceChars = rawText.replace(/\s+/g, '');
  const brokenCharMatches = nonSpaceChars.match(/[\uFFFD\uE000-\uF8FF]/g);
  const brokenRatio =
    nonSpaceChars.length > 0 ? (brokenCharMatches ? brokenCharMatches.length : 0) / nonSpaceChars.length : 0;
  const hasBrokenGlyphMap = nonSpaceChars.length >= 10 && brokenRatio >= 0.25;

  const isCoverVisualPage =
    pageNumber === 1 && ((hasVisualContainers && trimmedLen < 420) || trimmedLen < 120);
  const isSparseVisualPage = isCoverVisualPage || (hasVisualContainers && trimmedLen < 90);

  if (trimmedLen < 25 || isSparseVisualPage || hasBrokenGlyphMap) {
    const fallbackBlocks: EbookBlock[] =
      !hasBrokenGlyphMap && trimmedLen > 0
        ? lines.map((l) => ({
            type: 'paragraph' as EbookBlockType,
            text: l.text,
            isRtl: isPredominantlyRtl(l.text),
          }))
        : [];
    return {
      pageNumber,
      blocks: fallbackBlocks,
      rawText: hasBrokenGlyphMap ? '' : rawText,
      isScannedOrVisual: true,
      hasEmbeddedVisual: hasVisualContainers,
    };
  }

  const bodyFontSize = median(
    lines.map((l) => l.fontSize),
    12
  );

  // Compute typical vertical line spacing among body-sized lines
  const stepCandidates: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const dy = lines[i - 1].y - lines[i].y;
    if (dy > 4 && dy < bodyFontSize * 2.4) {
      stepCandidates.push(dy);
    }
  }
  const typicalLineStep = median(stepCandidates, bodyFontSize * 1.42);
  const baseLeftMargin = Math.min(...lines.map((l) => l.x));

  // Merge wrapped lines into coherent blocks verbatim
  const groupedBlocks: {
    lines: string[];
    fontSize: number;
  }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const curr = lines[i];
    const prev = i > 0 ? lines[i - 1] : null;
    const currentGroup = groupedBlocks[groupedBlocks.length - 1];

    if (!prev || !currentGroup) {
      groupedBlocks.push({ lines: [curr.text], fontSize: curr.fontSize });
      continue;
    }

    const dy = prev.y - curr.y;
    const fontChanged = Math.abs(curr.fontSize - prev.fontSize) > Math.max(1.6, bodyFontSize * 0.14);
    const largeVerticalGap = dy > typicalLineStep * 1.42;
    const startsClause = isListOrClauseStart(curr.text);
    const prevLooksLikeHeading =
      prev.fontSize >= bodyFontSize * 1.12 && prev.text.length <= 120;
    const indentedNewPara =
      curr.x - baseLeftMargin > bodyFontSize * 1.2 &&
      /[.!?:"”»]$/.test(prev.text);

    if (
      fontChanged ||
      largeVerticalGap ||
      startsClause ||
      prevLooksLikeHeading ||
      indentedNewPara
    ) {
      groupedBlocks.push({ lines: [curr.text], fontSize: curr.fontSize });
    } else {
      currentGroup.lines.push(curr.text);
    }
  }

  const blocks: EbookBlock[] = groupedBlocks.map((gb) => {
    // Join wrapped lines verbatim without altering words; handle trailing hyphen cleanly if split across line
    let combined = '';
    for (const ln of gb.lines) {
      if (!combined) {
        combined = ln;
      } else if (combined.endsWith('-') && !combined.endsWith(' -') && /^[a-z]/i.test(ln)) {
        combined = combined.slice(0, -1) + ln;
      } else {
        combined += ' ' + ln;
      }
    }

    const type = classifyPdfBlockType(
      combined,
      gb.fontSize,
      bodyFontSize,
      gb.lines.length
    );

    return {
      type,
      text: combined,
      isRtl: isPredominantlyRtl(combined),
    };
  });

  return {
    pageNumber,
    blocks,
    rawText,
    isScannedOrVisual: false,
    hasEmbeddedVisual: hasRasterImages,
  };
}

/**
 * Automatically builds a clickable Daftar Bab index for PDFs lacking full PDF outline bookmarks
 * by scanning front-matter Daftar Isi pages and structural BAB / Hand-Out headings.
 */
export async function extractPdfChaptersFromPages(
  pdfDoc: pdfjsLib.PDFDocumentProxy
): Promise<{ title: string; pageNumber: number }[]> {
  const numPages = pdfDoc.numPages;
  if (numPages <= 1) return [];

  const scanLimit = Math.min(34, numPages);
  const frontPages: EbookPageData[] = [];
  for (let p = 1; p <= scanLimit; p++) {
    try {
      const data = await extractPdfPageVerbatim(pdfDoc, p);
      frontPages.push(data);
    } catch {
      // Skip unreadable front page
    }
  }

  // 1. Parse printed Daftar Isi entries (lines with dot-leaders or " | pageNum" ending in page number)
  const tocEntries: { title: string; printedPage: number; tocPdfPage: number }[] = [];
  let seenTocHeader = false;
  let tocStartPage = 0;

  for (const pg of frontPages) {
    const upperRaw = pg.rawText.toUpperCase();
    const hasTocHeader =
      upperRaw.includes('DAFTAR ISI') || upperRaw.includes('TABLE OF CONTENTS');
    if (hasTocHeader) {
      seenTocHeader = true;
      if (tocStartPage === 0) tocStartPage = pg.pageNumber;
    }
    const isTocPage =
      hasTocHeader ||
      (seenTocHeader && pg.pageNumber <= tocStartPage + 5);
    if (!isTocPage) continue;

    const lines = pg.rawText.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.length < 5) continue;
      if (/^(DAFTAR ISI|TABLE OF CONTENTS|HALAMAN|BAB\s+JUDUL)$/i.test(line)) continue;

      const match = line.match(
        /^(.+?)\s*(?:[.\u2026_]{2,}|\s*\|\s*|\s{2,})(?:[.\u2026\s|]*?)([0-9]{1,4})\s*$/
      );
      if (!match) continue;
      const title = match[1]
        .replace(/[.\u2026_\s|]+$/g, '')
        .replace(/^\d+\.\s+(?=Hand-?Out)/i, '')
        .trim();
      const printedPage = parseInt(match[2], 10);
      if (
        title.length >= 3 &&
        title.length <= 135 &&
        Number.isFinite(printedPage) &&
        printedPage >= 1 &&
        printedPage <= numPages &&
        !/^\d+$/.test(title)
      ) {
        tocEntries.push({ title, printedPage, tocPdfPage: pg.pageNumber });
      }
    }
  }

  if (tocEntries.length >= 4) {
    // Detect PDF page offset by finding where the earliest body chapter actually begins
    let pageOffset = 0;
    const lastTocPdfPage = Math.max(...tocEntries.map((t) => t.tocPdfPage));
    const firstNumeric = tocEntries.find((t) => t.printedPage >= 1 && t.printedPage <= 15);
    if (firstNumeric) {
      const probeTitle = firstNumeric.title
        .replace(/^(BAB|BAGIAN|HAND-?OUT|MODUL)\s+[IVXLCDM\d.:-]+\s*/i, '')
        .trim()
        .slice(0, 26)
        .toLowerCase();
      const checkStart = Math.max(lastTocPdfPage + 1, firstNumeric.printedPage);
      const checkEnd = Math.min(numPages, checkStart + 18);
      for (let p = checkStart; p <= checkEnd; p++) {
        try {
          const data = frontPages.find((f) => f.pageNumber === p) || (await extractPdfPageVerbatim(pdfDoc, p));
          if (probeTitle.length >= 6 && data.rawText.toLowerCase().includes(probeTitle)) {
            pageOffset = p - firstNumeric.printedPage;
            break;
          }
        } catch {
          // Ignore probe error
        }
      }
    }

    const deduped: { title: string; pageNumber: number }[] = [];
    const seen = new Set<string>();
    for (const entry of tocEntries) {
      const resolvedPage = Math.max(1, Math.min(numPages, entry.printedPage + pageOffset));
      const key = `${entry.title.toLowerCase()}::${resolvedPage}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push({ title: entry.title, pageNumber: resolvedPage });
      }
    }
    return deduped.slice(0, 65);
  }

  // 2. Fallback: extract prominent chapter/section headings from front pages
  const headingChapters: { title: string; pageNumber: number }[] = [];
  for (const pg of frontPages) {
    const match = pg.blocks.find(
      (b) =>
        (b.type === 'title' || b.type === 'heading') &&
        /^(BAB|BAGIAN|HAND-?OUT|MATERI|MODUL|KATA PENGANTAR|PENDAHULUAN|DAFTAR ISI|PENUTUP)/i.test(
          b.text.trim()
        )
    );
    if (match) {
      headingChapters.push({
        title: match.text.trim().slice(0, 100),
        pageNumber: pg.pageNumber,
      });
    }
  }
  return headingChapters;
}

function paginateBlocks(
  allUnits: { block: EbookBlock; chapterBreak?: string }[],
  maxCharsPerPage = 1450,
  maxBlocksPerPage = 16
): { pages: EbookPageData[]; chapters: { title: string; pageNumber: number }[] } {
  const pages: EbookPageData[] = [];
  const chapters: { title: string; pageNumber: number }[] = [];

  let currentBlocks: EbookBlock[] = [];
  let currentChars = 0;
  let currentChapter: string | undefined;

  const flushPage = () => {
    if (currentBlocks.length === 0) return;
    const pageNumber = pages.length + 1;
    pages.push({
      pageNumber,
      chapterTitle: currentChapter,
      blocks: currentBlocks,
      rawText: currentBlocks.map((b) => b.text).join('\n\n'),
      isScannedOrVisual: false,
    });
    currentBlocks = [];
    currentChars = 0;
  };

  for (const unit of allUnits) {
    if (unit.chapterBreak) {
      if (currentBlocks.length > 0) {
        flushPage();
      }
      currentChapter = unit.chapterBreak;
      chapters.push({
        title: unit.chapterBreak,
        pageNumber: pages.length + 1,
      });
    }

    const blockLen = unit.block.text.length;
    if (
      currentBlocks.length > 0 &&
      (currentChars + blockLen > maxCharsPerPage || currentBlocks.length >= maxBlocksPerPage)
    ) {
      flushPage();
    }

    currentBlocks.push(unit.block);
    currentChars += blockLen;
  }

  flushPage();

  if (pages.length === 0) {
    pages.push({
      pageNumber: 1,
      blocks: [{ type: 'paragraph', text: '(Dokumen kosong atau tidak berisi teks yang dapat dibaca.)' }],
      rawText: '',
    });
  }

  return { pages, chapters };
}

function resolveZipPath(baseFilePath: string, relativeHref: string): string {
  const cleanHref = relativeHref.split('#')[0];
  const baseDir = baseFilePath.includes('/')
    ? baseFilePath.slice(0, baseFilePath.lastIndexOf('/') + 1)
    : '';
  const combined = baseDir + cleanHref;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') {
      resolved.pop();
    } else {
      resolved.push(p);
    }
  }
  return decodeURIComponent(resolved.join('/'));
}

function extractBlocksFromHtmlDocument(htmlString: string): EbookBlock[] {
  const parser = new DOMParser();
  let doc = parser.parseFromString(htmlString, 'application/xhtml+xml');
  if (doc.querySelector('parsererror') || !doc.body) {
    doc = parser.parseFromString(htmlString, 'text/html');
  }
  const root = doc.body || doc.documentElement;
  if (!root) return [];

  const blocks: EbookBlock[] = [];
  const blockTags = new Set([
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'P',
    'LI',
    'BLOCKQUOTE',
    'PRE',
  ]);

  const walk = (node: Element) => {
    const tag = node.tagName?.toUpperCase() || '';
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NAV') return;

    if (blockTags.has(tag)) {
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) {
        let type: EbookBlockType = 'paragraph';
        if (tag === 'H1') type = 'title';
        else if (tag === 'H2' || tag === 'H3') type = 'heading';
        else if (tag === 'H4' || tag === 'H5' || tag === 'H6') type = 'subheading';
        else if (tag === 'LI') type = 'list-item';
        else if (tag === 'BLOCKQUOTE') type = 'quote';

        blocks.push({
          type,
          text,
          isRtl: isPredominantlyRtl(text),
        });
      }
      return;
    }

    const childElements = Array.from(node.children);
    if (childElements.length === 0) {
      const leafText = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (leafText) {
        blocks.push({
          type: 'paragraph',
          text: leafText,
          isRtl: isPredominantlyRtl(leafText),
        });
      }
      return;
    }

    for (const child of childElements) {
      walk(child);
    }
  };

  walk(root);
  return blocks;
}

/**
 * Extracts exact verbatim content from an EPUB archive without rewriting.
 */
export async function extractVerbatimEpub(bytes: Uint8Array): Promise<ExtractedEbookResult> {
  const zip = await JSZip.loadAsync(bytes);
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new Error('Berkas EPUB tidak valid (META-INF/container.xml tidak ditemukan).');
  }

  const containerXml = await containerFile.async('string');
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const rootfileEl = containerDoc.querySelector('rootfile');
  const opfPath = rootfileEl?.getAttribute('full-path');
  if (!opfPath) {
    throw new Error('Lokasi OPF pada berkas EPUB tidak ditemukan.');
  }

  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new Error(`Berkas OPF (${opfPath}) tidak ditemukan di dalam arsip EPUB.`);
  }
  const opfXml = await opfFile.async('string');
  const opfDoc = parser.parseFromString(opfXml, 'application/xml');

  const manifestMap = new Map<string, { href: string; mediaType: string }>();
  opfDoc.querySelectorAll('manifest > item, item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') || '';
    if (id && href) {
      manifestMap.set(id, { href, mediaType });
    }
  });

  const spineIds: string[] = [];
  opfDoc.querySelectorAll('spine > itemref, itemref').forEach((ref) => {
    const idref = ref.getAttribute('idref');
    if (idref) spineIds.push(idref);
  });

  const allUnits: { block: EbookBlock; chapterBreak?: string }[] = [];

  for (const idref of spineIds) {
    const manifestItem = manifestMap.get(idref);
    if (!manifestItem) continue;
    const itemPath = resolveZipPath(opfPath, manifestItem.href);
    const entry = zip.file(itemPath) || zip.file(decodeURIComponent(itemPath));
    if (!entry) continue;

    const xhtml = await entry.async('string');
    const blocks = extractBlocksFromHtmlDocument(xhtml);
    if (blocks.length === 0) continue;

    const firstHeading = blocks.find(
      (b) => b.type === 'title' || b.type === 'heading' || b.type === 'subheading'
    );
    const chapterLabel = firstHeading ? firstHeading.text : undefined;

    blocks.forEach((block, idx) => {
      allUnits.push({
        block,
        chapterBreak: idx === 0 && chapterLabel ? chapterLabel : undefined,
      });
    });
  }

  const { pages, chapters } = paginateBlocks(allUnits);
  return {
    pages,
    chapters,
    formatSource: 'EPUB',
  };
}

function extractDocxParagraphText(pEl: Element): { text: string; hasPageBreak: boolean } {
  const parts: string[] = [];
  let hasPageBreak = false;

  const walkRunContent = (node: Element) => {
    const name = node.localName;
    if (name === 'txbxContent' || name === 'p') {
      // Nested textboxes will be processed separately so nothing is duplicated
      return;
    }
    if (name === 't') {
      parts.push(node.textContent || '');
      return;
    }
    if (name === 'tab') {
      parts.push(' ');
      return;
    }
    if (name === 'br') {
      const brType = node.getAttribute('w:type') || node.getAttribute('type') || '';
      if (brType.toLowerCase() === 'page') {
        hasPageBreak = true;
      } else {
        parts.push('\n');
      }
      return;
    }
    if (name === 'lastRenderedPageBreak') {
      hasPageBreak = true;
      return;
    }
    if (name === 'cr') {
      parts.push('\n');
      return;
    }
    for (let i = 0; i < node.children.length; i++) {
      walkRunContent(node.children[i]);
    }
  };

  for (let i = 0; i < pEl.children.length; i++) {
    const child = pEl.children[i];
    if (child.localName === 'pPr') continue;
    walkRunContent(child);
  }

  return {
    text: parts.join('').replace(/[ \t]+/g, ' ').trim(),
    hasPageBreak,
  };
}

/**
 * Extracts exact verbatim paragraphs, tables, & headings from a DOCX archive.
 */
export async function extractVerbatimDocx(bytes: Uint8Array): Promise<ExtractedEbookResult> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Berkas DOCX tidak valid (word/document.xml tidak ditemukan).');
  }

  const xmlStr = await docFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');

  const bodyEl =
    Array.from(xmlDoc.getElementsByTagName('*')).find((el) => el.localName === 'body') ||
    xmlDoc.documentElement;

  const allUnits: {
    block: EbookBlock;
    chapterBreak?: string;
    breakBefore?: boolean;
    breakAfter?: boolean;
  }[] = [];

  const pushParagraph = (pEl: Element) => {
    let styleVal = '';
    let isListItem = false;
    let hasPageBreakBefore = false;
    let hasSectionBreakAfter = false;

    const pPr = Array.from(pEl.children).find((c) => c.localName === 'pPr');
    if (pPr) {
      const pStyle = Array.from(pPr.children).find((c) => c.localName === 'pStyle');
      styleVal = pStyle?.getAttribute('w:val') || pStyle?.getAttribute('val') || '';
      isListItem = Array.from(pPr.children).some((c) => c.localName === 'numPr');
      const pbBefore = Array.from(pPr.children).find((c) => c.localName === 'pageBreakBefore');
      if (pbBefore) {
        const val = (pbBefore.getAttribute('w:val') || pbBefore.getAttribute('val') || 'true').toLowerCase();
        if (val !== '0' && val !== 'false') {
          hasPageBreakBefore = true;
        }
      }
      const sectPr = Array.from(pPr.children).find((c) => c.localName === 'sectPr');
      if (sectPr) {
        const sectTypeEl = Array.from(sectPr.children).find((c) => c.localName === 'type');
        const sectType = (sectTypeEl?.getAttribute('w:val') || sectTypeEl?.getAttribute('val') || '').toLowerCase();
        if (sectType !== 'continuous') {
          hasSectionBreakAfter = true;
        }
      }
    }

    const { text: raw, hasPageBreak } = extractDocxParagraphText(pEl);
    if (raw) {
      let type: EbookBlockType = 'paragraph';
      const styleLower = styleVal.toLowerCase();
      if (styleLower.includes('title')) {
        type = 'title';
      } else if (
        styleLower.includes('heading1') ||
        styleLower === 'heading 1' ||
        styleLower === 'bab' ||
        /^(BAB|BAGIAN)\s+[IVXLCDM\d]+/i.test(raw) ||
        /^(KATA PENGANTAR|DAFTAR ISI|PENDAHULUAN|PENUTUP|LAMPIRAN)$/i.test(raw)
      ) {
        type = 'heading';
      } else if (styleLower.includes('heading') || styleLower.includes('toc')) {
        type = 'subheading';
      } else if (isListItem || isListOrClauseStart(raw)) {
        type = 'list-item';
      }

      const isChapterHeader = (type === 'title' || type === 'heading') && raw.length <= 140;

      allUnits.push({
        block: {
          type,
          text: raw,
          isRtl: isPredominantlyRtl(raw),
        },
        chapterBreak: isChapterHeader ? raw : undefined,
        breakBefore: hasPageBreak || hasPageBreakBefore,
        breakAfter: hasSectionBreakAfter,
      });
    } else if (hasPageBreak || hasPageBreakBefore || hasSectionBreakAfter) {
      if (allUnits.length > 0) {
        allUnits[allUnits.length - 1].breakAfter = true;
      }
    }

    // Extract any nested textbox paragraphs in order without double-reading them
    const txbxes = Array.from(pEl.getElementsByTagName('*')).filter(
      (el) => el.localName === 'txbxContent'
    );
    for (const box of txbxes) {
      const innerParagraphs = Array.from(box.children).filter((c) => c.localName === 'p');
      for (const ip of innerParagraphs) {
        pushParagraph(ip);
      }
    }
  };

  const pushTable = (tblEl: Element) => {
    const rows = Array.from(tblEl.children).filter((c) => c.localName === 'tr');
    for (const row of rows) {
      const cells = Array.from(row.children).filter((c) => c.localName === 'tc');
      const cellTexts: string[] = [];
      for (const cell of cells) {
        const cellParas = Array.from(cell.children).filter((c) => c.localName === 'p');
        const cellLines = cellParas
          .map((cp) => extractDocxParagraphText(cp).text)
          .filter(Boolean);
        if (cellLines.length > 0) {
          cellTexts.push(cellLines.join(' · '));
        }
      }
      const line = cellTexts.join(' | ').trim();
      if (line) {
        allUnits.push({
          block: {
            type: 'list-item',
            text: line,
            isRtl: isPredominantlyRtl(line),
          },
        });
      }
    }
  };

  // Recursively walk body containers (<w:sdt>, <w:sdtContent>, <w:customXml>, <mc:AlternateContent>, etc.)
  // so Daftar Isi (<w:sdt>) and wrapped sections are never omitted.
  const walkDocxBodyElement = (el: Element) => {
    const name = el.localName;
    if (name === 'p') {
      pushParagraph(el);
      return;
    }
    if (name === 'tbl') {
      pushTable(el);
      return;
    }
    if (name === 'sdt') {
      const sdtContent = Array.from(el.children).find((c) => c.localName === 'sdtContent');
      if (sdtContent) {
        walkDocxBodyElement(sdtContent);
      }
      return;
    }
    if (name === 'AlternateContent') {
      const choice = Array.from(el.children).find((c) => c.localName === 'Choice');
      const fallback = Array.from(el.children).find((c) => c.localName === 'Fallback');
      if (choice) walkDocxBodyElement(choice);
      else if (fallback) walkDocxBodyElement(fallback);
      return;
    }
    if (
      name === 'body' ||
      name === 'sdtContent' ||
      name === 'customXml' ||
      name === 'smartTag' ||
      name === 'Choice' ||
      name === 'Fallback'
    ) {
      for (let i = 0; i < el.children.length; i++) {
        walkDocxBodyElement(el.children[i]);
      }
    }
  };

  walkDocxBodyElement(bodyEl);

  // Respect explicit page & section breaks when present (matching original Word pagination 1:1)
  const explicitBreakCount = allUnits.filter((u) => u.breakBefore || u.breakAfter).length;
  if (explicitBreakCount >= 2) {
    const pages: EbookPageData[] = [];
    const chapters: { title: string; pageNumber: number }[] = [];
    let currentBlocks: EbookBlock[] = [];
    let currentChapter: string | undefined;

    const flush = () => {
      if (currentBlocks.length === 0) return;
      pages.push({
        pageNumber: pages.length + 1,
        chapterTitle: currentChapter,
        blocks: currentBlocks,
        rawText: currentBlocks.map((b) => b.text).join('\n\n'),
        isScannedOrVisual: false,
      });
      currentBlocks = [];
    };

    for (const unit of allUnits) {
      if (unit.breakBefore && currentBlocks.length > 0) {
        flush();
      }
      if (unit.chapterBreak) {
        currentChapter = unit.chapterBreak;
        chapters.push({
          title: unit.chapterBreak,
          pageNumber: pages.length + 1,
        });
      }
      currentBlocks.push(unit.block);
      if (unit.breakAfter && currentBlocks.length > 0) {
        flush();
      }
    }
    flush();

    return {
      pages:
        pages.length > 0
          ? pages
          : [{ pageNumber: 1, blocks: [{ type: 'paragraph', text: '(Dokumen DOCX kosong.)' }], rawText: '' }],
      chapters,
      formatSource: 'DOCX',
    };
  }

  const { pages, chapters } = paginateBlocks(allUnits, 1750, 22);
  return {
    pages,
    chapters,
    formatSource: 'DOCX',
  };
}

/**
 * Extracts exact verbatim slide-by-slide content from a PowerPoint PPTX archive (1 slide = 1 page).
 */
export async function extractVerbatimPptx(bytes: Uint8Array): Promise<ExtractedEbookResult> {
  const zip = await JSZip.loadAsync(bytes);
  const slideEntries = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });

  if (slideEntries.length === 0) {
    throw new Error('Berkas PPTX tidak memuat slide yang dapat dibaca.');
  }

  const parser = new DOMParser();
  const pages: EbookPageData[] = [];
  const chapters: { title: string; pageNumber: number }[] = [];

  for (let i = 0; i < slideEntries.length; i++) {
    const slideFile = zip.file(slideEntries[i]);
    if (!slideFile) continue;

    const xmlStr = await slideFile.async('string');
    const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
    const pageNumber = i + 1;
    const blocks: EbookBlock[] = [];
    let slideTitle: string | undefined;

    const shapes = Array.from(xmlDoc.getElementsByTagName('*')).filter(
      (el) => el.localName === 'sp' || el.localName === 'tbl'
    );

    for (const shape of shapes) {
      if (shape.localName === 'tbl') {
        const rows = Array.from(shape.children).filter((c) => c.localName === 'tr');
        for (const row of rows) {
          const cells = Array.from(row.children).filter((c) => c.localName === 'tc');
          const cellStrings = cells
            .map((cell) => {
              const runs = Array.from(cell.getElementsByTagName('*'))
                .filter((n) => n.localName === 't')
                .map((n) => n.textContent || '');
              return runs.join('').replace(/\s+/g, ' ').trim();
            })
            .filter(Boolean);
          if (cellStrings.length > 0) {
            const line = cellStrings.join(' | ');
            blocks.push({
              type: 'list-item',
              text: line,
              isRtl: isPredominantlyRtl(line),
            });
          }
        }
        continue;
      }

      // Check placeholder type (title / ctrTitle / subTitle)
      const phEl = Array.from(shape.getElementsByTagName('*')).find(
        (el) => el.localName === 'ph'
      );
      const phType = (phEl?.getAttribute('type') || '').toLowerCase();
      const isTitleShape = phType === 'title' || phType === 'ctrtitle';
      const isSubtitleShape = phType === 'subtitle';

      const paragraphs = Array.from(shape.getElementsByTagName('*')).filter(
        (el) => el.localName === 'p'
      );
      for (const pEl of paragraphs) {
        const tNodes = Array.from(pEl.getElementsByTagName('*')).filter(
          (el) => el.localName === 't' || el.localName === 'br'
        );
        const raw = tNodes
          .map((n) => (n.localName === 'br' ? ' ' : n.textContent || ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        if (!raw) continue;

        let type: EbookBlockType = 'paragraph';
        if (isTitleShape) {
          type = 'title';
          if (!slideTitle) slideTitle = raw;
        } else if (isSubtitleShape) {
          type = 'subheading';
        } else if (blocks.length === 0 && raw.length <= 100) {
          type = 'heading';
          if (!slideTitle) slideTitle = raw;
        } else if (isListOrClauseStart(raw)) {
          type = 'list-item';
        }

        blocks.push({
          type,
          text: raw,
          isRtl: isPredominantlyRtl(raw),
        });
      }
    }

    if (blocks.length === 0) {
      blocks.push({
        type: 'paragraph',
        text: `(Slide ${pageNumber} — Slide visual tanpa teks XML)`,
      });
    }

    chapters.push({
      title: slideTitle || `Slide ${pageNumber}`,
      pageNumber,
    });

    pages.push({
      pageNumber,
      chapterTitle: slideTitle || `Slide ${pageNumber}`,
      blocks,
      rawText: blocks.map((b) => b.text).join('\n'),
      isScannedOrVisual: false,
    });
  }

  return {
    pages,
    chapters,
    formatSource: 'PPTX',
  };
}

/**
 * Extracts exact verbatim lines/paragraphs from plain text or markdown files.
 */
export function extractVerbatimText(bytes: Uint8Array): ExtractedEbookResult {
  const raw = new TextDecoder('utf-8').decode(bytes).replace(/\r\n/g, '\n');
  const rawParagraphs = raw.split(/\n\s*\n/);
  const allUnits: { block: EbookBlock; chapterBreak?: string }[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.replace(/[ \t]{2,}/g, ' ').trim();
    if (!trimmed) continue;

    let type: EbookBlockType = 'paragraph';
    let displayText = trimmed;
    let chapterBreak: string | undefined;

    if (/^#\s+/.test(trimmed)) {
      type = 'title';
      displayText = trimmed.replace(/^#\s+/, '').trim();
      chapterBreak = displayText;
    } else if (/^##\s+/.test(trimmed)) {
      type = 'heading';
      displayText = trimmed.replace(/^##\s+/, '').trim();
      chapterBreak = displayText;
    } else if (/^###+\s+/.test(trimmed)) {
      type = 'subheading';
      displayText = trimmed.replace(/^###+\s+/, '').trim();
    } else if (/^(BAB|BAGIAN)\s+[IVXLCDM\d]+/i.test(trimmed) && trimmed.length <= 120) {
      type = 'heading';
      chapterBreak = trimmed;
    } else if (isListOrClauseStart(trimmed)) {
      type = 'list-item';
    }

    allUnits.push({
      block: {
        type,
        text: displayText,
        isRtl: isPredominantlyRtl(displayText),
      },
      chapterBreak,
    });
  }

  const { pages, chapters } = paginateBlocks(allUnits);
  return {
    pages,
    chapters,
    formatSource: 'TXT',
  };
}

/**
 * Checks whether an OCR derivative string contains enough legible words
 * (Latin or Arabic) to render cleanly in Mushaf E-Book text mode.
 */
export function hasReadableOcrContent(ocrText: string): boolean {
  if (!ocrText) return false;
  const readableChars = ocrText.match(/[A-Za-z0-9\u0600-\u06FF]/g);
  return Boolean(readableChars && readableChars.length >= 24);
}

/**
 * Converts verbatim page OCR text (from Archive.org _djvu.txt) into structured
 * paragraphs, headings, and list items without altering the source wording.
 */
export function parseOcrTextToBlocks(ocrText: string): EbookBlock[] {
  const cleaned = ocrText
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!cleaned) return [];

  const rawSections = cleaned.split(/\n\s*\n/);
  const blocks: EbookBlock[] = [];

  for (const section of rawSections) {
    const lines = section
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length > 0 && !/^[\W_]{1,2}$/.test(l));
    if (lines.length === 0) continue;

    // Re-wrap broken OCR line-end hyphenations & hard wraps cleanly into paragraphs
    const merged = lines
      .reduce((acc, line) => {
        if (!acc) return line;
        if (isListOrClauseStart(line)) {
          return `${acc}\n${line}`;
        }
        if (acc.endsWith('-') && /^[a-zA-Z]/.test(line)) {
          return acc.slice(0, -1) + line;
        }
        return `${acc} ${line}`;
      }, '')
      .split('\n');

    for (const para of merged) {
      const text = para.trim();
      if (!text) continue;
      const isHeading =
        (/^(BAB|BAGIAN|PASAL|FASAL|FASHL)\s+[IVXLCDM\d]+/i.test(text) && text.length <= 120) ||
        (lines.length === 1 && text.length <= 75 && text === text.toUpperCase() && /[A-Z]{3}/.test(text));
      const type: EbookBlockType = isHeading
        ? 'heading'
        : isListOrClauseStart(text)
        ? 'list-item'
        : 'paragraph';

      blocks.push({
        type,
        text,
        isRtl: isPredominantlyRtl(text),
      });
    }
  }

  return blocks;
}
