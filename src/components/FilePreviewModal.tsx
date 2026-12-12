import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Download, ExternalLink, FileText, Image as ImageIcon,
  ZoomIn, ZoomOut, RotateCcw, Eye, FileSpreadsheet, AlertCircle, Loader2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { downloadAuthenticatedFile } from '../utils/safeDownload';
import { normalizePreviewUrl } from '../utils/favoriteNavigation';

interface FilePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileUrl: string;
  fileName?: string;
  fileType?: string;
  title?: string;
  subtitle?: string;
}

export function detectFileCategory(
  fileUrl: string,
  fileName?: string,
  fileType?: string
): 'image' | 'pdf' | 'document' {
  const mime = (fileType || '').toLowerCase();
  const nameOrUrl = `${fileName || ''} ${fileUrl || ''}`.toLowerCase();

  if (mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|svg)(\?|$)/i.test(nameOrUrl)) {
    return 'image';
  }
  if (mime.includes('pdf') || /\.pdf(\?|$)/i.test(nameOrUrl)) {
    return 'pdf';
  }
  if (fileUrl.includes('res.cloudinary.com') && !/\.(pdf|docx?|xlsx?)(\?|$)/i.test(nameOrUrl)) {
    return 'image';
  }
  return 'document';
}

export function getDownloadHref(fileUrl: string): string {
  if (!fileUrl) return '#';
  if (fileUrl.startsWith('/api/media/')) {
    return fileUrl.includes('?') ? `${fileUrl}&download=1` : `${fileUrl}?download=1`;
  }
  return fileUrl;
}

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

  useEffect(() => {
    setZoom(1);
    setImgError(false);
    setDownloadError(null);
  }, [fileUrl, isOpen]);

  if (!isOpen || !fileUrl) return null;

  const previewTarget = normalizePreviewUrl(fileUrl);
  const category = detectFileCategory(fileUrl, fileName, fileType);
  const downloadHref = getDownloadHref(fileUrl);
  const displayName = fileName || fileUrl.split('/').pop()?.split('?')[0] || 'Lampiran Surat';

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const targetName =
        category === 'pdf' && !/\.pdf$/i.test(displayName)
          ? `${displayName}.pdf`
          : displayName;
      await downloadAuthenticatedFile(downloadHref, targetName, fileType);
    } catch (err: unknown) {
      setDownloadError(err instanceof Error ? err.message : 'Gagal mengunduh berkas.');
    } finally {
      setDownloading(false);
    }
  };

  const content = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[850] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="relative w-full max-w-4xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[90vh]"
        >
          {/* Header */}
          <div className="p-4 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-teal-500/10 text-teal-400 border border-teal-500/20 shrink-0">
                {category === 'image' ? <ImageIcon size={20} /> : <FileText size={20} />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-sm text-[var(--text-main)] truncate">{title}</h3>
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                    {category === 'image' ? 'Gambar' : category === 'pdf' ? 'PDF' : 'Dokumen'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  {subtitle ? `${subtitle} • ` : ''}{displayName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {category === 'image' && (
                <div className="hidden sm:flex items-center gap-1 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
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
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                    title="Perbesar"
                  >
                    <ZoomIn size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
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

              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs shadow-lg shadow-emerald-950/30 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              >
                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                <span>Unduh</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-all"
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

          {/* Body */}
          <div className="flex-1 overflow-auto bg-zinc-950/90 flex items-center justify-center p-3 sm:p-6">
            {category === 'image' && !imgError ? (
              <div className="w-full h-full overflow-auto flex items-center justify-center">
                <img
                  src={fileUrl}
                  alt={displayName}
                  onError={() => setImgError(true)}
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                  className="max-w-full max-h-full object-contain rounded-xl shadow-2xl transition-transform duration-150"
                />
              </div>
            ) : category === 'pdf' && previewTarget.isEmbeddableIframe ? (
              <div className="w-full h-full flex flex-col gap-3">
                <iframe
                  src={previewTarget.embedUrl || fileUrl}
                  title={displayName}
                  className="w-full flex-1 rounded-2xl bg-white border border-zinc-800 shadow-2xl min-h-[400px]"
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
                  <a href={previewTarget.externalUrl || fileUrl} target="_blank" rel="noopener noreferrer" className="text-teal-400 underline font-bold">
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
                      ? 'Dokumen atau folder Google Drive ini tidak dapat disematkan langsung di jendela pratinjau. Klik Buka Langsung untuk membukanya di tab baru atau buka melalui Perpustakaan AI.'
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
