import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import {
  X, Download, Copy, Check, ExternalLink, QrCode,
  Calendar, MapPin, ShieldCheck, RefreshCw, Clock,
  Maximize2, Minimize2, Users, Lock, Navigation, Share2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useToast } from './Toast';
import { cn } from '../lib/utils';
import {
  buildDynamicAgendaQrUrl,
  DEFAULT_DYNAMIC_QR_INTERVAL,
  DynamicQrInterval
} from '../utils/dynamicQrUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import { buildAgendaShareData } from '../utils/agendaShareUtils';
import { clampRadiusMeters, hasValidVenueCoords } from '../utils/geoUtils';
import { getAgendaScheduleStatus } from '../utils/agendaScheduleUtils';

interface EventQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  agendaId: string;
  agendaTitle: string;
  agendaDate?: string;
  agendaLocation?: string;
  agendaTime?: string;
  agendaStatus?: string;
  agendaOrganizer?: string;
  agendaCategory?: string;
  agendaRadiusMeters?: number;
  agendaEnforceLocation?: boolean;
  agendaLatitude?: number;
  agendaLongitude?: number;
}

export const EventQRModal: React.FC<EventQRModalProps> = ({
  isOpen,
  onClose,
  agendaId,
  agendaTitle,
  agendaDate,
  agendaLocation,
  agendaTime,
  agendaStatus,
  agendaOrganizer,
  agendaCategory,
  agendaRadiusMeters,
  agendaEnforceLocation,
  agendaLatitude,
  agendaLongitude,
}) => {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [qrMode, setQrMode] = useState<'dynamic' | 'static'>('dynamic');
  const [intervalSeconds, setIntervalSeconds] = useState<DynamicQrInterval>(DEFAULT_DYNAMIC_QR_INTERVAL);
  const [slotOffset, setSlotOffset] = useState<0 | 1>(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const [attendeeCount, setAttendeeCount] = useState<number | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  // Tick every 1 second in dynamic mode (or 15 seconds in static mode) so expiration locks automatically
  useEffect(() => {
    if (!isOpen || !agendaId) return;
    setNowMs(Date.now());
    const tickMs = qrMode === 'dynamic' ? 1000 : 15000;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, tickMs);
    return () => clearInterval(timer);
  }, [isOpen, agendaId, qrMode]);

  const scheduleStatus = useMemo(
    () =>
      getAgendaScheduleStatus(
        {
          date: agendaDate,
          time: agendaTime,
          status: agendaStatus,
        },
        new Date(nowMs)
      ),
    [agendaDate, agendaTime, agendaStatus, nowMs]
  );

  // Reset projector mode & slot offset when opening a new agenda
  useEffect(() => {
    if (isOpen) {
      setSlotOffset(0);
    } else {
      setIsProjectorMode(false);
    }
  }, [isOpen, agendaId]);

  // Subscribe to real-time attendee count when signed in
  useEffect(() => {
    if (!isOpen || !agendaId || !auth.currentUser) {
      setAttendeeCount(null);
      return;
    }

    const q = query(
      collection(db, 'attendances'),
      where('meetingId', '==', agendaId)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setAttendeeCount(snap.size);
      },
      () => {
        setAttendeeCount(null);
      }
    );

    return () => unsub();
  }, [isOpen, agendaId]);

  const qrPayload = useMemo(() => {
    if (!agendaId) {
      return {
        url: '',
        token: undefined,
        slot: undefined,
        intervalSeconds,
        remainingSeconds: intervalSeconds,
        isDynamic: qrMode === 'dynamic'
      };
    }
    return buildDynamicAgendaQrUrl(agendaId, {
      intervalSeconds,
      isStatic: qrMode === 'static',
      slotOffset: qrMode === 'dynamic' ? slotOffset : 0,
      nowMs
    });
  }, [agendaId, intervalSeconds, qrMode, slotOffset, nowMs]);

  if (!isOpen || !agendaId || agendaId === 'default-meeting') return null;

  if (scheduleStatus.isExpired) {
    return (
      <AnimatePresence>
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="bg-[var(--bg-card)] border border-rose-500/35 shadow-2xl w-full max-w-md rounded-[32px] overflow-hidden my-auto"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-main)] bg-rose-500/10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
                  <Lock size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-[var(--text-main)] uppercase tracking-wider">
                    Presensi Ditutup
                  </h3>
                  <p className="text-[11px] text-rose-500 font-semibold truncate">
                    Agenda telah melewati jadwal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-[var(--bg-card)] hover:bg-rose-500/10 border border-[var(--border-main)] text-[var(--text-muted)] hover:text-rose-500 transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-rose-500/15 border border-rose-500/30 text-rose-500 flex items-center justify-center mx-auto">
                <Lock size={30} />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-black text-base text-[var(--text-main)]">{agendaTitle}</h2>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  {scheduleStatus.lockReason ||
                    'Agenda ini sudah melewati jadwal yang ditentukan sehingga QR presensi dan tautan absensi otomatis ditutup.'}
                </p>
              </div>
              {(agendaDate || agendaLocation) && (
                <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-muted)] space-y-1 text-left">
                  {agendaDate && (
                    <div className="flex items-center gap-2">
                      <Calendar size={13} className="text-rose-500 shrink-0" />
                      <span>
                        {agendaDate} {agendaTime ? `• ${agendaTime} WIB` : ''}
                      </span>
                    </div>
                  )}
                  {agendaLocation && (
                    <div className="flex items-center gap-2">
                      <MapPin size={13} className="text-rose-500 shrink-0" />
                      <span className="truncate">{agendaLocation}</span>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black transition-all"
              >
                Tutup
              </button>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    );
  }

  const progressPercent = qrMode === 'dynamic'
    ? Math.max(0, Math.min(100, (qrPayload.remainingSeconds / qrPayload.intervalSeconds) * 100))
    : 100;

  const handleManualRotate = () => {
    setSlotOffset((prev) => (prev === 0 ? 1 : 0));
    setNowMs(Date.now());
    showToast('Token QR dinamis baru berhasil dibuat', 'success');
  };

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(qrPayload.url);
    if (ok) {
      setCopied(true);
      showToast(
        qrMode === 'dynamic'
          ? 'Tautan QR dinamis (aktif sementara) berhasil disalin'
          : 'Tautan presensi publik berhasil disalin',
        'success'
      );
      setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('Gagal menyalin tautan presensi', 'error');
    }
  };

  const resolvedRadius = clampRadiusMeters(agendaRadiusMeters, 100);
  const enforceLocation = agendaEnforceLocation !== false;
  const hasVenueCoords = hasValidVenueCoords(agendaLatitude, agendaLongitude);

  const handleShareAgenda = async () => {
    const sharePayload = buildAgendaShareData({
      id: agendaId,
      title: agendaTitle,
      category: agendaCategory,
      date: agendaDate,
      time: agendaTime,
      location: agendaLocation,
      latitude: agendaLatitude,
      longitude: agendaLongitude,
      radiusMeters: resolvedRadius,
      enforceLocation,
      organizer: agendaOrganizer,
    });
    if (navigator.share) {
      try {
        await navigator.share({
          title: sharePayload.title,
          text: sharePayload.shareText,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    const ok = await copyToClipboard(sharePayload.shareText);
    if (ok) {
      showToast('Info agenda, peta & tautan presensi berhasil disalin', 'success');
    } else {
      showToast('Gagal membagikan info agenda', 'error');
    }
  };

  const handleDownloadPNG = () => {
    try {
      const svg = qrContainerRef.current?.querySelector('svg');
      if (!svg) return;

      const svgData = new XMLSerializer().serializeToString(svg);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const img = new Image();

      canvas.width = 640;
      canvas.height = 760;

      img.onload = () => {
        if (!ctx) return;
        ctx.fillStyle = '#064e3b';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('PRESENSI DIGITAL IPNU IPPNU', 320, 52);

        ctx.font = 'bold 17px sans-serif';
        ctx.fillStyle = '#a7f3d0';
        ctx.fillText(agendaTitle.slice(0, 42), 320, 88);

        if (agendaDate || agendaLocation) {
          ctx.font = '13px sans-serif';
          ctx.fillStyle = '#d1fae5';
          ctx.fillText(
            [agendaDate, agendaLocation].filter(Boolean).join(' • ').slice(0, 56),
            320,
            114
          );
        }

        ctx.fillStyle = '#FFFFFF';
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(110, 140, 420, 420, 28);
          ctx.fill();
        } else {
          ctx.fillRect(110, 140, 420, 420);
        }

        ctx.drawImage(img, 145, 175, 350, 350);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText(
          qrMode === 'dynamic'
            ? `QR DINAMIS • TOKEN ${qrPayload.token || ''}`
            : 'PINDAI UNTUK PRESENSI KEHADIRAN',
          320,
          610
        );

        ctx.font = '13px monospace';
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(`${window.location.origin}/presensi/public/${agendaId}`.slice(0, 56), 320, 646);

        ctx.font = '12px sans-serif';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText('Sistem Administrasi Terintegrasi PC IPNU IPPNU Kab. Cirebon', 320, 700);

        const a = document.createElement('a');
        const modeTag = qrMode === 'dynamic' ? 'Dinamis' : 'Poster';
        a.download = `QR_${modeTag}_${agendaTitle.replace(/[^a-zA-Z0-9]/g, '_')}.png`;
        a.href = canvas.toDataURL('image/png');
        a.click();
        showToast('Gambar QR Code Presensi berhasil diunduh', 'success');
      };

      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
    } catch (err) {
      console.error('Download QR failed:', err);
      showToast('Gagal mengunduh QR Code', 'error');
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className={cn(
            "bg-[var(--bg-card)] border border-[var(--border-main)] shadow-2xl overflow-hidden transition-all my-auto",
            isProjectorMode
              ? "w-full max-w-4xl rounded-3xl"
              : "w-full max-w-md rounded-[32px]"
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-main)] bg-[var(--bg-app)]/40">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <QrCode size={20} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-[var(--text-main)] uppercase tracking-wider">
                    QR Presensi Agenda
                  </h3>
                  {qrMode === 'dynamic' ? (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                      <ShieldCheck size={11} /> Dinamis
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-slate-500/15 text-[var(--text-muted)] border border-[var(--border-main)] text-[10px] font-bold uppercase tracking-wider">
                      Statis (Cetak)
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  Scan kamera untuk konfirmasi kehadiran peserta secara cepat
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsProjectorMode((prev) => !prev)}
                className="p-2 rounded-xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                title={isProjectorMode ? 'Perkecil Tampilan' : 'Mode Proyektor / Layar Meja'}
              >
                {isProjectorMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-[var(--bg-card)] hover:bg-rose-500/10 border border-[var(--border-main)] text-[var(--text-muted)] hover:text-rose-500 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Mode Tabs & Rotation Controls */}
          <div className="px-5 pt-4 space-y-3">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setQrMode('dynamic')}
                className={cn(
                  "py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5",
                  qrMode === 'dynamic'
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                )}
              >
                <RefreshCw size={13} />
                <span>QR Dinamis (Aman)</span>
              </button>
              <button
                type="button"
                onClick={() => setQrMode('static')}
                className={cn(
                  "py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5",
                  qrMode === 'static'
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                )}
              >
                <QrCode size={13} />
                <span>QR Poster Statis</span>
              </button>
            </div>

            {qrMode === 'dynamic' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Clock size={13} className="text-emerald-600 dark:text-emerald-400" />
                  <span className="font-bold text-[var(--text-muted)]">Rotasi otomatis:</span>
                  <div className="flex items-center gap-1">
                    {([15, 30, 60] as DynamicQrInterval[]).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setIntervalSeconds(sec)}
                        className={cn(
                          "px-2 py-0.5 rounded-lg font-mono font-bold text-[10px] border transition-all",
                          intervalSeconds === sec
                            ? "bg-emerald-600 text-white border-emerald-500"
                            : "bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]"
                        )}
                      >
                        {sec}d
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleManualRotate}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold text-[10px] flex items-center gap-1 transition-all active:scale-95"
                >
                  <RefreshCw size={11} /> Putar Baru
                </button>
              </div>
            )}
          </div>

          {/* Main Display Body */}
          <div className={cn(
            "p-5 flex flex-col items-center text-center",
            isProjectorMode ? "md:grid md:grid-cols-12 md:gap-8 md:text-left md:items-center md:p-8" : "space-y-4"
          )}>
            {/* QR Card Container */}
            <div className={cn(
              "flex flex-col items-center space-y-3",
              isProjectorMode && "md:col-span-6"
            )}>
              <div
                ref={qrContainerRef}
                className={cn(
                  "p-4 bg-white rounded-3xl shadow-xl border-4 transition-all relative",
                  qrMode === 'dynamic' ? "border-emerald-500/40" : "border-slate-300"
                )}
              >
                <QRCode
                  value={qrPayload.url}
                  size={isProjectorMode ? 280 : 210}
                  level="M"
                  fgColor="#022c22"
                />
              </div>

              {/* Countdown Bar for Dynamic Mode */}
              {qrMode === 'dynamic' && (
                <div className="w-full max-w-[260px] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-[var(--text-muted)] flex items-center gap-1">
                      <Lock size={11} className="text-emerald-600 dark:text-emerald-400" />
                      Token: <span className="font-mono text-[var(--text-main)]">{qrPayload.token}</span>
                    </span>
                    <span className={cn(
                      "font-mono font-black px-2 py-0.5 rounded-md border text-[10px]",
                      qrPayload.remainingSeconds <= 5
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    )}>
                      {qrPayload.remainingSeconds}s
                    </span>
                  </div>

                  <div className="w-full h-2 bg-[var(--bg-app)] rounded-full overflow-hidden border border-[var(--border-main)]">
                    <div
                      className={cn(
                        "h-full transition-all duration-700 ease-linear rounded-full",
                        qrPayload.remainingSeconds <= 5 ? "bg-amber-500" : "bg-emerald-500"
                      )}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Event Info & Live Counter */}
            <div className={cn(
              "space-y-3 w-full",
              isProjectorMode && "md:col-span-6 space-y-4"
            )}>
              <div className="space-y-1.5">
                <div className={cn(
                  "flex items-center gap-2 flex-wrap",
                  !isProjectorMode && "justify-center"
                )}>
                  {agendaCategory && (
                    <span className="px-2.5 py-0.5 rounded-md bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/25 text-[10px] font-black uppercase tracking-wider">
                      {agendaCategory}
                    </span>
                  )}
                  {attendeeCount !== null && (
                    <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                      <Users size={11} /> {attendeeCount} Hadir
                    </span>
                  )}
                </div>

                <h2 className={cn(
                  "font-black text-[var(--text-main)] leading-snug",
                  isProjectorMode ? "text-xl md:text-2xl" : "text-base line-clamp-2"
                )}>
                  {agendaTitle}
                </h2>

                {agendaOrganizer && (
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {agendaOrganizer}
                  </p>
                )}
              </div>

              {(agendaDate || agendaLocation || agendaTime || agendaRadiusMeters !== undefined || agendaEnforceLocation !== undefined) && (
                <div className={cn(
                  "p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5 text-xs text-[var(--text-muted)]",
                  !isProjectorMode && "text-left"
                )}>
                  {agendaDate && (
                    <div className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                      <Calendar size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{agendaDate}</span>
                      {agendaTime && (
                        <span className="text-[var(--text-muted)] font-mono text-[11px]">• {agendaTime} WIB</span>
                      )}
                    </div>
                  )}
                  {agendaLocation && (
                    <div className="flex items-center justify-between gap-2 font-medium">
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{agendaLocation}</span>
                      </div>
                      {hasVenueCoords && (
                        <a
                          href={`https://www.google.com/maps?q=${agendaLatitude},${agendaLongitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                        >
                          <Navigation size={10} /> Maps
                        </a>
                      )}
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-[11px] font-semibold">
                    <ShieldCheck size={13} className={enforceLocation ? "text-emerald-600 dark:text-emerald-400 shrink-0" : "text-sky-500 shrink-0"} />
                    <span className={enforceLocation ? "text-[var(--text-main)]" : "text-sky-600 dark:text-sky-400"}>
                      {enforceLocation
                        ? `Geofence aktif · Radius presensi ${resolvedRadius} meter`
                        : 'Bebas Lokasi (tanpa pembatasan radius)'}
                    </span>
                  </div>
                </div>
              )}

              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-[var(--text-main)] leading-relaxed">
                {qrMode === 'dynamic' ? (
                  <>
                    <strong>Anti-Titip Absen Aktif:</strong> Kode QR otomatis berganti setiap <strong>{intervalSeconds} detik</strong>. Peserta cukup memindai melalui kamera aplikasi (menu <strong>Scan QR</strong>) atau kamera HP untuk presensi instan.
                  </>
                ) : (
                  <>
                    <strong>Mode Poster Statis:</strong> Tautan tetap berlaku sepanjang jadwal acara. Cocok untuk dicetak di spanduk, banner meja panitia, atau dibagikan di grup WhatsApp.
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Action Buttons Footer */}
          <div className="px-5 py-4 border-t border-[var(--border-main)] bg-[var(--bg-app)]/40 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] text-[11px] font-bold transition-all cursor-pointer"
            >
              {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
              <span>{copied ? 'Tersalin' : 'Salin Link'}</span>
            </button>

            <button
              type="button"
              onClick={handleShareAgenda}
              className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] text-[11px] font-bold transition-all cursor-pointer"
            >
              <Share2 size={15} className="text-emerald-500" />
              <span>Bagikan Info</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPNG}
              className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] text-[11px] font-bold transition-all cursor-pointer"
            >
              <Download size={15} className="text-teal-600 dark:text-teal-400" />
              <span>Unduh PNG</span>
            </button>

            <a
              href={qrPayload.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shadow-md shadow-emerald-600/20 transition-all text-center"
            >
              <ExternalLink size={15} />
              <span>Buka Form</span>
            </a>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
