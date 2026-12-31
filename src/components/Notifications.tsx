import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFirebase } from './FirebaseProvider';
import {
  Bell,
  Check,
  CheckCheck,
  Trash2,
  X,
  Calendar,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  ExternalLink,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from './ThemeProvider';
import { cn } from '../lib/utils';
import { toJSDate, formatDisplayDate } from '../utils/dateUtils';
import {
  batchNotifications,
  isNotificationReadByUser,
} from '../utils/adminNotificationService';
import { useNotifications } from './NotificationProvider';

export const Notifications: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const { user, role } = useFirebase();
  const { resolvedTheme } = useTheme();
  const navigate = useNavigate();
  const {
    relevantNotifications,
    userStateMap,
    unreadCount,
    quietActive,
    markAsRead,
    markAllAsRead,
    dismissNotification,
  } = useNotifications();

  const [filter, setFilter] = useState<
    'all' | 'agenda' | 'persuratan' | 'core_visitasi' | 'marketplace' | 'keanggotaan' | 'role' | 'private'
  >('all');
  const [expandedDigests, setExpandedDigests] = useState<Record<string, boolean>>({});

  const filteredByTab = useMemo(() => {
    const subset = relevantNotifications.filter((n) => {
      const cat = String(n.category || '').toUpperCase();
      if (filter === 'agenda') {
        return cat === 'AGENDA' || n.statusTag === 'AGENDA_BARU' || n.link === '/agenda';
      }
      if (filter === 'persuratan') {
        return (
          cat === 'PERSURATAN' ||
          (Boolean(n.letterNumber) && cat !== 'MARKETPLACE')
        );
      }
      if (filter === 'core_visitasi') {
        return (
          cat === 'CORE' ||
          cat === 'VISITASI' ||
          n.link === '/core' ||
          n.link === '/visitasi'
        );
      }
      if (filter === 'marketplace') {
        return cat === 'MARKETPLACE' || n.link === '/marketplace';
      }
      if (filter === 'keanggotaan') {
        return cat === 'KEANGGOTAAN';
      }
      if (filter === 'role') {
        return (
          n.targetRole === role ||
          (Array.isArray(n.targetRoles) && role ? n.targetRoles.includes(role) : false)
        );
      }
      if (filter === 'private') {
        return (
          n.targetUserId === user?.uid ||
          n.userId === user?.uid ||
          Boolean(
            user?.email &&
              n.targetEmail &&
              n.targetEmail.toLowerCase().trim() === user.email.toLowerCase().trim()
          )
        );
      }
      return true;
    });

    return batchNotifications(subset, user?.uid, userStateMap);
  }, [relevantNotifications, filter, role, user?.uid, user?.email, userStateMap]);

  const handleNotificationClick = async (notif: any) => {
    if (!isNotificationReadByUser(notif, user?.uid, userStateMap)) {
      await markAsRead(notif);
    }
    if (notif.link) {
      onClose();
      navigate(notif.link);
    }
  };

  const toggleDigestExpand = (e: React.MouseEvent, digestId: string) => {
    e.stopPropagation();
    setExpandedDigests((prev) => ({ ...prev, [digestId]: !prev[digestId] }));
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
          />
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={cn(
              'fixed top-20 right-4 w-[calc(100vw-2rem)] sm:w-[420px] rounded-3xl shadow-2xl z-50 overflow-hidden border flex flex-col max-h-[82vh]',
              resolvedTheme === 'dark' ? 'bg-zinc-950 border-zinc-800' : 'bg-white border-zinc-200'
            )}
          >
            <div
              className={cn(
                'p-4 border-b flex items-center justify-between gap-2',
                resolvedTheme === 'dark' ? 'border-zinc-800' : 'border-zinc-200'
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Bell
                  size={18}
                  className={resolvedTheme === 'dark' ? 'text-zinc-400 shrink-0' : 'text-zinc-600 shrink-0'}
                />
                <h3
                  className={cn(
                    'font-bold text-sm truncate',
                    resolvedTheme === 'dark' ? 'text-white' : 'text-zinc-900'
                  )}
                >
                  Pusat Notifikasi
                </h3>
                {unreadCount > 0 && (
                  <span className="bg-emerald-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0">
                    {unreadCount} Baru
                  </span>
                )}
                {quietActive && (
                  <span className="bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0">
                    Waktu Tenang
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllAsRead()}
                    title="Tandai semua sudah dibaca"
                    className="p-1.5 rounded-lg text-[10px] font-bold text-emerald-500 hover:bg-emerald-500/10 flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <CheckCheck size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup Pusat Notifikasi"
                  className={
                    resolvedTheme === 'dark'
                      ? 'text-zinc-500 hover:text-white cursor-pointer'
                      : 'text-zinc-400 hover:text-zinc-900 cursor-pointer'
                  }
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div
              className={cn(
                'p-2 border-b flex gap-1 overflow-x-auto custom-scrollbar',
                resolvedTheme === 'dark' ? 'border-zinc-800' : 'border-zinc-200'
              )}
            >
              {[
                { id: 'all', label: 'Semua' },
                { id: 'agenda', label: 'Agenda' },
                { id: 'persuratan', label: 'Persuratan' },
                { id: 'core_visitasi', label: 'CORE/Visitasi' },
                { id: 'marketplace', label: 'Marketplace' },
                { id: 'keanggotaan', label: 'Keanggotaan' },
                { id: 'role', label: role || 'Peran' },
                { id: 'private', label: 'Pribadi' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id as any)}
                  className={cn(
                    'shrink-0 py-1.5 px-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap text-center cursor-pointer',
                    filter === tab.id
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : resolvedTheme === 'dark'
                        ? 'bg-zinc-900 text-zinc-500 hover:text-zinc-300'
                        : 'bg-zinc-100 text-zinc-500 hover:text-zinc-700'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="overflow-y-auto flex-1 p-2 space-y-2 custom-scrollbar">
              {filteredByTab.length === 0 ? (
                <div className="p-8 text-center flex flex-col items-center justify-center">
                  <Bell
                    size={32}
                    className={cn('mb-2 opacity-20', resolvedTheme === 'dark' ? 'text-white' : 'text-zinc-900')}
                  />
                  <p
                    className={cn(
                      'text-sm font-medium',
                      resolvedTheme === 'dark' ? 'text-zinc-500' : 'text-zinc-400'
                    )}
                  >
                    Belum ada notifikasi pada kategori ini
                  </p>
                </div>
              ) : (
                filteredByTab.map((notif) => {
                  const readForMe = isNotificationReadByUser(notif, user?.uid, userStateMap);
                  const isExpanded = Boolean(expandedDigests[notif.id]);
                  const hasDigestItems = Boolean(notif.isDigest && Array.isArray(notif.items) && notif.items.length > 0);

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleNotificationClick(notif)}
                      className={cn(
                        'p-3 rounded-2xl border transition-all relative group space-y-1.5',
                        notif.link && 'cursor-pointer',
                        !readForMe
                          ? resolvedTheme === 'dark'
                            ? 'bg-zinc-900/80 border-emerald-500/40'
                            : 'bg-emerald-50 border-emerald-300'
                          : resolvedTheme === 'dark'
                            ? 'bg-zinc-900/30 border-zinc-800/50'
                            : 'bg-zinc-50 border-zinc-100'
                      )}
                    >
                      {!readForMe && (
                        <div className="absolute top-3 right-3 w-2 h-2 bg-emerald-500 rounded-full" />
                      )}

                      <div className="flex items-center gap-1.5 flex-wrap pr-5">
                        {notif.statusTag && (
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border inline-flex items-center gap-1',
                              notif.statusTag === 'DISETUJUI' || notif.statusTag === 'PEMBAYARAN_BERHASIL'
                                ? 'bg-emerald-500/20 text-emerald-500 border-emerald-500/30'
                                : notif.statusTag === 'DITOLAK' || notif.statusTag === 'PEMBAYARAN_GAGAL'
                                  ? 'bg-rose-500/20 text-rose-500 border-rose-500/30'
                                  : notif.statusTag === 'REVISI' ||
                                      notif.statusTag === 'PESANAN_MASUK' ||
                                      notif.statusTag === 'PERMOHONAN'
                                    ? 'bg-amber-500/20 text-amber-500 border-amber-500/30'
                                    : notif.statusTag === 'AGENDA_BARU'
                                      ? 'bg-orange-500/20 text-orange-500 border-orange-500/30'
                                      : notif.statusTag === 'VISITASI_BARU' ||
                                          notif.statusTag === 'EVALUASI_CORE' ||
                                          notif.statusTag === 'BUKTI_BAYAR'
                                        ? 'bg-sky-500/20 text-sky-500 border-sky-500/30'
                                        : notif.statusTag === 'PERUBAHAN_DATA'
                                          ? 'bg-teal-500/20 text-teal-500 border-teal-500/30'
                                          : notif.statusTag === 'STATUS_PESANAN'
                                            ? 'bg-indigo-500/20 text-indigo-500 border-indigo-500/30'
                                            : 'bg-blue-500/20 text-blue-500 border-blue-500/30'
                            )}
                          >
                            {notif.statusTag === 'AGENDA_BARU' && <Calendar size={9} />}
                            {notif.statusTag === 'DISETUJUI'
                              ? 'Disetujui'
                              : notif.statusTag === 'DITOLAK'
                                ? 'Ditolak'
                                : notif.statusTag === 'REVISI'
                                  ? 'Revisi'
                                  : notif.statusTag === 'PERMOHONAN'
                                    ? 'Permohonan'
                                    : notif.statusTag === 'INFORMASI'
                                      ? 'Informasi'
                                      : notif.statusTag === 'AGENDA_BARU'
                                        ? 'Agenda Baru'
                                        : notif.statusTag === 'VISITASI_BARU'
                                          ? 'Visitasi'
                                          : notif.statusTag === 'EVALUASI_CORE'
                                            ? 'CORE PK'
                                            : notif.statusTag === 'PENDAFTARAN_BARU'
                                              ? 'Akun Baru'
                                              : notif.statusTag === 'VERIFIKASI_AKUN'
                                                ? 'Verifikasi'
                                                : notif.statusTag === 'PERUBAHAN_DATA'
                                                  ? 'Update Data'
                                                  : notif.statusTag === 'PESANAN_MASUK'
                                                    ? 'Pesanan Masuk'
                                                    : notif.statusTag === 'BUKTI_BAYAR'
                                                      ? 'Bukti Bayar'
                                                      : notif.statusTag === 'PEMBAYARAN_BERHASIL'
                                                        ? 'Lunas'
                                                        : notif.statusTag === 'PEMBAYARAN_GAGAL'
                                                          ? 'Gagal Bayar'
                                                          : notif.statusTag === 'STATUS_PESANAN'
                                                            ? 'Status Pesanan'
                                                            : notif.statusTag}
                          </span>
                        )}

                        {notif.category && (
                          <span
                            className={cn(
                              'text-[8.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded',
                              resolvedTheme === 'dark'
                                ? 'text-zinc-400 bg-zinc-800/70'
                                : 'text-zinc-600 bg-zinc-200/70'
                            )}
                          >
                            {notif.category}
                          </span>
                        )}

                        {notif.targetTingkat && (
                          <span className="text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                            {notif.targetTingkat}
                          </span>
                        )}

                        {notif.targetBanom && notif.targetBanom !== 'BERSAMA' && (
                          <span className="text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500">
                            {notif.targetBanom}
                          </span>
                        )}

                        {notif.letterNumber && (
                          <span className="text-[9px] font-mono text-emerald-500 font-bold">
                            {notif.letterNumber}
                          </span>
                        )}
                      </div>

                      <h4
                        className={cn(
                          'font-bold text-xs pr-6 leading-snug',
                          resolvedTheme === 'dark' ? 'text-zinc-200' : 'text-zinc-800'
                        )}
                      >
                        {notif.title}
                      </h4>

                      <p
                        className={cn(
                          'text-[11px] leading-relaxed',
                          resolvedTheme === 'dark' ? 'text-zinc-400' : 'text-zinc-600'
                        )}
                      >
                        {notif.message}
                      </p>

                      {hasDigestItems && (
                        <div className="pt-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => toggleDigestExpand(e, notif.id)}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-500 hover:underline cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            <span>
                              {isExpanded
                                ? 'Sembunyikan rincian'
                                : `Lihat ${notif.items?.length} pembaruan detail`}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-emerald-500/30">
                              {notif.items!.map((sub: any) => {
                                const subRead = isNotificationReadByUser(sub, user?.uid, userStateMap);
                                return (
                                  <div
                                    key={sub.id}
                                    onClick={() => handleNotificationClick(sub)}
                                    className={cn(
                                      'p-2 rounded-xl text-[10.5px] border transition-colors cursor-pointer flex items-start justify-between gap-2',
                                      subRead
                                        ? resolvedTheme === 'dark'
                                          ? 'bg-zinc-950/60 border-zinc-800/70 text-zinc-400'
                                          : 'bg-white border-zinc-200 text-zinc-600'
                                        : resolvedTheme === 'dark'
                                          ? 'bg-emerald-950/20 border-emerald-500/30 text-zinc-200'
                                          : 'bg-emerald-50/70 border-emerald-200 text-zinc-800'
                                    )}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="line-clamp-2">{sub.message}</p>
                                      <span className="text-[9px] opacity-70">
                                        {toJSDate(sub.createdAt).toLocaleTimeString('id-ID', {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}
                                      </span>
                                    </div>
                                    {!subRead && (
                                      <button
                                        type="button"
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          markAsRead(sub);
                                        }}
                                        className="p-1 text-emerald-500 hover:bg-emerald-500/15 rounded"
                                        title="Tandai dibaca"
                                      >
                                        <Check size={11} />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-800/30 mt-2">
                        <span
                          className={cn(
                            'text-[9.5px] uppercase tracking-wider font-medium truncate',
                            resolvedTheme === 'dark' ? 'text-zinc-500' : 'text-zinc-500'
                          )}
                        >
                          {formatDisplayDate(notif.createdAt)}
                          {notif.senderName ? ` · ${notif.senderName}` : ''}
                        </span>

                        <div
                          className="flex items-center gap-1.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {notif.whatsappUrl && (
                            <a
                              href={notif.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 bg-emerald-500/10 text-emerald-500 rounded-lg hover:bg-emerald-500 hover:text-white transition-colors inline-flex items-center gap-1 text-[10px] font-bold"
                              title="Hubungi / Teruskan via WhatsApp"
                            >
                              <MessageCircle size={12} />
                            </a>
                          )}
                          {notif.link && (
                            <button
                              type="button"
                              onClick={() => handleNotificationClick(notif)}
                              className="p-1.5 bg-sky-500/10 text-sky-500 rounded-lg hover:bg-sky-500 hover:text-white transition-colors cursor-pointer"
                              title="Buka halaman terkait"
                            >
                              <ExternalLink size={12} />
                            </button>
                          )}
                          {!readForMe && (
                            <button
                              type="button"
                              onClick={() => markAsRead(notif)}
                              className="p-1.5 bg-emerald-500/10 text-emerald-500 rounded-lg hover:bg-emerald-500 hover:text-white transition-colors cursor-pointer"
                              title="Tandai sudah dibaca"
                            >
                              <Check size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dismissNotification(notif)}
                            className="p-1.5 bg-rose-500/10 text-rose-500 rounded-lg hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
                            title="Hapus notifikasi"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div
              className={cn(
                'p-2.5 border-t flex items-center justify-between text-[11px]',
                resolvedTheme === 'dark'
                  ? 'border-zinc-800 bg-zinc-900/40 text-zinc-400'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-600'
              )}
            >
              <span>Kelola filter, Waktu Tenang & WhatsApp</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/settings');
                }}
                className="font-bold text-emerald-500 hover:underline cursor-pointer"
              >
                Buka Pengaturan
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
