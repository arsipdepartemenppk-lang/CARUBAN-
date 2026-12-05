import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, History, Search, Filter, Shield, Clock, User, 
  FileText, CheckCircle2, PenTool, Printer, Download, RefreshCw 
} from 'lucide-react';
import { LetterAuditLog, subscribeLetterAuditLogs, getLocalAuditLogs } from '../services/auditLogService';
import { cn } from '../lib/utils';

interface AuditTrailModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentLetterNumber: string;
  currentLetterTitle: string;
}

export const AuditTrailModal: React.FC<AuditTrailModalProps> = ({
  isOpen,
  onClose,
  currentLetterNumber,
  currentLetterTitle
}) => {
  const [filterMode, setFilterMode] = useState<'CURRENT' | 'ALL'>('CURRENT');
  const [searchQuery, setSearchQuery] = useState('');
  const [logs, setLogs] = useState<LetterAuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isOpen) return;

    setLoading(true);
    const targetNumber = filterMode === 'CURRENT' ? currentLetterNumber : null;
    
    const unsubscribe = subscribeLetterAuditLogs(targetNumber, (fetchedLogs) => {
      setLogs(fetchedLogs);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [isOpen, filterMode, currentLetterNumber]);

  if (!isOpen) return null;

  const filteredLogs = logs.filter(log => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      log.letterNumber?.toLowerCase().includes(q) ||
      log.letterTitle?.toLowerCase().includes(q) ||
      log.performedBy?.toLowerCase().includes(q) ||
      log.userEmail?.toLowerCase().includes(q) ||
      log.details?.toLowerCase().includes(q) ||
      log.actionLabel?.toLowerCase().includes(q)
    );
  });

  const getActionBadge = (action: LetterAuditLog['action']) => {
    switch (action) {
      case 'CREATE':
        return {
          bg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
          icon: <FileText size={13} />,
          label: 'Dibuat / Draf'
        };
      case 'UPDATE':
        return {
          bg: 'bg-blue-500/10 border-blue-500/30 text-blue-400',
          icon: <History size={13} />,
          label: 'Diperbarui'
        };
      case 'SIGN_KETUA':
      case 'SIGN_SEKRETARIS':
      case 'SIGN_PANITIA':
        return {
          bg: 'bg-teal-500/10 border-teal-500/30 text-teal-300',
          icon: <PenTool size={13} />,
          label: 'Ditandatangani'
        };
      case 'PRINT':
      case 'EXPORT_PDF':
        return {
          bg: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
          icon: <Printer size={13} />,
          label: 'Dicetak / PDF'
        };
      default:
        return {
          bg: 'bg-zinc-500/10 border-zinc-500/30 text-zinc-300',
          icon: <Clock size={13} />,
          label: action
        };
    }
  };

  const exportCSV = () => {
    if (filteredLogs.length === 0) return;
    const headers = ['Waktu', 'Nomor Surat', 'Nama Surat', 'Aksi', 'Pelaksana', 'Email', 'Tingkat', 'Detail'];
    const rows = filteredLogs.map(l => [
      `"${new Date(l.timestamp).toLocaleString('id-ID')}"`,
      `"${l.letterNumber || '-'}"`,
      `"${l.letterTitle || '-'}"`,
      `"${l.actionLabel || l.action}"`,
      `"${l.performedBy || '-'}"`,
      `"${l.userEmail || '-'}"`,
      `"${l.userLevel || '-'}"`,
      `"${(l.details || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Audit_Trail_${currentLetterNumber ? currentLetterNumber.replace(/[^a-zA-Z0-9]/g, '_') : 'Persuratan'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative w-full max-w-3xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]"
        >
          {/* Header */}
          <div className="p-5 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)]">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                <History size={20} />
              </div>
              <div>
                <h3 className="font-black text-sm text-[var(--text-main)] flex items-center gap-2">
                  <span>Log Aktivitas & Audit Trail Persuratan</span>
                  <span className="px-2 py-0.5 rounded text-[9.5px] font-mono bg-teal-500/20 text-teal-300 border border-teal-500/30 font-bold uppercase">
                    Transparansi Realtime
                  </span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Catatan historis penerbitan, pengeditan, dan pembubuhan tanda tangan digital
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Filter Bar & Controls */}
          <div className="p-4 border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* Tab Selector */}
              <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-card)] rounded-2xl border border-[var(--border-main)] text-xs">
                <button
                  type="button"
                  onClick={() => setFilterMode('CURRENT')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl font-bold transition-all text-center",
                    filterMode === 'CURRENT'
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  )}
                >
                  Surat Ini ({currentLetterNumber || 'Draf'})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('ALL')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl font-bold transition-all text-center",
                    filterMode === 'ALL'
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  )}
                >
                  Seluruh Riwayat Persuratan
                </button>
              </div>

              {/* CSV Export Button */}
              <button
                type="button"
                onClick={exportCSV}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold border border-zinc-700 transition-all self-start sm:self-auto"
              >
                <Download size={13} className="text-emerald-400" />
                <span>Ekspor CSV</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari berdasarkan nomor surat, nama pelaksana, aksi, atau detail..."
                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl pl-9 pr-4 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Timeline List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-zinc-400 text-xs gap-2">
                <RefreshCw size={16} className="animate-spin text-emerald-400" />
                <span>Memuat log aktivitas audit trail...</span>
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <Shield size={32} className="mx-auto text-zinc-600" />
                <p className="text-xs font-bold text-zinc-400">Belum ada riwayat aktivitas recorded</p>
                <p className="text-[11px] text-zinc-500 max-w-sm mx-auto">
                  Aktivitas pembuatan, pengeditan, atau pembubuhan tanda tangan pada surat ini akan otomatis tercatat di sini.
                </p>
              </div>
            ) : (
              <div className="relative border-l-2 border-zinc-800 ml-4 pl-6 space-y-5">
                {filteredLogs.map((log, index) => {
                  const badge = getActionBadge(log.action);
                  const logDate = new Date(log.timestamp);
                  const formattedDate = logDate.toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  });
                  const formattedTime = logDate.toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit'
                  });

                  return (
                    <div key={log.id || index} className="relative group">
                      {/* Timeline dot */}
                      <div className="absolute -left-[31px] top-1.5 w-3.5 h-3.5 rounded-full bg-black border-2 border-emerald-500 flex items-center justify-center">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400"></div>
                      </div>

                      <div className="bg-[var(--bg-app)]/80 p-4 rounded-2xl border border-[var(--border-main)] space-y-2 hover:border-emerald-500/40 transition-all shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] pb-2">
                          <div className="flex items-center gap-2">
                            <span className={cn(
                              "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border flex items-center gap-1",
                              badge.bg
                            )}>
                              {badge.icon}
                              <span>{log.actionLabel || badge.label}</span>
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400 font-bold">
                              {log.letterNumber || currentLetterNumber}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono">
                            <Clock size={12} className="text-emerald-400" />
                            <span>{formattedDate} · {formattedTime} WIB</span>
                          </div>
                        </div>

                        {/* Details Body */}
                        <div className="space-y-1">
                          <p className="text-xs text-[var(--text-main)] font-semibold leading-relaxed">
                            {log.details}
                          </p>
                          {log.letterTitle && (
                            <span className="text-[10px] text-emerald-400 font-bold block">
                              Templat: {log.letterTitle} ({log.organisasi || 'IPNU-IPPNU'})
                            </span>
                          )}
                        </div>

                        {/* Performed By User Info */}
                        <div className="flex items-center justify-between pt-1 text-[10.5px] text-zinc-400 border-t border-zinc-900">
                          <div className="flex items-center gap-1.5">
                            <User size={12} className="text-emerald-400 shrink-0" />
                            <span className="font-bold text-zinc-300">{log.performedBy || 'Pengguna Terdaftar'}</span>
                            {log.userEmail && (
                              <span className="text-zinc-500 font-mono">({log.userEmail})</span>
                            )}
                          </div>

                          {log.userLevel && (
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-mono font-bold text-zinc-400">
                              Tingkat {log.userLevel}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer Info */}
          <div className="p-4 bg-[var(--bg-app)] border-t border-[var(--border-main)] flex items-center justify-between text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <Shield size={14} /> Audit Trail Terenkripsi & Immutable Logging Active
            </span>
            <span className="font-mono text-[10px]">
              Total {filteredLogs.length} Catatan Log
            </span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
