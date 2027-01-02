import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import {
  X, Download, ExternalLink, FileText, Image as ImageIcon,
  ZoomIn, ZoomOut, RotateCcw, Eye, FileSpreadsheet, AlertCircle, Loader2,
  ChevronLeft, ChevronRight
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { downloadAuthenticatedFile, triggerBlobDownload } from '../utils/safeDownload';
import { normalizePreviewUrl } from '../utils/favoriteNavigation';
import { hasPdfMagicHeader, isUnexpectedTextPayload } from '../utils/archivePdfLoader';
import { rememberSpBytes } from '../utils/spClientCache';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

interface FilePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileUrl: string;
  fileName?: string;
  fileType?: string;
  title?: string;
  subtitle?: string;
}

export type PreviewFileCategory = 'image' | 'pdf' | 'document';

export function detectFileCategory(
  fileUrl: string,
  fileName?: string,
  fileType?: string
): PreviewFileCategory {
  const mime = (fileType || '').toLowerCase().trim();
  const url = (fileUrl || '').toLowerCase().trim();
  const name = (fileName || '').toLowerCase().trim();

  const imgExtRe = /\.(jpe?g|png|gif|webp|bmp|svg)(\?|#|$)/i;
  const pdfExtRe = /\.pdf(\?|#|$)/i;
  const docExtRe = /\.(pdf|docx?|xlsx?)(\?|#|$)/i;

  if (
    mime.startsWith('image/') ||
    url.startsWith('data:image/') ||
    imgExtRe.test(name) ||
    imgExtRe.test(url)
  ) {
    return 'image';
  }
  if (
    mime.includes('pdf') ||
    url.startsWith('data:application/pdf') ||
    pdfExtRe.test(name) ||
    pdfExtRe.test(url)
  ) {
    return 'pdf';
  }
  if (url.includes('res.cloudinary.com') && !docExtRe.test(name) && !docExtRe.test(url)) {
    return 'image';
  }
  return 'document';
}

export function isSameOriginMediaUrl(rawUrl: string): boolean {
  const url = (rawUrl || '').trim();
  if (!url || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('//')) {
    return false;
  }
  if (url.startsWith('/')) {
    return true;
  }
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(url, window.location.origin);
      return parsed.origin === window.location.origin;
    } catch {
      return false;
    }
  }
  return false;
}

export function getDownloadHref(fileUrl: string): string {
  if (!fileUrl) return '#';
  if (fileUrl.startsWith('/api/media/')) {
    return fileUrl.includes('?') ? `${fileUrl}&download=1` : `${fileUrl}?download=1`;
  }
  return fileUrl;
}

function decodeDataUrlBytes(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const isBase64 = /;base64/i.test(meta);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  try {
    if (isBase64) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { bytes, mime };
    }
    const decoded = decodeURIComponent(payload);
    return { bytes: new TextEncoder().encode(decoded), mime };
  } catch {
    return null;
  }
}

interface PdfCanvasPageProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  containerWidth: number;
}

