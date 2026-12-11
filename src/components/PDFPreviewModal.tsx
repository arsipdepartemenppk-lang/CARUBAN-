import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Download, Eye, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { resolveOfficialPaperSpec, type LetterPaperSpec } from '../utils/letterPaperRules';

interface PDFPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPrint: () => void;
  onDownloadPdf?: () => void | Promise<void>;
  isDownloadingPdf?: boolean;
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  letterContentRef: React.RefObject<HTMLDivElement>;
  letterTitle?: string;
  letterNumber?: string;
  isAuthorityViolated?: boolean;
  paperSpec?: LetterPaperSpec;
}

const MM_TO_PX = 3.7795275591;

export const PDFPreviewModal: React.FC<PDFPreviewModalProps> = ({
  isOpen,
  onClose,
  onPrint,
  onDownloadPdf,
  isDownloadingPdf = false,
  organisasi,
  letterContentRef,
  letterTitle = 'Surat Resmi',
  letterNumber = '',
  isAuthorityViolated = false,
  paperSpec,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [sheetHeight, setSheetHeight] = useState(1123);

  const activePaperSpec =
    paperSpec ||
    resolveOfficialPaperSpec({
      organisasi,
      templateName: letterTitle,
    });

  const paperWidthPx = Math.round(activePaperSpec.widthMm * MM_TO_PX);
  const paperHeightPx = Math.round(activePaperSpec.heightMm * MM_TO_PX);

  useEffect(() => {
    if (!isOpen) return;
    const updateMetrics = () => {
      const vp = viewportRef.current;
      const sh = sheetRef.current;
      if (vp) {
        const availW = Math.max(280, vp.clientWidth - 32);
        setScale(Math.min(1, availW / paperWidthPx));
      }
      if (sh) {
        setSheetHeight(Math.max(paperHeightPx, sh.scrollHeight));
      }
    };
    updateMetrics();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateMetrics) : null;
    if (ro && viewportRef.current) ro.observe(viewportRef.current);
    if (ro && sheetRef.current) ro.observe(sheetRef.current);
    window.addEventListener('resize', updateMetrics);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [isOpen, paperWidthPx, paperHeightPx]);

  if (!isOpen) return null;

  const content = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[850] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="relative w-full max-w-5xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[92vh]"
        >
          {/* Modal Header */}
          <div className="p-4 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                <Eye size={20} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-black text-sm text-[var(--text-main)] truncate">
                    Pratinjau Cetak / PDF Resmi ({activePaperSpec.label})
                  </h3>
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
                    Standar PP {organisasi} · {activePaperSpec.dimensionText}
                  </span>
                </div>
                {letterNumber && (
                  <p className="font-mono text-xs text-zinc-400 truncate max-w-md mt-0.5">
                    {letterNumber}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onDownloadPdf && (
                <button
                  type="button"
                  onClick={() => void onDownloadPdf()}
                  disabled={isAuthorityViolated || isDownloadingPdf}
                  className={
                    isAuthorityViolated
                      ? "px-4 py-2 rounded-xl bg-red-950/80 border border-red-500/50 text-red-300 font-bold text-xs flex items-center gap-1.5 cursor-not-allowed opacity-80"
                      : "px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs shadow-lg shadow-emerald-950 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  }
                >
                  <Download size={15} />
                  <span>{isAuthorityViolated ? 'Diblokir' : isDownloadingPdf ? 'Mengunduh...' : 'Unduh PDF'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onPrint}
                disabled={isAuthorityViolated}
                className={
                  isAuthorityViolated
                    ? "px-3.5 py-2 rounded-xl bg-red-950/80 border border-red-500/50 text-red-300 font-bold text-xs flex items-center gap-1.5 cursor-not-allowed opacity-80"
                    : "px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:bg-[var(--bg-app)] text-[var(--text-main)] font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                }
              >
                <Printer size={15} /> {isAuthorityViolated ? 'Penerbitan Diblokir' : 'Cetak'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-all"
                aria-label="Tutup pratinjau"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Modal Sheet Preview Container (1:1 Official Paper Aspect & 20mm Margins) */}
          <div
            ref={viewportRef}
            className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 bg-zinc-950 custom-scrollbar flex justify-center"
          >
            <div
              className="mx-auto shrink-0"
              style={{
                width: `${Math.round(paperWidthPx * scale)}px`,
                height: `${Math.round(sheetHeight * scale)}px`,
              }}
            >
              <div
                ref={sheetRef}
                className={cn(
                  "bg-white text-black shadow-2xl border border-gray-300 origin-top-left",
                  organisasi === 'IPPNU' ? "font-serif" : "font-sans"
                )}
                style={{
                  width: `${paperWidthPx}px`,
                  minHeight: `${paperHeightPx}px`,
                  padding: '53px 76px 68px 76px',
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                  fontFamily:
                    organisasi === 'IPPNU'
                      ? "'Times New Roman', Times, serif"
                      : 'Arial, Helvetica, sans-serif',
                }}
              >
                {letterContentRef.current ? (
                  <div
                    dangerouslySetInnerHTML={{ __html: letterContentRef.current.innerHTML }}
                    className="preview-sheet-rendered pb-2"
                  />
                ) : (
                  <div className="text-center py-20 text-gray-400 text-sm">
                    Sedang memuat pratinjau dokumen...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Modal Footer Info */}
          <div className="p-3 bg-[var(--bg-app)] border-t border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 shrink-0">
            <span className="flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
              {activePaperSpec.regulationNote}
            </span>
            <span className="text-zinc-300 font-mono">
              {activePaperSpec.dimensionText} ({activePaperSpec.label})
            </span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
