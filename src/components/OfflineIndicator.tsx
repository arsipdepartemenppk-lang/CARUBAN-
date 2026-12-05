import React, { useEffect, useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { WifiOff, Wifi, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [showReconnected, setShowReconnected] = useState(false);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      setWasOffline(true);
    } else if (wasOffline) {
      setShowReconnected(true);
      const timer = setTimeout(() => {
        setShowReconnected(false);
        setWasOffline(false);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [isOnline, wasOffline]);

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 50, scale: 0.95 }}
          className="fixed bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl bg-amber-950/90 text-amber-200 border border-amber-500/40 shadow-2xl backdrop-blur-md text-xs font-bold"
        >
          <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
            <WifiOff size={16} />
          </div>
          <div>
            <span className="block font-black uppercase tracking-wider text-[11px] text-amber-300">
              Mode Offline Aktif
            </span>
            <span className="text-[10.5px] text-amber-200/90 font-medium">
              Aplikasi berjalan tanpa internet. Data tersimpan di memori lokal.
            </span>
          </div>
        </motion.div>
      )}

      {showReconnected && isOnline && (
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 50, scale: 0.95 }}
          className="fixed bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl bg-emerald-950/90 text-emerald-200 border border-emerald-500/40 shadow-2xl backdrop-blur-md text-xs font-bold"
        >
          <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
            <Wifi size={16} />
          </div>
          <div>
            <span className="block font-black uppercase tracking-wider text-[11px] text-emerald-300">
              Koneksi Terhubung Kembali
            </span>
            <span className="text-[10.5px] text-emerald-200/90 font-medium">
              Database mengsinkronkan data lokal ke cloud secara otomatis.
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
