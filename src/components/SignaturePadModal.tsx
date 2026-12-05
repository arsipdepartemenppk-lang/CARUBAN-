import React, { useRef, useState, useEffect } from 'react';
import { PenTool, RotateCcw, Check, X, Shield, Upload, Image as ImageIcon, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { processUploadedSignatureFile } from '../utils/signatureImageUtils';

interface SignaturePadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
  title?: string;
  signatoryName?: string;
  signatoryRole?: string;
}

export const SignaturePadModal: React.FC<SignaturePadModalProps> = ({
  isOpen,
  onClose,
  onSave,
  title = 'Bubuhi Tanda Tangan Digital',
  signatoryName = 'Pengurus Cabang',
  signatoryRole = 'Ketua / Sekretaris'
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [strokeColor, setStrokeColor] = useState('#064e3b'); // Emerald-900 / Dark Green NU
  const [lineWidth] = useState(3);

  // Upload state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && mode === 'draw') {
      const timer = setTimeout(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = lineWidth;
        }
      }, 100);
      setHasDrawn(false);
      return () => clearTimeout(timer);
    }
  }, [isOpen, mode, strokeColor, lineWidth]);

  useEffect(() => {
    if (!isOpen) {
      setUploadedFile(null);
      setUploadedDataUrl(null);
      setUploadError(null);
      setMode('draw');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!uploadedFile) return;
    let active = true;
    setIsProcessingUpload(true);
    setUploadError(null);
    processUploadedSignatureFile(uploadedFile, { removeWhiteBg })
      .then((result) => {
        if (active) setUploadedDataUrl(result);
      })
      .catch((err: unknown) => {
        if (active) {
          setUploadedDataUrl(null);
          setUploadError(err instanceof Error ? err.message : 'Gagal memproses gambar TTD.');
        }
      })
      .finally(() => {
        if (active) setIsProcessingUpload(false);
      });
    return () => {
      active = false;
    };
  }, [uploadedFile, removeWhiteBg]);

  if (!isOpen) return null;

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setUploadedFile(file);
      setUploadError(null);
    }
    e.target.value = '';
  };

  const handleConfirm = () => {
    if (mode === 'upload') {
      if (!uploadedDataUrl) return;
      onSave(uploadedDataUrl);
      onClose();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onSave(dataUrl);
    onClose();
  };

  const canConfirm =
    mode === 'draw' ? hasDrawn : Boolean(uploadedDataUrl) && !isProcessingUpload;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col"
        >
          {/* Header */}
          <div className="p-4 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                {mode === 'draw' ? <PenTool size={18} /> : <Upload size={18} />}
              </div>
              <div>
                <h3 className="font-black text-sm text-[var(--text-main)]">{title}</h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {signatoryName || 'Pejabat Penandatangan'} ({signatoryRole})
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-all"
            >
              <X size={16} />
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setMode('draw')}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'draw'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <PenTool size={13} />
                <span>Gambar Langsung</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('upload')}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'upload'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <Upload size={13} />
                <span>Upload Gambar TTD</span>
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="p-5 space-y-4">
            {mode === 'draw' ? (
              <>
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span className="flex items-center gap-1.5 text-[11px]">
                    <Shield size={13} className="text-emerald-400" />
                    Goreskan tanda tangan di area putih berikut
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStrokeColor('#064e3b')}
                      className={`w-5 h-5 rounded-full border ${strokeColor === '#064e3b' ? 'ring-2 ring-emerald-500' : ''}`}
                      style={{ backgroundColor: '#064e3b' }}
                      title="Tinta Hijau NU"
                    />
                    <button
                      type="button"
                      onClick={() => setStrokeColor('#0f172a')}
                      className={`w-5 h-5 rounded-full border ${strokeColor === '#0f172a' ? 'ring-2 ring-emerald-500' : ''}`}
                      style={{ backgroundColor: '#0f172a' }}
                      title="Tinta Hitam"
                    />
                    <button
                      type="button"
                      onClick={() => setStrokeColor('#1d4ed8')}
                      className={`w-5 h-5 rounded-full border ${strokeColor === '#1d4ed8' ? 'ring-2 ring-emerald-500' : ''}`}
                      style={{ backgroundColor: '#1d4ed8' }}
                      title="Tinta Biru"
                    />
                  </div>
                </div>

                <div className="relative w-full h-56 bg-white rounded-2xl border-2 border-dashed border-emerald-500/40 overflow-hidden shadow-inner cursor-crosshair">
                  <canvas
                    ref={canvasRef}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                    className="w-full h-full block touch-none"
                  />

                  {!hasDrawn && (
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center text-gray-400 gap-1.5 opacity-60">
                      <PenTool size={28} />
                      <span className="text-xs font-serif italic">Tanda tangan di sini</span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <label className="block cursor-pointer">
                  <div className="relative w-full h-48 bg-white rounded-2xl border-2 border-dashed border-emerald-500/40 hover:border-emerald-500 transition-colors overflow-hidden flex flex-col items-center justify-center p-4 text-center">
                    {isProcessingUpload ? (
                      <div className="flex flex-col items-center gap-2 text-emerald-700">
                        <Loader2 size={24} className="animate-spin" />
                        <span className="text-xs font-bold">Memproses gambar tanda tangan...</span>
                      </div>
                    ) : uploadedDataUrl ? (
                      <img
                        src={uploadedDataUrl}
                        alt="Pratinjau TTD Terunggah"
                        className="max-h-36 max-w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-zinc-500">
                        <div className="p-3 rounded-2xl bg-emerald-50 text-emerald-600">
                          <ImageIcon size={24} />
                        </div>
                        <p className="text-xs font-bold text-zinc-700">
                          Klik untuk memilih gambar tanda tangan
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Format PNG, JPG, WebP, atau SVG (Maks. 5 MB)
                        </p>
                      </div>
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </label>

                {uploadError && (
                  <p className="text-[11px] font-semibold text-rose-400">{uploadError}</p>
                )}

                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-[var(--text-main)]">
                    <input
                      type="checkbox"
                      checked={removeWhiteBg}
                      onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                      className="rounded accent-emerald-500 w-4 h-4"
                    />
                    <span>Hapus latar belakang putih otomatis (transparan)</span>
                  </label>
                  {uploadedFile && (
                    <span className="text-[10px] font-mono text-[var(--text-muted)] truncate max-w-[140px]">
                      {uploadedFile.name}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              {mode === 'draw' ? (
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold flex items-center gap-1.5 transition-all"
                >
                  <RotateCcw size={13} /> Bersihkan
                </button>
              ) : (
                <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 transition-all">
                  <Upload size={13} /> {uploadedFile ? 'Ganti File' : 'Pilih File'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </label>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 hover:bg-zinc-700 text-xs font-bold transition-all"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!canConfirm}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-950 transition-all active:scale-95"
                >
                  <Check size={14} /> Pasang Tanda Tangan
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