const PdfCanvasPage: React.FC<PdfCanvasPageProps> = ({
  pdfDoc,
  pageNumber,
  zoom,
  containerWidth,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pageError, setPageError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    setPageError(false);

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = Math.max(260, Math.min(containerWidth - 24, 960));
        const fitScale = targetWidth / baseViewport.width;
        const effectiveScale = Math.max(0.4, Math.min(4, fitScale * zoom));
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        const viewport = page.getViewport({ scale: effectiveScale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        return renderTask.promise;
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.name === 'RenderingCancelledException') return;
        setPageError(true);
      });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation race
      }
    };
  }, [pdfDoc, pageNumber, zoom, containerWidth]);

  if (pageError) {
    return (
      <div className="shrink-0 w-full max-w-xl mx-auto p-6 rounded-2xl bg-zinc-900 border border-zinc-800 text-center text-xs text-zinc-400">
        Halaman {pageNumber} gagal dirender. Silakan unduh berkas untuk membukanya.
      </div>
    );
  }

  return (
    <div className="shrink-0 flex flex-col items-center gap-1.5 mx-auto">
      <div className="bg-white rounded-xl shadow-2xl overflow-hidden border border-zinc-800/60">
        <canvas ref={canvasRef} className="block max-w-none" />
      </div>
    </div>
  );
};

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  isOpen,
  onClose,
  fileUrl,
  fileName,
  fileType,
  title = 'Pratinjau Dokumen Surat',
  subtitle
}) => {
  const [zoom, setZoom] = useState(1);
  const [imgError, setImgError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [resolvedCategory, setResolvedCategory] = useState<PreviewFileCategory>('document');
  const [resolvedMime, setResolvedMime] = useState<string>('');
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [cachedBytes, setCachedBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfNumPages, setPdfNumPages] = useState(0);
  const [pdfFallbackIframe, setPdfFallbackIframe] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(760);

  useEffect(() => {
    if (!isOpen) return;
    const measure = () => {
      if (bodyRef.current) {
        setContainerWidth(Math.max(280, bodyRef.current.clientWidth));
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    setZoom(1);
    setImgError(false);
    setDownloadError(null);
    setProbeError(null);
    setPdfPage(1);
    setPdfNumPages(0);
    setPdfFallbackIframe(false);
    setCachedBytes(null);
    setResolvedMime(fileType || '');

    const initialCategory = detectFileCategory(fileUrl, fileName, fileType);
    setResolvedCategory(initialCategory);

    if (!isOpen || !fileUrl) {
      setLoadingPreview(false);
      return;
    }

    const previewTarget = normalizePreviewUrl(fileUrl);
    if (previewTarget.isGoogleDriveLink) {
      setLoadingPreview(false);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    let activeLoadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const abortController = new AbortController();

    const loadPdfFromBytes = async (bytes: Uint8Array) => {
      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
      activeLoadingTask = loadingTask;
      const doc = await loadingTask.promise;
      if (cancelled) {
        await loadingTask.destroy().catch(() => {});
        return;
      }
      setPdfDoc(doc);
      setPdfNumPages(doc.numPages);
      setPdfPage(1);
    };

    const runLoad = async () => {
      // Handle data: URLs directly (PDF via pdfjs, image via <img>)
      if (fileUrl.startsWith('data:')) {
        if (initialCategory === 'pdf') {
          setLoadingPreview(true);
          const decoded = decodeDataUrlBytes(fileUrl);
          if (!decoded) {
            if (!cancelled) {
              setProbeError('Data PDF tidak dapat dibaca. Silakan unggah ulang berkas.');
              setLoadingPreview(false);
            }
            return;
          }
          setCachedBytes(decoded.bytes);
          setResolvedMime(decoded.mime);
          rememberSpBytes(fileUrl, decoded.bytes, decoded.mime, fileName || 'surat_pengesahan.pdf');
          try {
            await loadPdfFromBytes(decoded.bytes);
          } catch {
            if (!cancelled) setPdfFallbackIframe(true);
          } finally {
            if (!cancelled) setLoadingPreview(false);
          }
        }
        return;
      }

      // Same-origin media/storage URLs: probe status, content-type, and magic bytes
      if (isSameOriginMediaUrl(fileUrl)) {
        setLoadingPreview(true);
        try {
          const res = await fetch(fileUrl, {
            credentials: 'include',
            signal: abortController.signal,
          });
          if (cancelled) return;

          if (!res.ok) {
            if (res.status === 404) {
              setProbeError(
                'Berkas tidak ditemukan di penyimpanan server. Silakan unggah ulang berkas SP pada menu Edit.'
              );
            } else if (res.status === 401 || res.status === 403) {
              setProbeError(
                'Akses ke berkas ditolak atau sesi login telah berakhir. Silakan muat ulang halaman atau masuk kembali.'
              );
            } else {
              setProbeError(
                `Gagal memuat berkas dari server (HTTP ${res.status}). Silakan coba lagi atau unduh berkas.`
              );
            }
            return;
          }

          const ct = (res.headers.get('content-type') || '').toLowerCase();
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (cancelled) return;

          if (bytes.byteLength === 0) {
            setProbeError('Berkas di server kosong. Silakan unggah ulang berkas SP.');
            return;
          }

          if (isUnexpectedTextPayload(ct, bytes)) {
            setProbeError(
              'Server mengembalikan halaman HTML bukan berkas dokumen. Kemungkinan sesi cookie perlu diperbarui atau berkas belum tersedia di server.'
            );
            return;
          }

          setCachedBytes(bytes);
          setResolvedMime(ct || fileType || '');
          rememberSpBytes(fileUrl, bytes, ct || fileType || 'application/pdf', fileName || 'surat_pengesahan.pdf');

          if (ct.startsWith('image/')) {
            const blob = new Blob([bytes], { type: ct });
            createdObjectUrl = URL.createObjectURL(blob);
            setObjectUrl(createdObjectUrl);
            setResolvedCategory('image');
            return;
          }

          if (ct.includes('pdf') || hasPdfMagicHeader(bytes)) {
            setResolvedCategory('pdf');
            try {
              await loadPdfFromBytes(bytes);
            } catch {
              if (!cancelled) {
                const blob = new Blob([bytes], { type: 'application/pdf' });
                createdObjectUrl = URL.createObjectURL(blob);
                setObjectUrl(createdObjectUrl);
                setPdfFallbackIframe(true);
              }
            }
            return;
          }

          // Other document types (.doc/.docx/zip/etc.)
          if (initialCategory === 'image') {
            setResolvedCategory('document');
          } else {
            setResolvedCategory('document');
          }
        } catch (err: any) {
          if (cancelled || err?.name === 'AbortError') return;
          setProbeError(
            'Gagal menghubungi server untuk memuat berkas. Periksa koneksi lalu coba lagi.'
          );
        } finally {
          if (!cancelled) setLoadingPreview(false);
        }
        return;
      }

      // Blob URL PDF: render with pdfjs when possible
      if (fileUrl.startsWith('blob:') && initialCategory === 'pdf') {
        setLoadingPreview(true);
        try {
          const res = await fetch(fileUrl, { signal: abortController.signal });
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (cancelled) return;
          setCachedBytes(bytes);
          rememberSpBytes(fileUrl, bytes, fileType || 'application/pdf', fileName || 'surat_pengesahan.pdf');
          await loadPdfFromBytes(bytes);
        } catch {
          if (!cancelled) setPdfFallbackIframe(true);
        } finally {
          if (!cancelled) setLoadingPreview(false);
        }
      }
    };

    runLoad();

    return () => {
      cancelled = true;
      abortController.abort();
      setPdfDoc(null);
      setObjectUrl(null);
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
      if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(() => {});
      }
    };
  }, [fileUrl, fileName, fileType, isOpen]);

  if (!isOpen || !fileUrl) return null;

  const previewTarget = normalizePreviewUrl(fileUrl);
  const downloadHref = getDownloadHref(fileUrl);
  const displayName = fileName || fileUrl.split('/').pop()?.split('?')[0] || 'Lampiran Surat';
  const isSinglePagePdfMode = pdfNumPages > 12;
  const effectiveImageSrc = objectUrl || fileUrl;
  const canZoom =
    (resolvedCategory === 'image' && !imgError && !probeError) ||
    (resolvedCategory === 'pdf' && Boolean(pdfDoc) && !probeError);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      let targetName = displayName;
      if (resolvedCategory === 'pdf' && !/\.pdf$/i.test(targetName)) {
        targetName = `${targetName.replace(/\.(jpe?g|png|webp|gif|bmp)$/i, '')}.pdf`;
      } else if (resolvedCategory === 'image' && /\.pdf$/i.test(targetName)) {
        const ext = resolvedMime.includes('png')
          ? 'png'
          : resolvedMime.includes('webp')
          ? 'webp'
          : resolvedMime.includes('gif')
          ? 'gif'
          : 'jpg';
        targetName = targetName.replace(/\.pdf$/i, `.${ext}`);
      }

      if (cachedBytes && cachedBytes.byteLength > 0) {
        triggerBlobDownload(
          cachedBytes,
          targetName,
          resolvedMime || (resolvedCategory === 'pdf' ? 'application/pdf' : 'application/octet-stream')
        );
      } else {
        await downloadAuthenticatedFile(downloadHref, targetName, resolvedMime || fileType);
      }
    } catch (err: unknown) {
      setDownloadError(err instanceof Error ? err.message : 'Gagal mengunduh berkas.');
    } finally {
      setDownloading(false);
    }
  };

  const showGoogleDriveIframe =
    previewTarget.isGoogleDriveLink &&
    previewTarget.isEmbeddableIframe &&
    resolvedCategory !== 'image';

  const content = (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[850] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="relative w-full max-w-4xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[92dvh] sm:h-[90vh]"
        >
          {/* Header */}
          <div className="p-3.5 sm:p-4 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-2xl bg-teal-500/10 text-teal-400 border border-teal-500/20 shrink-0">
                {resolvedCategory === 'image' ? <ImageIcon size={20} /> : <FileText size={20} />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-sm text-[var(--text-main)] truncate">{title}</h3>
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                    {resolvedCategory === 'image'
                      ? 'Gambar'
                      : resolvedCategory === 'pdf'
                      ? 'PDF'
                      : previewTarget.isGoogleDriveLink
                      ? 'Drive'
                      : 'Dokumen'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  {subtitle ? `${subtitle} • ` : ''}
                  {displayName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {canZoom && (
                <div className="hidden md:flex items-center gap-1 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                    title="Perkecil"
                  >
                    <ZoomOut size={15} />
                  </button>
                  <span className="text-[10px] font-mono font-bold px-1.5 text-[var(--text-muted)]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                    title="Perbesar"
                  >
                    <ZoomIn size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                    title="Reset Zoom"
                  >
                    <RotateCcw size={14} />
                  </button>
                </div>
              )}

              <a
                href={previewTarget.externalUrl || fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-teal-500/40 text-[var(--text-main)] font-bold text-xs flex items-center gap-1.5 transition-all"
                title="Buka di Tab Baru"
              >
                <ExternalLink size={14} className="text-teal-400" />
                <span className="hidden sm:inline">Buka</span>
              </a>

              {!previewTarget.isGoogleDriveLink && (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={downloading || (Boolean(probeError) && !cachedBytes)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs shadow-lg shadow-emerald-950/30 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                >
                  {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span className="hidden sm:inline">Unduh</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-all cursor-pointer"
                aria-label="Tutup pratinjau"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {downloadError && (
            <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2 shrink-0">
              <span>{downloadError}</span>
              <button type="button" onClick={() => setDownloadError(null)} className="p-0.5 hover:opacity-75 cursor-pointer">
                <X size={14} />
              </button>
            </div>
          )}

          {/* PDF page & mobile zoom toolbar */}
          {resolvedCategory === 'pdf' && pdfDoc && !probeError && (
            <div className="px-4 py-2 bg-[var(--bg-app)]/80 border-b border-[var(--border-main)] flex items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center gap-1.5">
                {isSinglePagePdfMode ? (
                  <>
                    <button
                      type="button"
                      disabled={pdfPage <= 1}
                      onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] disabled:opacity-40 cursor-pointer"
                      aria-label="Halaman sebelumnya"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="font-mono font-bold text-[11px] px-2 text-[var(--text-main)]">
                      Hal. {pdfPage} / {pdfNumPages}
                    </span>
                    <button
                      type="button"
                      disabled={pdfPage >= pdfNumPages}
                      onClick={() => setPdfPage((p) => Math.min(pdfNumPages, p + 1))}
                      className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] disabled:opacity-40 cursor-pointer"
                      aria-label="Halaman berikutnya"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </>
                ) : (
                  <span className="font-mono font-bold text-[11px] text-[var(--text-muted)]">
                    {pdfNumPages} Halaman PDF
                  </span>
                )}
              </div>

              <div className="flex md:hidden items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] cursor-pointer"
                  aria-label="Perkecil"
                >
                  <ZoomOut size={14} />
                </button>
                <span className="text-[10px] font-mono font-bold px-1 text-[var(--text-muted)]">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] cursor-pointer"
                  aria-label="Perbesar"
                >
                  <ZoomIn size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Body */}
          <div
            ref={bodyRef}
            className={`flex-1 overflow-auto bg-zinc-950/90 flex justify-center p-3 sm:p-5 ${
              resolvedCategory === 'pdf' && pdfDoc && !isSinglePagePdfMode
                ? 'items-start'
                : 'items-center'
            }`}
          >
            {loadingPreview ? (
              <div className="flex flex-col items-center gap-3 text-center py-12">
                <Loader2 size={32} className="animate-spin text-teal-400" />
                <p className="text-xs font-bold text-zinc-300">Memuat pratinjau dokumen...</p>
              </div>
            ) : probeError ? (
              <div className="max-w-md w-full bg-[var(--bg-card)] border border-rose-500/30 rounded-3xl p-7 text-center space-y-4 shadow-2xl">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-400 flex items-center justify-center mx-auto">
                  <AlertCircle size={28} />
                </div>
                <div className="space-y-1.5">
                  <h4 className="font-black text-base text-[var(--text-main)]">
                    Pratinjau Tidak Tersedia
                  </h4>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{probeError}</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <a
                    href={previewTarget.externalUrl || fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-teal-500/40 text-[var(--text-main)] font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
                  >
                    <ExternalLink size={14} /> Buka di Tab Baru
                  </a>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-2.5 px-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs transition-all cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : resolvedCategory === 'image' && !imgError ? (
              <div className="w-full h-full overflow-auto flex items-center justify-center">
                <img
                  src={effectiveImageSrc}
                  alt={displayName}
                  onError={() => setImgError(true)}
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                  className="max-w-full max-h-full object-contain rounded-xl shadow-2xl transition-transform duration-150"
                />
              </div>
            ) : showGoogleDriveIframe ? (
              <div className="w-full h-full flex flex-col gap-2.5">
                <iframe
                  src={previewTarget.embedUrl}
                  title={displayName}
                  className="w-full flex-1 rounded-2xl bg-white border border-zinc-800 shadow-2xl min-h-[380px]"
                  allow="autoplay"
                />
                <p className="text-[11px] text-zinc-400 text-center">
                  Jika pratinjau Google Drive tidak tampil langsung (akses terbatas), gunakan{' '}
                  <a
                    href={previewTarget.externalUrl || fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-teal-400 underline font-bold"
                  >
                    Buka di Tab Baru
                  </a>.
                </p>
              </div>
            ) : resolvedCategory === 'pdf' && pdfDoc ? (
              <div className="w-full flex flex-col items-center gap-5 py-1">
                {isSinglePagePdfMode ? (
                  <PdfCanvasPage
                    pdfDoc={pdfDoc}
                    pageNumber={pdfPage}
                    zoom={zoom}
                    containerWidth={containerWidth}
                  />
                ) : (
                  Array.from({ length: pdfNumPages }, (_, idx) => (
                    <div key={idx + 1} className="shrink-0 flex flex-col items-center gap-1.5">
                      {pdfNumPages > 1 && (
                        <span className="text-[10px] font-bold tracking-wide text-zinc-400 bg-zinc-900/90 border border-zinc-800 rounded-md px-2 py-0.5">
                          Halaman {idx + 1} dari {pdfNumPages}
                        </span>
                      )}
                      <PdfCanvasPage
                        pdfDoc={pdfDoc}
                        pageNumber={idx + 1}
                        zoom={zoom}
                        containerWidth={containerWidth}
                      />
                    </div>
                  ))
                )}
              </div>
            ) : resolvedCategory === 'pdf' && previewTarget.isEmbeddableIframe && (pdfFallbackIframe || !isSameOriginMediaUrl(fileUrl)) ? (
              <div className="w-full h-full flex flex-col gap-2.5">
                <iframe
                  src={objectUrl || previewTarget.embedUrl || fileUrl}
                  title={displayName}
                  className="w-full flex-1 rounded-2xl bg-white border border-zinc-800 shadow-2xl min-h-[380px]"
                />
                <p className="text-[11px] text-zinc-400 text-center">
                  Jika pratinjau tidak tampil langsung, gunakan tombol{' '}
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="text-emerald-400 underline font-bold cursor-pointer"
                  >
                    Unduh
                  </button>{' '}
                  atau{' '}
                  <a
                    href={previewTarget.externalUrl || fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-teal-400 underline font-bold"
                  >
                    Buka di Tab Baru
                  </a>.
                </p>
              </div>
            ) : (
              <div className="max-w-md w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-8 text-center space-y-5 shadow-2xl">
                <div className="w-16 h-16 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-teal-400 flex items-center justify-center mx-auto">
                  {imgError ? <AlertCircle size={32} /> : <FileSpreadsheet size={32} />}
                </div>
                <div className="space-y-1.5">
                  <h4 className="font-black text-base text-[var(--text-main)] break-words">
                    {displayName}
                  </h4>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {imgError
                      ? 'Pratinjau gambar gagal dimuat langsung, silakan unduh atau buka di tab baru.'
                      : previewTarget.isGoogleDriveLink
                      ? 'Dokumen atau folder Google Drive ini tidak dapat disematkan langsung di jendela pratinjau. Klik Buka Langsung untuk membukanya di tab baru.'
                      : 'Format berkas dokumen ini (.doc / .docx / arsip) dapat langsung diunduh atau dibuka dengan aplikasi pembaca dokumen Anda.'}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                  {!previewTarget.isGoogleDriveLink && (
                    <button
                      type="button"
                      onClick={handleDownload}
                      disabled={downloading}
                      className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Unduh Berkas
                    </button>
                  )}
                  <a
                    href={previewTarget.externalUrl || fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-3 px-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-teal-500/50 text-[var(--text-main)] font-bold text-xs flex items-center justify-center gap-2 transition-all"
                  >
                    <Eye size={16} /> Buka Langsung
                  </a>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

