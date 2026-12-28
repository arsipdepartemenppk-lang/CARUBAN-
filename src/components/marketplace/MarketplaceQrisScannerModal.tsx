import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { parseQrisPayload, type ParsedQrisResult } from '../../utils/qrisParser';
import { playMarketplaceSound } from '../../utils/marketplaceAudioNotifications';
import { formatRupiah } from '../../types/marketplacePayment';
import { cn } from '../../lib/utils';

interface MarketplaceQrisScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  expectedAmountRp?: number;
  expectedMerchantName?: string;
  orderId?: string;
  onQrRecognized?: (parsed: ParsedQrisResult) => void;
}

export const MarketplaceQrisScannerModal: React.FC<MarketplaceQrisScannerModalProps> = ({
  isOpen,
  onClose,
  expectedAmountRp,
  expectedMerchantName,
  orderId,
  onQrRecognized,
}) => {
  const uniqueSuffix = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const readerElementId = `mkt-qris-reader-${uniqueSuffix}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ParsedQrisResult | null>(null);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors when camera already stopped
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  const handleDecodedText = (decoded: string) => {
    void stopCamera();
    const parsed = parseQrisPayload(decoded);
    setScanResult(parsed);
    if (parsed.isValid) {
      playMarketplaceSound('qris_scan');
      onQrRecognized?.(parsed);
    } else {
      playMarketplaceSound('payment_failed');
    }
  };

  const startCamera = () => {
    setScanError(null);
    window.setTimeout(async () => {
      try {
        if (!document.getElementById(readerElementId)) return;
        if (!scannerRef.current) {
          scannerRef.current = new Html5Qrcode(readerElementId, {
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            verbose: false,
          });
        }
        await scannerRef.current.start(
          { facingMode },
          { fps: 12, qrbox: { width: 220, height: 220 } },
          (decoded) => handleDecodedText(decoded),
          () => {}
        );
        setIsScanning(true);
      } catch {
        setScanError(
          'Kamera tidak dapat diakses. Berikan izin kamera di browser atau gunakan tombol Unggah Gambar QRIS.'
        );
        setIsScanning(false);
      }
    }, 200);
  };

  useEffect(() => {
    if (!isOpen) {
      void stopCamera();
      setScanResult(null);
      setScanError(null);
      return;
    }
    startCamera();
    return () => {
      void stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError(null);
    try {
      const dummyId = `mkt-qris-file-${uniqueSuffix}`;
      let dummyEl = document.getElementById(dummyId);
      if (!dummyEl) {
        dummyEl = document.createElement('div');
        dummyEl.id = dummyId;
        dummyEl.style.display = 'none';
        document.body.appendChild(dummyEl);
      }
      const fileScanner = new Html5Qrcode(dummyId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      const decoded = await fileScanner.scanFile(file, true);
      fileScanner.clear();
      handleDecodedText(decoded);
    } catch {
      playMarketplaceSound('payment_failed');
      setScanError('Tidak menemukan kode QRIS pada gambar. Pastikan gambar jelas dan tidak terpotong.');
    }
  };

  if (!isOpen) return null;

  const amountMatchesExpected =
    scanResult?.isValid &&
    typeof expectedAmountRp === 'number' &&
    expectedAmountRp > 0 &&
    typeof scanResult.amountRp === 'number' &&
    scanResult.amountRp > 0
      ? scanResult.amountRp === expectedAmountRp
      : null;

  return (
    <div
      className="fixed inset-0 z-[1150] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl overflow-hidden text-[var(--text-main)] flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <QrCode size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">Scan Kode Pembayaran QRIS</h3>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {orderId ? `Tagihan ${orderId}` : 'Verifikasi merchant & nominal QRIS toko'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemindai QRIS"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
          {typeof expectedAmountRp === 'number' && expectedAmountRp > 0 && (
            <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/25 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase">
                  Tagihan Pesanan
                </p>
                <p className="font-bold truncate">
                  {expectedMerchantName || 'Marketplace Pimpinan'}
                </p>
              </div>
              <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                {formatRupiah(expectedAmountRp)}
              </p>
            </div>
          )}

          {/* Camera Viewport */}
          {!scanResult && (
            <div className="space-y-3">
              <div className="relative rounded-2xl overflow-hidden border border-[var(--border-main)] bg-zinc-950 min-h-[240px] flex items-center justify-center">
                <div id={readerElementId} className="w-full" />
                {!isScanning && !scanError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-400 gap-2 p-4 text-center">
                    <Camera size={26} className="text-emerald-500 animate-pulse" />
                    <p className="text-[11px]">Menyiapkan kamera pemindai QRIS...</p>
                  </div>
                )}
              </div>

              {scanError && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-start gap-2 text-[11px]">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void stopCamera().then(() =>
                      setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                    );
                  }}
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Balik Kamera</span>
                </button>
                <label className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  <ImagePlus size={14} />
                  <span>Upload Gambar QR</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Scan Result Card */}
          {scanResult && (
            <div className="space-y-3">
              <div
                className={cn(
                  'p-4 rounded-2xl border space-y-2',
                  scanResult.isValid
                    ? 'bg-emerald-500/10 border-emerald-500/35'
                    : 'bg-rose-500/10 border-rose-500/35'
                )}
              >
                <div className="flex items-start gap-2.5">
                  {scanResult.isValid ? (
                    <CheckCircle2
                      size={20}
                      className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                    />
                  ) : (
                    <XCircle size={20} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p
                      className={cn(
                        'font-black text-sm',
                        scanResult.isValid
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      )}
                    >
                      {scanResult.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-main)] leading-relaxed">
                      {scanResult.summary}
                    </p>
                    {scanResult.acquirerDomain && (
                      <p className="text-[10px] font-mono text-[var(--text-muted)]">
                        Kanal QRIS: {scanResult.acquirerDomain}
                      </p>
                    )}
                    {scanResult.crcValid && (
                      <p className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck size={12} /> CRC-16 EMVCo Terverifikasi
                      </p>
                    )}
                  </div>
                </div>

                {amountMatchesExpected === false && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] font-semibold">
                    Perhatian: nominal dinamis QR ({formatRupiah(scanResult.amountRp || 0)}) berbeda dari tagihan ({formatRupiah(expectedAmountRp || 0)}).
                  </div>
                )}
                {amountMatchesExpected === true && (
                  <div className="p-2.5 rounded-xl bg-emerald-600/15 border border-emerald-600/30 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold">
                    Nominal pada QRIS sesuai persis dengan tagihan pesanan!
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setScanResult(null);
                    setScanError(null);
                    startCamera();
                  }}
                  className="h-9 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>Scan Ulang</span>
                </button>
                {scanResult.paymentUrl && (
                  <a
                    href={scanResult.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink size={13} />
                    <span>Buka Tautan Pembayaran</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer ml-auto"
                >
                  {scanResult.isValid ? 'Lanjut Upload Bukti' : 'Tutup'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
