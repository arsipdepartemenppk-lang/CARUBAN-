import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import {
  MessageSquareText,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  List,
  Loader2,
  Minus,
  Plus,
  Search,
  BookOpen,
  FileText,
  Columns2,
  Square,
  X,
  RefreshCw,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import { safeLocalStorage } from '../utils/safeStorage';
import type { DigitalBook } from '../data/perpustakaanData';
import type { EbookSourceFormat } from '../services/googleDriveLibrary';
import {
  extractPdfChaptersFromPages,
  extractPdfPageVerbatim,
  extractVerbatimDocx,
  extractVerbatimEpub,
  extractVerbatimPptx,
  extractVerbatimText,
  hasReadableOcrContent,
  parseOcrTextToBlocks,
  type EbookBlock,
  type EbookPageData,
} from '../utils/ebookExtractor';
import { triggerBlobDownload } from '../utils/safeDownload';
import {
  extractArchiveId,
  fetchArchiveOcrPage,
  fetchPdfBytesValidated,
  hasPdfMagicHeader,
  probeSameOriginPdfEndpoint,
  resolveArchiveCorsPdfUrls,
} from '../utils/archivePdfLoader';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface PdfBookReaderProps {
  book: DigitalBook;
  onClose: () => void;
  onAskAI: (prompt: string) => void;
  loadPdfData?: () => Promise<Uint8Array>;
  loadBookPayload?: () => Promise<{ bytes: Uint8Array; format: EbookSourceFormat }>;
  onDownload?: () => Promise<void>;
}

type ReaderFormatMode = 'mushaf' | 'original';
type PaperTheme = 'clean' | 'mushaf' | 'sepia' | 'night';

interface PdfCanvasPageProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  targetHeight: number;
  zoomScale?: number;
  side?: 'left' | 'right' | 'single';
  fitResponsive?: boolean;
}

const PdfCanvasPage: React.FC<PdfCanvasPageProps> = ({
  pdfDoc,
  pageNumber,
  targetWidth,
  targetHeight,
  zoomScale = 1,
  side = 'single',
  fitResponsive = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.RenderTask | null = null;

    const renderPage = async () => {
      if (!canvasRef.current || targetWidth <= 0 || targetHeight <= 0) return;
      setRendering(true);

      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const scaleX = targetWidth / baseViewport.width;
        const scaleY = targetHeight / baseViewport.height;
        const fitScale = Math.max(0.25, Math.min(scaleX, scaleY));
        const cssScale = fitScale * (fitResponsive ? 1 : zoomScale);

        const maxDpr = zoomScale > 1.5 ? 1.75 : 2.25;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const cssViewport = page.getViewport({ scale: cssScale });
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        if (fitResponsive) {
          canvas.style.width = '100%';
          canvas.style.maxWidth = `${Math.floor(cssViewport.width)}px`;
          canvas.style.height = 'auto';
          canvas.style.aspectRatio = `${renderViewport.width} / ${renderViewport.height}`;
        } else {
          canvas.style.width = `${Math.floor(cssViewport.width)}px`;
          canvas.style.height = `${Math.floor(cssViewport.height)}px`;
          canvas.style.maxWidth = zoomScale > 1 ? 'none' : '100%';
          canvas.style.aspectRatio = `${renderViewport.width} / ${renderViewport.height}`;
        }

        activeTask = page.render({
          canvas,
          viewport: renderViewport,
        });

        await activeTask.promise;
        if (!cancelled) {
          setRendering(false);
        }
      } catch (err: unknown) {
        if (!cancelled && (err as { name?: string })?.name !== 'RenderingCancelledException') {
          setRendering(false);
        }
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (activeTask) {
        try {
          activeTask.cancel();
        } catch {
          // Ignore cancellation cleanup
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, targetHeight, zoomScale, fitResponsive]);

  return (
    <div
      className={cn(
        'relative bg-white select-none flex items-center justify-center',
        fitResponsive ? 'w-full max-w-full' : zoomScale > 1 ? 'shrink-0' : 'shrink-0 max-w-full',
        side === 'left' && 'shadow-[inset_-18px_0_28px_-14px_rgba(0,0,0,0.18)]',
        side === 'right' && 'shadow-[inset_18px_0_28px_-14px_rgba(0,0,0,0.18)]'
      )}
    >
      <canvas
        ref={canvasRef}
        className={cn('block bg-white', zoomScale <= 1 || fitResponsive ? 'max-w-full' : '')}
      />

      {side === 'left' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-black/[0.14] via-black/[0.04] to-transparent"
        />
      )}
      {side === 'right' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-black/[0.14] via-black/[0.04] to-transparent"
        />
      )}

      {rendering && (
        <div className="absolute inset-0 bg-zinc-100/80 flex items-center justify-center min-h-[220px]">
          <Loader2 size={18} className="animate-spin text-zinc-500" />
        </div>
      )}
    </div>
  );
};

function highlightSearchText(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean || clean.length < 2) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark key={idx} className="bg-amber-300/70 text-stone-950 rounded px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

const THEME_STYLES: Record<
  PaperTheme,
  {
    outerBg: string;
    outerBorder: string;
    innerBg: string;
    innerBorder: string;
    text: string;
    muted: string;
    accentText: string;
    kopBorder: string;
    ornament: string;
    filigreeColor: string;
  }
> = {
  clean: {
    outerBg: 'bg-white',
    outerBorder: 'border-slate-200',
    innerBg: 'bg-white',
    innerBorder: 'border-transparent',
    text: 'text-slate-900',
    muted: 'text-slate-500',
    accentText: 'text-emerald-700',
    kopBorder: 'border-slate-200',
    ornament: 'text-slate-300',
    filigreeColor: '',
  },
  mushaf: {
    outerBg: 'bg-[#FFFDF7]',
    outerBorder: 'border-[#C29D59]/75',
    innerBg: 'bg-[#FFFEFC]',
    innerBorder: 'border-[#1E6247]/60',
    text: 'text-[#1C1917]',
    muted: 'text-[#57534E]',
    accentText: 'text-[#1E6247]',
    kopBorder: 'border-[#D4AF37]/45',
    ornament: 'text-[#C29D59]',
    filigreeColor: 'bg-[radial-gradient(#1E6247_1px,transparent_1px)]',
  },
  sepia: {
    outerBg: 'bg-[#F3E9D2]',
    outerBorder: 'border-[#B48A5A]/70',
    innerBg: 'bg-[#FAF3E3]',
    innerBorder: 'border-[#78350F]/30',
    text: 'text-[#2C2014]',
    muted: 'text-[#6B543E]',
    accentText: 'text-[#78350F]',
    kopBorder: 'border-[#B48A5A]/45',
    ornament: 'text-[#9A6B38]',
    filigreeColor: '',
  },
  night: {
    outerBg: 'bg-[#121417]',
    outerBorder: 'border-zinc-800',
    innerBg: 'bg-[#181B20]',
    innerBorder: 'border-zinc-800/80',
    text: 'text-zinc-100',
    muted: 'text-zinc-400',
    accentText: 'text-emerald-400',
    kopBorder: 'border-zinc-700/70',
    ornament: 'text-amber-400/70',
    filigreeColor: '',
  },
};

interface OcrPageCacheEntry {
  blocks: EbookBlock[];
  rawText: string;
  checked: boolean;
}

interface MushafPageSheetProps {
  book: DigitalBook;
  pageNumber: number;
  numPages: number;
  pageData: EbookPageData | undefined;
  ocrData?: OcrPageCacheEntry;
  loadingPage: boolean;
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  fontSize: number;
  paperTheme: PaperTheme;
  formatLabel: string;
  searchQuery: string;
  isSpreadSide?: 'left' | 'right' | 'single';
  preferScan?: boolean;
  onToggleScanView?: (pageNum: number) => void;
  onSwitchToOriginal?: (pageNum: number) => void;
}

