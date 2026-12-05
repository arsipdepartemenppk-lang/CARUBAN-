import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Smartphone, X, Share, PlusSquare } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface PWAInstallButtonProps {
  onOpenInstallModal?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ onOpenInstallModal }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        onClick={install}
        type="button"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-sm transition-all active:scale-95 border border-emerald-400/30 cursor-pointer"
        title="Pasang Aplikasi Caruban Core di Perangkat Anda"
      >
        <Download size={14} />
        <span className="hidden sm:inline">Pasang App</span>
        <span className="sm:hidden">Pasang</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => (onOpenInstallModal ? onOpenInstallModal() : setShowIOSGuide(true))}
          type="button"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-emerald-600 dark:text-emerald-400 text-xs font-bold border border-emerald-500/30 shadow-sm transition-all active:scale-95 cursor-pointer"
          title="Petunjuk Pasang di iPhone / iPad"
        >
          <Smartphone size={14} />
          <span className="hidden sm:inline">Pasang di iOS</span>
          <span className="sm:hidden">iOS</span>
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-sm rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] p-6 shadow-2xl text-[var(--text-main)] space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
                  <div className="flex items-center gap-2">
                    <Smartphone size={20} className="text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-sm font-bold uppercase text-[var(--text-main)]">
                      Pasang di iPhone / iPad
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Tutup panduan instalasi iOS"
                    className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>

                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Pasang Caruban Core langsung ke Layar Utama iPhone Anda untuk akses cepat seperti aplikasi native:
                </p>

                <div className="space-y-3 bg-[var(--bg-app)] p-4 rounded-2xl border border-[var(--border-main)] text-xs">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                      <Share size={18} />
                    </div>
                    <div>
                      <span className="font-bold text-[var(--text-main)] block">1. Ketuk Tombol Share</span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Tekan tombol Bagikan (Share) di menu bawah Safari.
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                      <PlusSquare size={18} />
                    </div>
                    <div>
                      <span className="font-bold text-[var(--text-main)] block">2. Pilih &quot;Tambah ke Layar Utama&quot;</span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Geser ke bawah dan pilih <strong>Add to Home Screen</strong>.
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-all cursor-pointer"
                >
                  Saya Mengerti
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </>
    );
  }

  if (onOpenInstallModal) {
    return (
      <button
        onClick={onOpenInstallModal}
        type="button"
        className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border transition-colors bg-[var(--bg-app)] text-[var(--text-main)] hover:bg-[var(--bg-card)] border-[var(--border-main)] cursor-pointer"
        title="Pasang Aplikasi / APK di Perangkat"
      >
        <Download size={16} className="text-emerald-600 dark:text-emerald-400" />
        <span className="text-xs font-medium hidden xl:inline">Pasang App</span>
      </button>
    );
  }

  return null;
};
