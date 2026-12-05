import React, { useState } from 'react';
import {
  Download,
  X,
  Smartphone,
  CheckCircle2,
  Share2,
  PlusSquare,
  ShieldCheck,
  Monitor,
  Check,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { cn } from '../lib/utils';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CARUBAN_LOGO_URL = '/assets/caruban-logo-mark-dark.png';

const detectInitialPlatform = (): 'android' | 'ios' | 'desktop' => {
  if (typeof navigator === 'undefined') return 'android';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
};

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({ isOpen, onClose }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [activePlatform, setActivePlatform] = useState<'android' | 'ios' | 'desktop'>(
    detectInitialPlatform
  );
  const [installing, setInstalling] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleDirectInstall = async () => {
    setInstalling(true);
    try {
      const res = await install();
      if (res) {
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleShareOrCopy = async () => {
    const shareUrl = window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Caruban Core Mobile',
          text: 'Aplikasi Resmi PC IPNU IPPNU Kabupaten Cirebon',
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to clipboard copy
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          className="relative w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        >
          {/* Header Banner */}
          <div className="relative p-6 bg-gradient-to-br from-emerald-950 via-zinc-900 to-zinc-950 border-b border-[var(--border-main)] flex items-center justify-between overflow-hidden">
            <div className="flex items-center gap-4 relative z-10">
              <div className="w-14 h-14 rounded-2xl bg-zinc-900/75 border border-emerald-500/35 p-1.5 flex items-center justify-center shadow-lg">
                <img
                  src={CARUBAN_LOGO_URL}
                  alt="Caruban Core"
                  className="w-full h-full object-contain drop-shadow-sm"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    PWA / App Resmi
                  </span>
                  <span className="text-[10px] text-zinc-400">v2.4.0</span>
                </div>
                <h3 className="text-lg font-extrabold text-white tracking-tight mt-0.5">
                  Pasang Caruban Core
                </h3>
                <p className="text-xs text-zinc-400">
                  PC IPNU &amp; IPPNU Kabupaten Cirebon
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog instalasi aplikasi"
              className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-all relative z-10 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Modal Body */}
          <div className="p-6 overflow-y-auto space-y-5 text-xs">
            {isInstalled ? (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-3 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={24} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="font-bold text-sm">Aplikasi Sudah Terpasang!</p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Caruban Core sudah berjalan dalam mode aplikasi mandiri di perangkat ini.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1 text-center sm:text-left">
                  <p className="font-bold text-[var(--text-main)] text-sm">
                    Pasang Langsung ke Layar Utama
                  </p>
                  <p className="text-[var(--text-muted)] text-[11px]">
                    Akses cepat layar penuh seperti aplikasi native, mendukung mode offline dan sinkronisasi data.
                  </p>
                </div>
                {isInstallable ? (
                  <button
                    type="button"
                    onClick={handleDirectInstall}
                    disabled={installing}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 active:scale-95 transition-all shrink-0 cursor-pointer"
                  >
                    <Download size={15} />
                    {installing ? 'Memasang...' : 'Pasang Sekarang'}
                  </button>
                ) : (
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/25 font-semibold shrink-0">
                    Ikuti Langkah di Bawah
                  </span>
                )}
              </div>
            )}

            {/* Platform Selector */}
            <div className="space-y-3">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                Petunjuk Pemasangan Sesuai Perangkat:
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setActivePlatform('android')}
                  className={cn(
                    'py-2.5 px-3 rounded-2xl border font-bold text-xs transition-all flex flex-col items-center gap-1 cursor-pointer',
                    activePlatform === 'android'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-sm'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  <Smartphone size={16} />
                  <span>Android</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePlatform('ios')}
                  className={cn(
                    'py-2.5 px-3 rounded-2xl border font-bold text-xs transition-all flex flex-col items-center gap-1 cursor-pointer',
                    activePlatform === 'ios'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-sm'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  <Smartphone size={16} />
                  <span>iPhone / iPad</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePlatform('desktop')}
                  className={cn(
                    'py-2.5 px-3 rounded-2xl border font-bold text-xs transition-all flex flex-col items-center gap-1 cursor-pointer',
                    activePlatform === 'desktop'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-sm'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  <Monitor size={16} />
                  <span>Laptop / PC</span>
                </button>
              </div>
            </div>

            {/* Platform Instructions */}
            <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5 text-[var(--text-main)]">
              {activePlatform === 'android' && (
                <>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <p>
                      Buka alamat aplikasi ini langsung di peramban <strong>Google Chrome</strong> pada HP Android Anda.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <p>
                      Ketuk tombol <strong>Pasang Sekarang</strong> jika tersedia, atau buka menu titik tiga (⋮) di pojok kanan atas Chrome.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      3
                    </span>
                    <p>
                      Pilih <strong>Install Aplikasi / Tambahkan ke Layar Utama</strong>, lalu konfirmasi pemasangan WebAPK.
                    </p>
                  </div>
                </>
              )}

              {activePlatform === 'ios' && (
                <>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <p>
                      Buka tautan ini di peramban <strong>Safari</strong> pada iPhone / iPad.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <p>
                      Ketuk tombol <strong>Bagikan / Share</strong> (<Share2 size={12} className="inline text-emerald-600 dark:text-emerald-400" />) di bilah bawah Safari.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      3
                    </span>
                    <p>
                      Pilih <strong>Tambahkan ke Layar Utama</strong> (<PlusSquare size={12} className="inline text-emerald-600 dark:text-emerald-400" />), lalu ketuk <strong>Tambah</strong>.
                    </p>
                  </div>
                </>
              )}

              {activePlatform === 'desktop' && (
                <>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <p>Buka aplikasi ini langsung melalui Chrome atau Microsoft Edge di Laptop/PC.</p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <p>
                      Klik tombol <strong>Pasang Sekarang</strong> di atas atau ikon Install (<Download size={12} className="inline text-emerald-600 dark:text-emerald-400" />) di address bar browser.
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Security & Features */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-main)] text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Terverifikasi HTTPS &amp; Service Worker</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Mendukung Mode Standalone</span>
              </div>
            </div>
          </div>

          {/* Footer Action */}
          <div className="p-4 bg-[var(--bg-app)] border-t border-[var(--border-main)] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:opacity-90 text-[var(--text-main)] font-semibold text-xs transition-all cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleShareOrCopy}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              {copied ? (
                <>
                  <Check size={13} /> Tautan Disalin!
                </>
              ) : (
                <>
                  <Share2 size={13} /> Bagikan / Salin Tautan
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