const MushafPageSheet: React.FC<MushafPageSheetProps> = ({
  book,
  pageNumber,
  numPages,
  pageData,
  ocrData,
  loadingPage,
  pdfDoc,
  fontSize,
  paperTheme,
  formatLabel,
  searchQuery,
  isSpreadSide = 'single',
  preferScan,
  onToggleScanView,
  onSwitchToOriginal,
}) => {
  const theme = THEME_STYLES[paperTheme];
  const isFirstPage = pageNumber === 1;
  const hasOcrText = Boolean(ocrData && ocrData.blocks.length > 0);
  const showScanView = isFirstPage ? preferScan !== false : Boolean(preferScan);

  const renderBlock = (block: EbookBlock, idx: number) => {
    const content = highlightSearchText(block.text, searchQuery);
    const rtlProps = block.isRtl
      ? {
          dir: 'rtl' as const,
          className: 'font-[family-name:var(--font-arabic-book)] text-right leading-[1.95]',
        }
      : {};

    switch (block.type) {
      case 'title':
        return (
          <h2
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'font-bold tracking-tight text-center mb-4 text-balance min-w-0 break-words [overflow-wrap:anywhere]',
              theme.accentText,
              rtlProps.className
            )}
            style={{ fontSize: `${Math.round(fontSize * 1.38)}px`, lineHeight: 1.38 }}
          >
            {content}
          </h2>
        );
      case 'heading':
        return (
          <h3
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'font-bold tracking-tight mt-5 mb-2.5 pt-2.5 border-t border-current/10 first:mt-0 first:pt-0 first:border-t-0 min-w-0 break-words [overflow-wrap:anywhere]',
              theme.accentText,
              rtlProps.className
            )}
            style={{ fontSize: `${Math.round(fontSize * 1.15)}px`, lineHeight: 1.48 }}
          >
            {content}
          </h3>
        );
      case 'subheading':
        return (
          <h4
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'font-semibold mt-4 mb-2 min-w-0 break-words [overflow-wrap:anywhere]',
              theme.text,
              rtlProps.className
            )}
            style={{ fontSize: `${Math.round(fontSize * 1.05)}px`, lineHeight: 1.52 }}
          >
            {content}
          </h4>
        );
      case 'list-item': {
        if (block.text.includes(' | ')) {
          const cells = block.text
            .split(' | ')
            .map((c) => c.trim())
            .filter(Boolean);
          if (cells.length >= 2) {
            const isTocOrKeyValueRow =
              cells.length === 2 &&
              (/^\d{1,4}$/.test(cells[1]) || cells[1].length <= 14);
            return (
              <div
                key={idx}
                dir={rtlProps.dir}
                className={cn(
                  'mb-2.5 px-3.5 py-2.5 rounded-xl border bg-current/[0.025] grid gap-2 sm:gap-3 leading-[1.65] min-w-0 w-full',
                  isTocOrKeyValueRow
                    ? 'grid-cols-[1fr_auto] items-baseline'
                    : cells.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : cells.length === 3
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : 'grid-cols-1 sm:grid-cols-2',
                  theme.kopBorder,
                  theme.text,
                  rtlProps.className
                )}
                style={{ fontSize: `${Math.max(13, fontSize - 1)}px` }}
              >
                {cells.map((cell, cIdx) => (
                  <div
                    key={cIdx}
                    className={cn(
                      'min-w-0 break-words [overflow-wrap:anywhere]',
                      cIdx === 0 && !isTocOrKeyValueRow && 'font-semibold',
                      isTocOrKeyValueRow && cIdx === 1 && 'tabular-nums font-medium opacity-80 text-right'
                    )}
                  >
                    {highlightSearchText(cell, searchQuery)}
                  </div>
                ))}
              </div>
            );
          }
        }
        return (
          <p
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'pl-3 sm:pl-4 mb-2.5 leading-[1.78] min-w-0 break-words [overflow-wrap:anywhere]',
              theme.text,
              rtlProps.className
            )}
            style={{ fontSize: `${fontSize}px` }}
          >
            {content}
          </p>
        );
      }
      case 'quote':
        return (
          <blockquote
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'my-3.5 py-2.5 px-4 border-y border-current/15 italic opacity-95 leading-[1.78] min-w-0 break-words [overflow-wrap:anywhere]',
              theme.text,
              rtlProps.className
            )}
            style={{ fontSize: `${fontSize}px` }}
          >
            {content}
          </blockquote>
        );
      default:
        return (
          <p
            key={idx}
            dir={rtlProps.dir}
            className={cn(
              'mb-2.5 leading-[1.7] text-left min-w-0 break-words [overflow-wrap:anywhere]',
              theme.text,
              rtlProps.className
            )}
            style={{ fontSize: `${fontSize}px` }}
          >
            {content}
          </p>
        );
    }
  };

  const isMushafOrnate = paperTheme === 'mushaf';

  return (
    <div
      className={cn(
        'shadow-2xl relative select-text flex flex-col min-w-0',
        isMushafOrnate
          ? 'border-[3px] sm:border-4 p-2 sm:p-4'
          : 'border p-3 sm:p-5',
        theme.outerBg,
        theme.outerBorder,
        isSpreadSide === 'single' &&
          (isMushafOrnate
            ? 'rounded-[22px] sm:rounded-[30px] w-full max-w-[780px]'
            : 'rounded-xl sm:rounded-2xl w-full max-w-[780px]'),
        isSpreadSide === 'left' &&
          (isMushafOrnate
            ? 'rounded-l-[22px] sm:rounded-l-[26px] rounded-r-none border-r-2 flex-1 min-w-0'
            : 'rounded-l-xl sm:rounded-l-2xl rounded-r-none border-r flex-1 min-w-0'),
        isSpreadSide === 'right' &&
          (isMushafOrnate
            ? 'rounded-r-[22px] sm:rounded-r-[26px] rounded-l-none border-l-2 flex-1 min-w-0'
            : 'rounded-r-xl sm:rounded-r-2xl rounded-l-none border-l flex-1 min-w-0')
      )}
    >
      {/* Subtle Ornamental Filigree Dot Grid (Only in Mushaf paper theme) */}
      {isMushafOrnate && theme.filigreeColor && (
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 opacity-[0.035] pointer-events-none [background-size:16px_16px] rounded-[inherit]',
            theme.filigreeColor
          )}
        />
      )}

      {/* Inner Page Sheet */}
      <div
        className={cn(
          'relative flex-1 flex flex-col min-w-0 min-h-0',
          isMushafOrnate
            ? 'border-2 rounded-[16px] sm:rounded-[22px] px-4 pt-5 pb-4 sm:px-7 sm:pt-6 sm:pb-5'
            : 'px-4 pt-4 pb-4 sm:px-7 sm:pt-5 sm:pb-5',
          theme.innerBg,
          theme.innerBorder
        )}
      >
        {/* Geometric Corner Rosettes (Only in Mushaf paper theme) */}
        {isMushafOrnate &&
          [
            'top-2 left-2',
            'top-2 right-2 rotate-90',
            'bottom-2 left-2 -rotate-90',
            'bottom-2 right-2 rotate-180',
          ].map((pos, cIdx) => (
            <svg
              key={cIdx}
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={cn('absolute w-4 h-4 pointer-events-none select-none opacity-80', pos, theme.ornament)}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <path d="M2 12V4a2 2 0 0 1 2-2h8" />
              <circle cx="8" cy="8" r="2.2" />
              <path d="M2 7h3M7 2v3" />
            </svg>
          ))}

        {/* Kop Halaman */}
        <div
          className={cn(
            'flex items-center justify-between gap-2.5 pb-2.5 mb-5 border-b text-[11px] sm:text-xs font-medium select-none min-w-0',
            theme.kopBorder,
            theme.accentText
          )}
        >
          <span className="truncate min-w-0 flex-1">{book.title}</span>
          {isMushafOrnate && (
            <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-md border border-current/20 text-[10px] tracking-wider uppercase whitespace-nowrap shrink-0 font-semibold">
              Mushaf E-Book
            </span>
          )}
          <span className="tabular-nums whitespace-nowrap shrink-0 flex items-center gap-1.5 max-w-[46%]">
            <span>Hal. {pageNumber}</span>
            {pageData?.chapterTitle && (
              <span className="truncate opacity-80 hidden md:inline">
                · {pageData.chapterTitle}
              </span>
            )}
          </span>
        </div>

        {/* Title Band on Page 1 */}
        {isFirstPage &&
          (isMushafOrnate ? (
            <div className="mb-5 relative">
              <div className="mx-auto max-w-xl bg-gradient-to-r from-[#174634] via-[#21674E] to-[#174634] border-2 border-[#D4AF37] rounded-2xl py-3 px-4 sm:px-5 text-center shadow-md relative overflow-hidden">
                <div className="absolute inset-1 border border-[#D4AF37]/50 rounded-xl pointer-events-none" />
                <div className="relative z-10 space-y-1 min-w-0">
                  <span className="text-[#F3E5AB] text-[10px] sm:text-[11px] font-semibold tracking-widest uppercase block truncate">
                    {book.category} · {formatLabel}
                  </span>
                  <h3 className="text-base sm:text-xl font-bold text-[#FFF8DC] font-[family-name:var(--font-book)] leading-snug text-balance break-words">
                    {book.title}
                  </h3>
                  {book.author && (
                    <p className="text-[11px] text-[#E2D29D] break-words">
                      {book.author}
                      {book.publisher ? ` · ${book.publisher}` : ''}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className={cn('mb-5 pb-4 border-b text-center space-y-1 min-w-0', theme.kopBorder)}>
              <span className={cn('text-[10px] sm:text-[11px] font-semibold tracking-wider uppercase block truncate', theme.muted)}>
                {book.category} · {formatLabel}
              </span>
              <h3 className={cn('text-base sm:text-xl font-bold font-[family-name:var(--font-book)] leading-snug text-balance break-words', theme.text)}>
                {book.title}
              </h3>
              {book.author && (
                <p className={cn('text-[11px] break-words', theme.muted)}>
                  {book.author}
                  {book.publisher ? ` · ${book.publisher}` : ''}
                </p>
              )}
            </div>
          ))}

        {/* Verbatim Source Content Body */}
        <div className="min-w-0 w-full font-[family-name:var(--font-book)]">
          {loadingPage ? (
            <div className={cn('min-h-[160px] flex flex-col items-center justify-center gap-2.5 text-xs', theme.muted)}>
              <Loader2 size={20} className="animate-spin" />
              <span>Menyiapkan halaman naskah asli...</span>
            </div>
          ) : pageData && !pageData.isScannedOrVisual && pageData.blocks.length > 0 ? (
            <div className="max-w-[68ch] mx-auto w-full min-w-0">
              {pageData.hasEmbeddedVisual && pdfDoc && onSwitchToOriginal && (
                <div
                  className={cn(
                    'mb-4 px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans',
                    theme.kopBorder,
                    theme.muted
                  )}
                >
                  <span>Halaman sumber ini juga memuat gambar / bagan visual.</span>
                  <button
                    type="button"
                    onClick={() => onSwitchToOriginal(pageNumber)}
                    className={cn('font-semibold underline underline-offset-2 cursor-pointer', theme.accentText)}
                  >
                    Lihat Lembar Asli
                  </button>
                </div>
              )}
              {pageData.blocks.map((block, idx) => renderBlock(block, idx))}
            </div>
          ) : hasOcrText && !showScanView && ocrData ? (
            <div className="max-w-[68ch] mx-auto w-full min-w-0">
              <div
                className={cn(
                  'mb-4 px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans',
                  theme.kopBorder,
                  theme.muted
                )}
              >
                <span>Teks Naskah (Ekstraksi OCR Sumber)</span>
                {pdfDoc && onToggleScanView && (
                  <button
                    type="button"
                    onClick={() => onToggleScanView(pageNumber)}
                    className={cn('font-semibold underline underline-offset-2 cursor-pointer', theme.accentText)}
                  >
                    {isFirstPage ? 'Lihat Sampul Asli' : 'Lihat Scan Asli'}
                  </button>
                )}
              </div>
              {ocrData.blocks.map((block, idx) => renderBlock(block, idx))}
            </div>
          ) : (pageData?.isScannedOrVisual || !pageData || pageData.blocks.length === 0) && pdfDoc ? (
            <div className="flex flex-col items-center gap-3 w-full">
              {hasOcrText && onToggleScanView && (
                <div className="w-full max-w-[520px] flex justify-end">
                  <button
                    type="button"
                    onClick={() => onToggleScanView(pageNumber)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg border text-[11px] font-sans font-semibold cursor-pointer transition-colors hover:opacity-85',
                      theme.kopBorder,
                      theme.accentText
                    )}
                  >
                    Lihat Teks OCR
                  </button>
                </div>
              )}
              <div className="w-full max-w-[520px] flex justify-center rounded-lg border border-black/10 bg-white shadow-sm p-1.5">
                <PdfCanvasPage
                  pdfDoc={pdfDoc}
                  pageNumber={pageNumber}
                  targetWidth={isSpreadSide === 'single' ? 520 : 380}
                  targetHeight={680}
                  side="single"
                  fitResponsive
                />
              </div>
              <p className={cn('text-[11px] italic text-center', theme.muted)}>
                {isFirstPage
                  ? `Sampul / halaman muka asli dari sumber (${formatLabel}).`
                  : ocrData && !ocrData.checked
                  ? `Memeriksa lapisan teks OCR untuk halaman ${pageNumber}...`
                  : `Halaman pindaian / diagram / visual asli dari sumber (${formatLabel}).`}
              </p>
            </div>
          ) : (
            <div className={cn('min-h-[160px] flex items-center justify-center text-xs italic', theme.muted)}>
              Halaman ini tidak memuat teks pada naskah sumber.
            </div>
          )}
        </div>

        {/* Mushaf Page Footer */}
        <div
          className={cn(
            'mt-4 pt-3 border-t-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium select-none px-1',
            theme.kopBorder,
            theme.muted
          )}
        >
          <span>Naskah Asli Sesuai Sumber · {formatLabel}</span>
          <span className={cn('tabular-nums font-semibold', theme.accentText)}>
            Halaman {pageNumber} dari {numPages}
          </span>
        </div>
      </div>
    </div>
  );
};

function setBoundedCache<V>(map: Map<number, V>, key: number, value: V, maxEntries: number) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export const PdfBookReader: React.FC<PdfBookReaderProps> = ({
  book,
  onClose,
  onAskAI,
  loadPdfData,
  loadBookPayload,
  onDownload,
}) => {
  const [sourceFormat, setSourceFormat] = useState<EbookSourceFormat>('pdf');
  const [readerFormat, setReaderFormat] = useState<ReaderFormatMode>('original');
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [paperTheme, setPaperTheme] = useState<PaperTheme>('clean');
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = Number(safeLocalStorage.getItem('caruban_ebook_fontsize') || '17');
    return Number.isFinite(saved) && saved >= 14 && saved <= 22 ? saved : 17;
  });

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [staticPages, setStaticPages] = useState<EbookPageData[] | null>(null);
  const pdfPageCacheRef = useRef<Map<number, EbookPageData>>(new Map());
  const ocrPageCacheRef = useRef<Map<number, OcrPageCacheEntry>>(new Map());
  const ocrInFlightRef = useRef<Set<number>>(new Set());
  const [preferScanByPage, setPreferScanByPage] = useState<Record<number, boolean>>({});
  const [cacheVersion, setCacheVersion] = useState(0);
  const [loadingCurrentPage, setLoadingCurrentPage] = useState(false);

  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState<number>(() => {
    const saved = Number(safeLocalStorage.getItem(`caruban_ebook_pos_${book.id}`) || '1');
    return Number.isFinite(saved) && saved >= 1 ? saved : 1;
  });
  const [pageInput, setPageInput] = useState(String(currentPage));
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [extractedChapters, setExtractedChapters] = useState<
    { title: string; pageNumber: number }[]
  >([]);

  const resolvedArchiveId = useMemo(
    () =>
      book.archiveId ||
      extractArchiveId(book.sourceUrl) ||
      extractArchiveId(book.remotePdfUrl),
    [book.archiveId, book.sourceUrl, book.remotePdfUrl]
  );

  const embedFallbackUrl = useMemo(() => {
    if (resolvedArchiveId) {
      return `https://archive.org/embed/${encodeURIComponent(resolvedArchiveId)}`;
    }
    if (book.driveFileId) {
      return `https://drive.google.com/file/d/${encodeURIComponent(book.driveFileId)}/preview`;
    }
    return null;
  }, [resolvedArchiveId, book.driveFileId]);

  const isExternalArchiveBook = Boolean(
    book.pdfUrl?.startsWith('/api/external-books/pdf/') || resolvedArchiveId
  );

  const [isTwoPage, setIsTwoPage] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canSpread, setCanSpread] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [mobileChaptersOpen, setMobileChaptersOpen] = useState(false);

  // In-book Search
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [indexingSearch, setIndexingSearch] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrollStageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 800, height: 560 });

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem('caruban_ebook_fontsize', String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    if (numPages > 0 && currentPage >= 1 && currentPage <= numPages) {
      safeLocalStorage.setItem(`caruban_ebook_pos_${book.id}`, String(currentPage));
    }
  }, [book.id, currentPage, numPages]);

  useEffect(() => {
    const updateLayout = () => {
      const wide = window.innerWidth >= 1024;
      setCanSpread(wide);
      if (!wide) {
        setIsTwoPage(false);
      }
    };
    updateLayout();
    window.addEventListener('resize', updateLayout);
    return () => window.removeEventListener('resize', updateLayout);
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };

    measure();
    const t1 = window.setTimeout(measure, 90);
    const t2 = window.setTimeout(measure, 240);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer.disconnect();
    };
  }, [readerFormat, isFullscreen]);

  const loadPdfDataRef = useRef(loadPdfData);
  loadPdfDataRef.current = loadPdfData;
  const loadBookPayloadRef = useRef(loadBookPayload);
  loadBookPayloadRef.current = loadBookPayload;

  // Load real source file (PDF, EPUB, DOCX, TXT, or Google Docs/Slides PDF export)
  useEffect(() => {
    let cancelled = false;
    let loadedTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const loadAbortController = new AbortController();

    setLoadingDoc(true);
    setLoadProgress(null);
    setLoadError(null);
    setUseEmbedFallback(false);
    setPdfDoc(null);
    setStaticPages(null);
    pdfPageCacheRef.current.clear();
    ocrPageCacheRef.current.clear();
    ocrInFlightRef.current.clear();
    setPreferScanByPage({});
    setCacheVersion((v) => v + 1);
    setExtractedChapters([]);

    const savedPage = Number(safeLocalStorage.getItem(`caruban_ebook_pos_${book.id}`) || '1');
    const initialPage = Number.isFinite(savedPage) && savedPage >= 1 ? savedPage : 1;

    const startLoading = async () => {
      try {
        let format: EbookSourceFormat = 'pdf';
        let bytes: Uint8Array | null = null;

        if (loadBookPayloadRef.current) {
          const payload = await loadBookPayloadRef.current();
          if (cancelled) return;
          bytes = payload.bytes;
          format = payload.format;
        } else if (loadPdfDataRef.current) {
          bytes = await loadPdfDataRef.current();
          if (cancelled) return;
          format = 'pdf';
        }

        setSourceFormat(format);

        if (format === 'epub' && bytes) {
          const parsed = await extractVerbatimEpub(bytes);
          if (cancelled) return;
          setStaticPages(parsed.pages);
          setNumPages(parsed.pages.length);
          setExtractedChapters(parsed.chapters);
          const clamped = Math.min(initialPage, parsed.pages.length);
          setCurrentPage(clamped);
          setPageInput(String(clamped));
          setReaderFormat('mushaf');
          setLoadingDoc(false);
          return;
        }

        if (format === 'docx' && bytes) {
          const parsed = await extractVerbatimDocx(bytes);
          if (cancelled) return;
          setStaticPages(parsed.pages);
          setNumPages(parsed.pages.length);
          setExtractedChapters(parsed.chapters);
          const clamped = Math.min(initialPage, parsed.pages.length);
          setCurrentPage(clamped);
          setPageInput(String(clamped));
          setReaderFormat('mushaf');
          setLoadingDoc(false);
          return;
        }

        if (format === 'pptx' && bytes) {
          const parsed = await extractVerbatimPptx(bytes);
          if (cancelled) return;
          setStaticPages(parsed.pages);
          setNumPages(parsed.pages.length);
          setExtractedChapters(parsed.chapters);
          const clamped = Math.min(initialPage, parsed.pages.length);
          setCurrentPage(clamped);
          setPageInput(String(clamped));
          setReaderFormat('mushaf');
          setLoadingDoc(false);
          return;
        }

        if (format === 'txt' && bytes) {
          const parsed = extractVerbatimText(bytes);
          if (cancelled) return;
          setStaticPages(parsed.pages);
          setNumPages(parsed.pages.length);
          setExtractedChapters(parsed.chapters);
          const clamped = Math.min(initialPage, parsed.pages.length);
          setCurrentPage(clamped);
          setPageInput(String(clamped));
          setReaderFormat('mushaf');
          setLoadingDoc(false);
          return;
        }

        // PDF (local static URL, /api proxy, Drive export, or Archive.org CORS fallback)
        const openPdfFromBytes = async (pdfBytes: Uint8Array) => {
          if (!hasPdfMagicHeader(pdfBytes)) {
            throw new Error('Berkas sumber tidak berformat PDF yang valid.');
          }
          loadedTask = pdfjsLib.getDocument({
            data: pdfBytes,
            cMapUrl: '/cmaps/',
            cMapPacked: true,
            standardFontDataUrl: '/standard_fonts/',
          });
          return await loadedTask.promise;
        };

        let doc: pdfjsLib.PDFDocumentProxy | null = null;
        if (bytes) {
          doc = await openPdfFromBytes(bytes);
        } else {
          if (!book.pdfUrl && !resolvedArchiveId && !book.remotePdfUrl) {
            throw new Error('Tautan berkas PDF tidak tersedia.');
          }

          let primaryErr: unknown = null;
          if (book.pdfUrl) {
            const probe = await probeSameOriginPdfEndpoint(
              book.pdfUrl,
              loadAbortController.signal
            );
            if (cancelled) return;

            if (probe.ok) {
              try {
                loadedTask = pdfjsLib.getDocument({
                  url: book.pdfUrl,
                  cMapUrl: '/cmaps/',
                  cMapPacked: true,
                  standardFontDataUrl: '/standard_fonts/',
                  ...(probe.supportsRange
                    ? { rangeChunkSize: 262144 }
                    : { disableRange: true, disableStream: true }),
                });
                doc = await loadedTask.promise;
              } catch (rangeErr) {
                primaryErr = rangeErr;
                if (cancelled) return;
                await loadedTask?.destroy().catch(() => {});
                loadedTask = null;

                try {
                  loadedTask = pdfjsLib.getDocument({
                    url: book.pdfUrl,
                    cMapUrl: '/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/standard_fonts/',
                    disableRange: true,
                    disableStream: true,
                  });
                  doc = await loadedTask.promise;
                } catch (fullErr) {
                  primaryErr = fullErr;
                  await loadedTask?.destroy().catch(() => {});
                  loadedTask = null;
                  try {
                    const directBytes = await fetchPdfBytesValidated(book.pdfUrl, {
                      credentials: 'include',
                      signal: loadAbortController.signal,
                      onProgress: (pct) => {
                        if (!cancelled) setLoadProgress(pct);
                      },
                    });
                    if (cancelled) return;
                    doc = await openPdfFromBytes(directBytes);
                  } catch (bytesErr) {
                    primaryErr = bytesErr;
                  }
                }
              }
            }
          }

          // Archive.org direct CORS fallback (works on static hosts like GitHub Pages or when /api proxy is unavailable)
          if (!doc && !cancelled && (resolvedArchiveId || book.remotePdfUrl)) {
            const corsUrls = await resolveArchiveCorsPdfUrls({
              archiveId: resolvedArchiveId || undefined,
              sourceUrl: book.sourceUrl,
              remotePdfUrl: book.remotePdfUrl,
            });
            for (const corsUrl of corsUrls) {
              if (cancelled) return;
              try {
                setLoadProgress(0);
                const corsBytes = await fetchPdfBytesValidated(corsUrl, {
                  signal: loadAbortController.signal,
                  timeoutMs: 120000,
                  onProgress: (pct) => {
                    if (!cancelled) setLoadProgress(pct);
                  },
                });
                if (cancelled) return;
                doc = await openPdfFromBytes(corsBytes);
                break;
              } catch (corsErr) {
                primaryErr = corsErr;
                await loadedTask?.destroy().catch(() => {});
                loadedTask = null;
              }
            }
          }

          if (!doc) {
            throw primaryErr instanceof Error
              ? primaryErr
              : new Error('Gagal memuat berkas PDF dari sumber arsip.');
          }
        }
        if (cancelled) return;

        setPdfDoc(doc);
        setNumPages(doc.numPages);
        const clamped = Math.min(initialPage, doc.numPages);
        setCurrentPage(clamped);
        setPageInput(String(clamped));
        setReaderFormat('original');
        setZoomScale(1);
        setLoadingDoc(false);

        try {
          const outline = await doc.getOutline();
          let resolved: { title: string; pageNumber: number }[] = [];
          if (!cancelled && Array.isArray(outline) && outline.length > 0) {
            for (const item of outline.slice(0, 65)) {
              if (!item.title) continue;
              let pageNumber = 1;
              try {
                let dest: unknown = item.dest;
                if (typeof dest === 'string') {
                  dest = await doc.getDestination(dest);
                }
                if (Array.isArray(dest) && dest[0]) {
                  const pageIndex = await doc.getPageIndex(dest[0] as any);
                  pageNumber = pageIndex + 1;
                }
              } catch {
                // Fallback to page 1
              }
              resolved.push({ title: item.title, pageNumber });
            }
          }

          if (!cancelled && resolved.length < 4 && doc.numPages >= 10) {
            const inferred = await extractPdfChaptersFromPages(doc);
            if (inferred.length > resolved.length) {
              resolved = inferred;
            }
          }

          if (!cancelled && resolved.length > 0) {
            setExtractedChapters(resolved);
          }
        } catch {
          // Ignore outline parsing errors
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'DRIVE_UNAUTHORIZED') {
            setLoadError(
              'Sesi akses Google Drive telah berakhir. Tutup pembaca ini lalu hubungkan ulang akun Google Anda.'
            );
          } else {
            setLoadError(msg || 'Gagal memuat berkas ebook ini.');
          }
          setLoadingDoc(false);
        }
      }
    };

    startLoading();

    return () => {
      cancelled = true;
      loadAbortController.abort();
      if (loadedTask) {
        loadedTask.destroy().catch(() => {});
      }
    };
  }, [book.id, book.pdfUrl, book.remotePdfUrl, book.sourceUrl, resolvedArchiveId, reloadNonce]);

  const effectiveTwoPage = isTwoPage && canSpread;

  const normalizedLeftPage = effectiveTwoPage
    ? currentPage % 2 === 0
      ? Math.max(1, currentPage - 1)
      : currentPage
    : currentPage;

  const rightPage =
    effectiveTwoPage && normalizedLeftPage + 1 <= numPages
      ? normalizedLeftPage + 1
      : null;

  const fetchOcrForPage = useCallback(
    async (pg: number) => {
      if (!isExternalArchiveBook) return;
      if (ocrPageCacheRef.current.has(pg) || ocrInFlightRef.current.has(pg)) return;
      ocrInFlightRef.current.add(pg);
      setBoundedCache(ocrPageCacheRef.current, pg, { blocks: [], rawText: '', checked: false }, 80);
      setCacheVersion((v) => v + 1);

      try {
        let rawText = '';
        let loadedFromProxy = false;

        try {
          const res = await fetch(
            `/api/external-books/ocr/${encodeURIComponent(book.id)}?page=${pg}${
              numPages > 0 ? `&pdfPages=${numPages}` : ''
            }`
          );
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ct.includes('application/json')) {
            const data = (await res.json()) as {
              available?: boolean;
              text?: string;
            };
            rawText = typeof data.text === 'string' ? data.text : '';
            loadedFromProxy = true;
          }
        } catch {
          // Fall through to Archive.org client OCR fallback
        }

        if (!loadedFromProxy && resolvedArchiveId) {
          const fallbackOcr = await fetchArchiveOcrPage(resolvedArchiveId, pg, numPages);
          rawText = fallbackOcr.text || '';
        }

        const blocks = hasReadableOcrContent(rawText)
          ? parseOcrTextToBlocks(rawText)
          : [];
        setBoundedCache(
          ocrPageCacheRef.current,
          pg,
          {
            blocks,
            rawText,
            checked: true,
          },
          80
        );
      } catch {
        setBoundedCache(ocrPageCacheRef.current, pg, { blocks: [], rawText: '', checked: true }, 80);
      } finally {
        ocrInFlightRef.current.delete(pg);
        setCacheVersion((v) => v + 1);
      }
    },
    [book.id, isExternalArchiveBook, numPages, resolvedArchiveId]
  );

  // Lazy-extract visible PDF page(s) verbatim when in Mushaf format (+ OCR fallback for scanned Archive books)
  useEffect(() => {
    if (!pdfDoc || readerFormat !== 'mushaf') return;
    let cancelled = false;

    const visiblePages = rightPage ? [normalizedLeftPage, rightPage] : [normalizedLeftPage];
    const needed = visiblePages.filter((pg) => !pdfPageCacheRef.current.has(pg));

    const run = async () => {
      if (needed.length > 0) {
        setLoadingCurrentPage(true);
        const results = await Promise.all(
          needed.map((pg) =>
            extractPdfPageVerbatim(pdfDoc, pg).catch(
              (): EbookPageData => ({
                pageNumber: pg,
                blocks: [],
                rawText: '',
                isScannedOrVisual: true,
              })
            )
          )
        );
        if (cancelled) return;
        results.forEach((res) => {
          setBoundedCache(pdfPageCacheRef.current, res.pageNumber, res, 120);
        });
        setCacheVersion((v) => v + 1);
        setLoadingCurrentPage(false);
      }

      if (isExternalArchiveBook && !cancelled) {
        visiblePages.forEach((pg) => {
          const cached = pdfPageCacheRef.current.get(pg);
          if (cached && (cached.isScannedOrVisual || cached.blocks.length === 0)) {
            fetchOcrForPage(pg);
          }
        });
      }
    };

    run().catch(() => {
      if (!cancelled) setLoadingCurrentPage(false);
    });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, readerFormat, normalizedLeftPage, rightPage, isExternalArchiveBook, fetchOcrForPage]);

  // Background-index PDF pages when user opens In-Book Search
  useEffect(() => {
    if (!showSearch || !pdfDoc || numPages <= 0) return;
    let cancelled = false;

    const indexAll = async () => {
      setIndexingSearch(true);
      for (let pg = 1; pg <= numPages; pg++) {
        if (cancelled) break;
        if (!pdfPageCacheRef.current.has(pg)) {
          try {
            const parsed = await extractPdfPageVerbatim(pdfDoc, pg);
            if (!cancelled) {
              setBoundedCache(pdfPageCacheRef.current, pg, parsed, 120);
            }
          } catch {
            // Skip page error
          }
          if (pg % 5 === 0 && !cancelled) {
            setCacheVersion((v) => v + 1);
          }
        }
      }
      if (!cancelled) {
        setCacheVersion((v) => v + 1);
        setIndexingSearch(false);
      }
    };

    indexAll();
    return () => {
      cancelled = true;
    };
  }, [showSearch, pdfDoc, numPages]);

  useEffect(() => {
    setPageInput(String(currentPage));
    if (scrollStageRef.current) {
      scrollStageRef.current.scrollTop = 0;
    }
  }, [currentPage]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (numPages <= 0) return;
      const clamped = Math.max(1, Math.min(numPages, targetPage));
      setCurrentPage(clamped);
    },
    [numPages]
  );

  const handlePrev = useCallback(() => {
    if (effectiveTwoPage) {
      goToPage(normalizedLeftPage - 2);
    } else {
      goToPage(currentPage - 1);
    }
  }, [effectiveTwoPage, normalizedLeftPage, currentPage, goToPage]);

  const handleNext = useCallback(() => {
    if (effectiveTwoPage) {
      goToPage(normalizedLeftPage + 2);
    } else {
      goToPage(currentPage + 1);
    }
  }, [effectiveTwoPage, normalizedLeftPage, currentPage, goToPage]);

  const canGoPrev = effectiveTwoPage ? normalizedLeftPage > 1 : currentPage > 1;
  const canGoNext = effectiveTwoPage
    ? rightPage
      ? rightPage < numPages
      : normalizedLeftPage < numPages
    : currentPage < numPages;

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT') {
        if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (canGoNext) handleNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (canGoPrev) handlePrev();
      } else if (e.key === 'Escape') {
        if (showSearch) {
          setShowSearch(false);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canGoNext, canGoPrev, handleNext, handlePrev, onClose, showSearch, isFullscreen]);

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  // Compute PDF canvas dimensions for 'original' mode so full pages fit viewport cleanly at 1x zoom
  const horizontalArrowReserve = stageSize.width < 640 ? 28 : effectiveTwoPage ? 148 : 116;
  const availWidth = Math.max(220, stageSize.width - horizontalArrowReserve);
  const availHeight = Math.max(260, stageSize.height - 16);
  const perPageTargetWidth =
    effectiveTwoPage && rightPage ? Math.floor(availWidth / 2) : availWidth;
  const perPageTargetHeight = availHeight;

  const displayChapters =
    extractedChapters.length > book.chapters.length ? extractedChapters : book.chapters;

  const activeChapterIdx = displayChapters.reduce((active, ch, idx) => {
    const visibleMaxPage = rightPage ?? currentPage;
    if (visibleMaxPage >= ch.pageNumber) return idx;
    return active;
  }, 0);

  const getPageData = useCallback(
    (pageNum: number): EbookPageData | undefined => {
      if (staticPages) {
        return staticPages[pageNum - 1];
      }
      return pdfPageCacheRef.current.get(pageNum);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [staticPages, cacheVersion]
  );

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const results: { pageNumber: number; snippet: string }[] = [];

    if (staticPages) {
      for (const pg of staticPages) {
        const idx = pg.rawText.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 35);
          const end = Math.min(pg.rawText.length, idx + q.length + 65);
          results.push({
            pageNumber: pg.pageNumber,
            snippet: (start > 0 ? '…' : '') + pg.rawText.slice(start, end).trim() + (end < pg.rawText.length ? '…' : ''),
          });
        }
      }
    } else {
      for (let p = 1; p <= numPages; p++) {
        const pg = pdfPageCacheRef.current.get(p);
        const ocr = ocrPageCacheRef.current.get(p);
        const haystack = (pg?.rawText && pg.rawText.trim().length > 0 ? pg.rawText : ocr?.rawText) || '';
        if (!haystack) continue;
        const idx = haystack.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 35);
          const end = Math.min(haystack.length, idx + q.length + 65);
          results.push({
            pageNumber: p,
            snippet: (start > 0 ? '…' : '') + haystack.slice(start, end).trim() + (end < haystack.length ? '…' : ''),
          });
        }
      }
    }
    return results.slice(0, 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, staticPages, numPages, cacheVersion]);

  const handleToggleScanView = useCallback((pg: number) => {
    setPreferScanByPage((prev) => {
      const currentIsScan = pg === 1 ? prev[pg] !== false : Boolean(prev[pg]);
      return { ...prev, [pg]: !currentIsScan };
    });
  }, []);

  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleDownloadClick = async () => {
    if ((!onDownload && !pdfDoc) || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      if (pdfDoc) {
        try {
          const pdfBytes = await pdfDoc.getData();
          if (pdfBytes && pdfBytes.byteLength > 100) {
            triggerBlobDownload(pdfBytes, `${book.id}.pdf`, 'application/pdf');
            return;
          }
        } catch {
          // Fallback to onDownload if pdfDoc.getData() is unavailable
        }
      }
      if (onDownload) {
        await onDownload();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh berkas ebook.';
      setDownloadError(msg);
    } finally {
      setDownloading(false);
    }
  };

  const formatLabel = sourceFormat.toUpperCase();
  const hasPdfSheetMode = Boolean(pdfDoc);
  const leftPageData = getPageData(normalizedLeftPage);
  const rightPageData = rightPage ? getPageData(rightPage) : undefined;
  const leftOcrData = ocrPageCacheRef.current.get(normalizedLeftPage);
  const rightOcrData = rightPage ? ocrPageCacheRef.current.get(rightPage) : undefined;

  const readerContent = (
    <div
      className={cn(
        'fixed inset-0 z-[850] flex items-center justify-center transition-all duration-200',
        isFullscreen
          ? 'bg-[var(--bg-app)] p-0'
          : 'bg-black/75 backdrop-blur-sm p-0 sm:p-3 lg:p-4'
      )}
    >
      <div
        className={cn(
          'bg-[var(--bg-app)] flex flex-col text-[var(--text-main)] select-none overflow-hidden transition-all duration-200',
          isFullscreen
            ? 'w-full h-[100dvh] rounded-none border-0'
            : 'w-full h-[100dvh] sm:h-[94dvh] sm:max-w-7xl rounded-none sm:rounded-2xl border-0 sm:border border-[var(--border-main)] shadow-2xl'
        )}
      >
        {/* Top Reader Toolbar */}
        <motion.header
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16 }}
          className="min-h-14 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)] border-b border-[var(--border-main)] shrink-0"
        >
        <div className="flex items-center gap-2.5 min-w-0 flex-1 sm:max-w-[42%]">
          <button
            type="button"
            onClick={() => setMobileChaptersOpen((v) => !v)}
            className="md:hidden p-2 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
            aria-label="Toggle Daftar Bab"
          >
            <List size={18} />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
              <span className="text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap">{book.category}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{formatLabel} Asli</span>
            </div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {book.title}
            </h2>
          </div>
        </div>

        {/* Center/Right Format & Reading Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
          {/* Format Toggle: Lembar Asli (1:1 Sumber) vs Mode Teks */}
          {hasPdfSheetMode && (
            <div
              role="group"
              aria-label="Format tampilan buku"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.07]"
            >
              <button
                type="button"
                onClick={() => setReaderFormat('original')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  readerFormat === 'original'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                )}
              >
                <FileText size={13} />
                <span>Lembar Asli</span>
              </button>
              <button
                type="button"
                onClick={() => setReaderFormat('mushaf')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  readerFormat === 'mushaf'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                )}
              >
                <BookOpen size={13} />
                <span>Mode Teks</span>
              </button>
            </div>
          )}

          {/* Spread Toggle (1 Hal vs 2 Hal) on Desktop */}
          {canSpread && numPages > 1 && (
            <button
              type="button"
              onClick={() => setIsTwoPage((v) => !v)}
              title={isTwoPage ? 'Tampilan 1 Halaman' : 'Tampilan 2 Halaman Terbuka'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.07] text-xs font-medium text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isTwoPage ? <Square size={13} /> : <Columns2 size={13} />}
              <span>{isTwoPage ? '1 Hal' : '2 Hal'}</span>
            </button>
          )}

          {/* Zoom Controls for Authentic Original PDF Mode */}
          {readerFormat === 'original' && hasPdfSheetMode && (
            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.07] p-0.5">
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                disabled={zoomScale <= 0.75}
                aria-label="Perkecil tampilan halaman"
                className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
              >
                <Minus size={13} />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                title="Reset ukuran pas layar"
                className="px-2 text-[11px] font-medium text-slate-700 dark:text-zinc-300 tabular-nums hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
              >
                {zoomScale === 1 ? 'Pas' : `${Math.round(zoomScale * 100)}%`}
              </button>
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                disabled={zoomScale >= 2.5}
                aria-label="Perbesar tampilan halaman"
                className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
              >
                <Plus size={13} />
              </button>
            </div>
          )}

          {/* Typography & Paper Controls for Mode Teks */}
          {readerFormat === 'mushaf' && (
            <>
              <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.07] p-0.5">
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.max(14, s - 1))}
                  aria-label="Perkecil ukuran huruf"
                  className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Minus size={13} />
                </button>
                <span className="px-1.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300 tabular-nums">
                  {fontSize}px
                </span>
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.min(22, s + 1))}
                  aria-label="Perbesar ukuran huruf"
                  className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Plus size={13} />
                </button>
              </div>

              <div
                role="group"
                aria-label="Tema kertas baca"
                className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.07]"
              >
                {(
                  [
                    { id: 'clean', label: 'Putih' },
                    { id: 'mushaf', label: 'Mushaf' },
                    { id: 'sepia', label: 'Sepia' },
                    { id: 'night', label: 'Malam' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPaperTheme(t.id)}
                    className={cn(
                      'px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                      paperTheme === t.id
                        ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            aria-label="Cari teks di dalam buku"
            className={cn(
              'p-2 rounded-lg transition-colors cursor-pointer shrink-0',
              showSearch
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]'
            )}
          >
            <Search size={15} />
          </button>

          <button
            type="button"
            onClick={() => onAskAI(book.samplePrompt)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquareText size={14} />
            <span className="hidden lg:inline">Tanya AI</span>
          </button>

          {onDownload && (
            <button
              type="button"
              onClick={handleDownloadClick}
              disabled={downloading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              title="Unduh Ebook Asli"
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            </button>
          )}

          <a
            href={book.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            title={book.sourceType === 'gdrive' ? 'Buka di Google Drive' : 'Sumber Resmi'}
          >
            <ExternalLink size={14} />
          </a>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Perkecil ke ukuran normal (ESC)' : 'Perbesar layar penuh'}
            aria-label={isFullscreen ? 'Perkecil ke ukuran normal' : 'Perbesar layar penuh'}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border',
              isFullscreen
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                : 'bg-slate-100 dark:bg-zinc-900 border-slate-200 dark:border-white/[0.07] text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white'
            )}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span className="hidden sm:inline">{isFullscreen ? 'Layar Normal' : 'Full Layar'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Pembaca E-Book"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X size={16} />
            <span className="hidden sm:inline">Tutup</span>
          </button>
        </div>
      </motion.header>

      {/* Subtle Top Reading Progress Track */}
      {numPages > 1 && (
        <div className="h-[2px] w-full bg-slate-200 dark:bg-white/[0.04] shrink-0 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-amber-400 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.round((currentPage / numPages) * 100))}%` }}
          />
        </div>
      )}

      {downloadError && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-500/10 border-b border-rose-200 dark:border-rose-500/25 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-200 shrink-0">
          <span>{downloadError}</span>
          <button
            type="button"
            onClick={() => setDownloadError(null)}
            aria-label="Tutup pesan unduhan"
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Optional In-Book Search Panel */}
      {showSearch && (
        <div className="bg-white/95 dark:bg-zinc-900/95 border-b border-slate-200 dark:border-white/[0.08] px-4 sm:px-6 py-3 shrink-0">
          <div className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex items-center gap-2">
              <Search size={15} className="text-slate-400 dark:text-zinc-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kata atau pasal di dalam naskah asli buku ini..."
                autoFocus
                className="flex-1 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-white/[0.08] rounded-lg px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
              {indexingSearch && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                  <Loader2 size={12} className="animate-spin" />
                  Memindai halaman...
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowSearch(false);
                  setSearchQuery('');
                }}
                className="p-1 text-slate-400 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {searchQuery.trim().length >= 2 && (
              <div className="max-h-40 overflow-y-auto custom-scrollbar space-y-1">
                {searchMatches.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-500 py-1">
                    {indexingSearch
                      ? 'Sedang mencari kecocokan...'
                      : isExternalArchiveBook
                      ? `Tidak ditemukan kata "${searchQuery}" pada halaman teks atau pindaian yang telah dimuat.`
                      : `Tidak ditemukan kata "${searchQuery}" pada halaman yang terbaca.`}
                  </p>
                ) : (
                  searchMatches.map((m, idx) => (
                    <button
                      key={`${m.pageNumber}-${idx}`}
                      type="button"
                      onClick={() => goToPage(m.pageNumber)}
                      className="w-full text-left px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-950/80 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs flex items-start justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <span className="text-slate-700 dark:text-zinc-300 line-clamp-1">{m.snippet}</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium tabular-nums shrink-0">
                        Hal. {m.pageNumber}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Reader Body: Left Chapter Sidebar + Reading Stage */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <aside
          className={cn(
            'w-64 lg:w-72 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-main)] px-4 py-4 overflow-y-auto custom-scrollbar transition-transform duration-200 z-20',
            'absolute md:static inset-y-0 left-0 md:translate-x-0',
            mobileChaptersOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
          )}
        >
          <div className="flex items-center justify-between px-2 pb-3">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              Daftar Bab {displayChapters.length > 0 ? `(${displayChapters.length})` : ''}
            </p>
            <button
              type="button"
              onClick={() => setMobileChaptersOpen(false)}
              className="md:hidden text-slate-400 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white p-1"
              aria-label="Tutup daftar bab"
            >
              <X size={14} />
            </button>
          </div>

          {displayChapters.length > 0 ? (
            <nav aria-label="Daftar Bab Buku" className="space-y-1">
              {displayChapters.map((ch, idx) => {
                const isActive = activeChapterIdx === idx && currentPage >= ch.pageNumber;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      goToPage(ch.pageNumber);
                      setMobileChaptersOpen(false);
                    }}
                    className={cn(
                      'w-full text-left px-3 py-2.5 rounded-xl text-xs transition-colors flex items-start justify-between gap-2.5 cursor-pointer',
                      isActive
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-medium'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                    )}
                  >
                    <span className="line-clamp-2 leading-relaxed">{ch.title}</span>
                    <span className="text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums shrink-0 pt-0.5">
                      Hal. {ch.pageNumber}
                    </span>
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className="px-2 py-3 space-y-3 text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              <p>{book.description}</p>
              {numPages > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--border-main)]">
                  <p className="text-[11px] text-slate-500 dark:text-zinc-500">Navigasi Cepat</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      1,
                      Math.max(1, Math.floor(numPages * 0.25)),
                      Math.max(1, Math.floor(numPages * 0.5)),
                      Math.max(1, Math.floor(numPages * 0.75)),
                      numPages,
                    ]
                      .filter((v, i, arr) => arr.indexOf(v) === i)
                      .map((pg) => (
                        <button
                          key={pg}
                          type="button"
                          onClick={() => {
                            goToPage(pg);
                            setMobileChaptersOpen(false);
                          }}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[11px] tabular-nums transition-colors cursor-pointer',
                            currentPage === pg
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-medium'
                              : 'bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-zinc-400 hover:text-slate-950 dark:hover:text-zinc-100'
                          )}
                        >
                          Hal. {pg}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>

        {mobileChaptersOpen && (
          <div
            className="md:hidden absolute inset-0 bg-black/50 dark:bg-black/60 z-10"
            onClick={() => setMobileChaptersOpen(false)}
          />
        )}

        {/* Main Reading Stage */}
        <main className="flex-1 flex flex-col min-w-0 bg-slate-100/90 dark:bg-[#09090b]">
          <div
            ref={stageRef}
            className="flex-1 relative flex min-h-0"
          >
            {loadingDoc ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-zinc-400 text-xs px-4 text-center">
                <Loader2 size={24} className="animate-spin text-emerald-500 dark:text-emerald-400" />
                <span>
                  {loadProgress !== null && loadProgress > 0
                    ? `Mengunduh naskah arsip... ${loadProgress}%`
                    : 'Membuka sumber e-book asli...'}
                </span>
              </div>
            ) : useEmbedFallback && embedFallbackUrl ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 bg-zinc-900/90 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
                  <span>Mode Pratinjau Arsip Langsung</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUseEmbedFallback(false);
                        setReloadNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                    >
                      <RefreshCw size={12} />
                      <span>Muat Ulang PDF</span>
                    </button>
                    <a
                      href={book.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium"
                    >
                      <ExternalLink size={12} />
                      <span>Buka Asli</span>
                    </a>
                  </div>
                </div>
                <iframe
                  src={embedFallbackUrl}
                  title={book.title}
                  className="flex-1 w-full border-0 bg-white"
                  allow="autoplay; fullscreen"
                />
              </div>
            ) : loadError ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4 max-w-lg mx-auto">
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{loadError}</p>
                  <p className="text-xs text-slate-500 dark:text-zinc-500">
                    Koneksi ke sumber arsip kadang membutuhkan percobaan ulang atau ukuran berkas besar.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <RefreshCw size={14} />
                    <span>Coba Muat Ulang</span>
                  </button>
                  {embedFallbackUrl && (
                    <button
                      type="button"
                      onClick={() => setUseEmbedFallback(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <BookOpen size={14} />
                      <span>Buka Pratinjau Arsip</span>
                    </button>
                  )}
                  <a
                    href={book.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium transition-colors"
                  >
                    <ExternalLink size={14} />
                    <span>Buka Sumber Asli</span>
                  </a>
                </div>

                {book.chapters.length > 0 && (
                  <div className="w-full text-left mt-2 p-4 rounded-2xl bg-white dark:bg-zinc-900/70 border border-slate-200 dark:border-white/[0.08] space-y-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                      Ringkasan Bab Buku Ini
                    </p>
                    {book.description && (
                      <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                        {book.description}
                      </p>
                    )}
                    <ul className="max-h-40 overflow-y-auto custom-scrollbar space-y-1 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                      {book.chapters.map((ch, idx) => (
                        <li
                          key={idx}
                          className="text-xs text-slate-600 dark:text-zinc-300 flex items-center justify-between gap-2"
                        >
                          <span className="truncate">{ch.title}</span>
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            Hal. {ch.pageNumber}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : readerFormat === 'mushaf' ? (
              /* MODE 1: MUSHAF E-BOOK (100% Verbatim Source Content inside Ornate Mushaf Book Frame) */
              <div
                ref={scrollStageRef}
                className="flex-1 overflow-y-auto custom-scrollbar px-2.5 sm:px-5 py-3 sm:py-4"
              >
                <div className="min-h-full flex items-start justify-center gap-3 sm:gap-5 max-w-[1320px] mx-auto">
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={!canGoPrev}
                    aria-label="Halaman sebelumnya"
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/95 hover:bg-white dark:bg-zinc-900/90 dark:hover:bg-zinc-800 border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200 disabled:opacity-20 disabled:pointer-events-none transition-all shrink-0 shadow-lg cursor-pointer"
                  >
                    <ChevronLeft size={20} />
                  </button>

                  <motion.div
                    key={`mushaf-${normalizedLeftPage}-${effectiveTwoPage ? 'spread' : 'single'}`}
                    initial={{ opacity: 0.75, scale: 0.994 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className={cn(
                      'w-full flex justify-center',
                      effectiveTwoPage && rightPage ? 'items-stretch gap-0' : ''
                    )}
                  >
                    <MushafPageSheet
                      book={book}
                      pageNumber={normalizedLeftPage}
                      numPages={numPages}
                      pageData={leftPageData}
                      ocrData={leftOcrData}
                      loadingPage={loadingCurrentPage && !leftPageData}
                      pdfDoc={pdfDoc}
                      fontSize={fontSize}
                      paperTheme={paperTheme}
                      formatLabel={formatLabel}
                      searchQuery={searchQuery}
                      isSpreadSide={effectiveTwoPage && rightPage ? 'left' : 'single'}
                      preferScan={preferScanByPage[normalizedLeftPage]}
                      onToggleScanView={handleToggleScanView}
                      onSwitchToOriginal={(pg) => {
                        setCurrentPage(pg);
                        setReaderFormat('original');
                      }}
                    />

                    {effectiveTwoPage && rightPage && (
                      <MushafPageSheet
                        book={book}
                        pageNumber={rightPage}
                        numPages={numPages}
                        pageData={rightPageData}
                        ocrData={rightOcrData}
                        loadingPage={loadingCurrentPage && !rightPageData}
                        pdfDoc={pdfDoc}
                        fontSize={fontSize}
                        paperTheme={paperTheme}
                        formatLabel={formatLabel}
                        searchQuery={searchQuery}
                        isSpreadSide="right"
                        preferScan={preferScanByPage[rightPage]}
                        onToggleScanView={handleToggleScanView}
                        onSwitchToOriginal={(pg) => {
                          setCurrentPage(pg);
                          setReaderFormat('original');
                        }}
                      />
                    )}
                  </motion.div>

                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    aria-label="Halaman berikutnya"
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/95 hover:bg-white dark:bg-zinc-900/90 dark:hover:bg-zinc-800 border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200 disabled:opacity-20 disabled:pointer-events-none transition-all shrink-0 shadow-lg cursor-pointer"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              </div>
            ) : pdfDoc ? (
              /* MODE 2: LEMBAR ASLI (100% Authentic 1:1 Source PDF Pages with Zoom & Smooth Pan) */
              <div
                ref={scrollStageRef}
                className="flex-1 overflow-auto custom-scrollbar px-2 sm:px-4 py-2 sm:py-3 min-h-0"
              >
                <div className="min-w-full min-h-full flex items-center justify-center gap-2 sm:gap-5">
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={!canGoPrev}
                    aria-label="Halaman sebelumnya"
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 p-2.5 sm:p-3 rounded-full bg-white/95 hover:bg-white dark:bg-zinc-900/90 dark:hover:bg-zinc-800 border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200 disabled:opacity-20 disabled:pointer-events-none transition-all shrink-0 shadow-lg cursor-pointer z-10"
                  >
                    <ChevronLeft size={20} />
                  </button>

                  <motion.div
                    key={`orig-${normalizedLeftPage}-${effectiveTwoPage ? 'spread' : 'single'}`}
                    initial={{ opacity: 0.72, scale: 0.992 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="bg-white shadow-[0_18px_50px_rgba(15,23,42,0.16)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.8)] ring-1 ring-slate-300/80 dark:ring-white/10 rounded-sm overflow-hidden flex items-center justify-center shrink-0"
                  >
                    <PdfCanvasPage
                      pdfDoc={pdfDoc}
                      pageNumber={normalizedLeftPage}
                      targetWidth={perPageTargetWidth}
                      targetHeight={perPageTargetHeight}
                      zoomScale={zoomScale}
                      side={effectiveTwoPage && rightPage ? 'left' : 'single'}
                    />

                    {effectiveTwoPage && rightPage && (
                      <>
                        <div
                          aria-hidden="true"
                          className="w-px self-stretch bg-slate-300/80 shrink-0"
                        />
                        <PdfCanvasPage
                          pdfDoc={pdfDoc}
                          pageNumber={rightPage}
                          targetWidth={perPageTargetWidth}
                          targetHeight={perPageTargetHeight}
                          zoomScale={zoomScale}
                          side="right"
                        />
                      </>
                    )}
                  </motion.div>

                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    aria-label="Halaman berikutnya"
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 p-2.5 sm:p-3 rounded-full bg-white/95 hover:bg-white dark:bg-zinc-900/90 dark:hover:bg-zinc-800 border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-200 disabled:opacity-20 disabled:pointer-events-none transition-all shrink-0 shadow-lg cursor-pointer z-10"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Bottom Page Jump & Prev/Next Bar */}
          {numPages > 0 && (
            <footer className="h-14 px-4 flex items-center justify-between sm:justify-center gap-4 shrink-0 bg-[var(--bg-card)] border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={handlePrev}
                disabled={!canGoPrev}
                className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-900 text-xs text-slate-700 dark:text-zinc-200 disabled:opacity-30"
              >
                <ChevronLeft size={14} />
                <span>Prev</span>
              </button>

              <form
                onSubmit={handlePageSubmit}
                className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400"
              >
                <span className="hidden sm:inline">Halaman</span>
                <input
                  type="number"
                  min={1}
                  max={numPages}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={handlePageSubmit}
                  aria-label="Nomor halaman"
                  className="w-12 h-8 text-center rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.08] text-slate-900 dark:text-zinc-100 font-medium tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-500/60"
                />
                <span className="tabular-nums">dari {numPages}</span>
                {effectiveTwoPage && rightPage && (
                  <span className="hidden md:inline text-slate-400 dark:text-zinc-500 tabular-nums ml-1">
                    (Tampilan {normalizedLeftPage}–{rightPage})
                  </span>
                )}
              </form>

              <button
                type="button"
                onClick={handleNext}
                disabled={!canGoNext}
                className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-900 text-xs text-slate-700 dark:text-zinc-200 disabled:opacity-30"
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            </footer>
          )}
        </main>
      </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(readerContent, document.body) : readerContent;
};

export default PdfBookReader;
