import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  X, Camera, Upload, QrCode, ArrowUpRight, AlertCircle,
  ExternalLink, CheckCircle2, UserCheck, Calendar, BookOpen,
  Copy, Check, FlipHorizontal, ArrowRight, ShieldCheck,
  MapPin, Clock, Navigation, RefreshCw, Lock
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { addDoc, collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from './FirebaseProvider';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import {
  parseAgendaQRPayload,
  verifyDynamicAgendaToken,
  stripUndefined,
  DynamicQrPayloadInfo,
  DynamicQrVerificationResult
} from '../utils/dynamicQrUtils';
import {
  getDeviceCoordinates,
  validateAttendanceEligibility,
  formatDistance,
  AttendanceValidationResult
} from '../utils/geoUtils';
import { getAgendaScheduleStatus } from '../utils/agendaScheduleUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import { parseVerifyUrlTarget } from '../utils/skVerifyUtils';

interface GlobalQRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ParsedQRResult {
  raw: string;
  type: 'attendance' | 'sk_kepengurusan' | 'member_kta' | 'quran' | 'internal_link' | 'external_link' | 'text';
  title: string;
  description: string;
  actionLabel?: string;
  actionPath?: string;
  externalUrl?: string;
  details?: Record<string, string>;
  agendaPayload?: DynamicQrPayloadInfo;
  dynamicVerification?: DynamicQrVerificationResult;
}

export const GlobalQRScannerModal: React.FC<GlobalQRScannerModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, userData } = useFirebase();

  const [activeTab, setActiveTab] = useState<'camera' | 'file'>('camera');
  const [isScanning, setIsScanning] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ParsedQRResult | null>(null);
  const [copied, setCopied] = useState(false);

  // Instant Dynamic QR Check-In State
  const [loadingAgendaCheckIn, setLoadingAgendaCheckIn] = useState(false);
  const [agendaDocData, setAgendaDocData] = useState<any | null>(null);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [alreadyCheckedInId, setAlreadyCheckedInId] = useState<string | null>(null);
  const [isSubmittingCheckIn, setIsSubmittingCheckIn] = useState(false);
  const [instantSuccessId, setInstantSuccessId] = useState<string | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readerElementId = 'global-qr-camera-viewport';

  const playBeep = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch {}
  };

  const resetInstantAttendanceState = () => {
    setLoadingAgendaCheckIn(false);
    setAgendaDocData(null);
    setUserCoords(null);
    setIsLocatingGps(false);
    setGpsError(null);
    setAlreadyCheckedInId(null);
    setIsSubmittingCheckIn(false);
    setInstantSuccessId(null);
  };

  const fetchGpsLocation = async () => {
    setIsLocatingGps(true);
    setGpsError(null);
    try {
      const coords = await getDeviceCoordinates();
      setUserCoords({ lat: coords.lat, lng: coords.lng });
      return { lat: coords.lat, lng: coords.lng };
    } catch (err: any) {
      setGpsError(err?.message || 'Sensor GPS tidak tersedia.');
      return null;
    } finally {
      setIsLocatingGps(false);
    }
  };

  const prepareInstantAttendance = async (
    payload: DynamicQrPayloadInfo,
    verification: DynamicQrVerificationResult
  ) => {
    setLoadingAgendaCheckIn(true);
    setAgendaDocData(null);
    setAlreadyCheckedInId(null);
    setInstantSuccessId(null);

    try {
      // Load agenda & GPS coordinates in parallel
      const agendaPromise = getDoc(doc(db, 'agendas', payload.agendaId));
      const gpsPromise = fetchGpsLocation();

      const [agendaSnap] = await Promise.all([agendaPromise, gpsPromise]);

      if (agendaSnap.exists()) {
        const data: Record<string, any> = { id: agendaSnap.id, ...agendaSnap.data() };
        const schedule = getAgendaScheduleStatus(data);
        setAgendaDocData(data);
        setScanResult((prev) =>
          prev && prev.type === 'attendance'
            ? {
                ...prev,
                title: data.title || prev.title,
                description: schedule.isExpired
                  ? (schedule.lockReason || 'Agenda ini sudah melewati jadwal sehingga tidak dapat dibuka untuk presensi.')
                  : verification.isAcceptable
                    ? verification.isDynamic
                      ? 'Kode QR Dinamis terverifikasi aktif. Anda dapat konfirmasi kehadiran dalam 1 ketukan.'
                      : 'Kode QR Presensi kegiatan ditemukan. Konfirmasi kehadiran atau buka formulir lengkap.'
                    : verification.message
              }
            : prev
        );
      } else {
        setAgendaDocData(null);
      }

      // Check existing attendance for current signed-in user
      if (user) {
        const myNia = (userData?.nomorIndukAnggota || userData?.nia || '').trim();
        const myName = (userData?.displayName || user.displayName || user.email || '').trim().toLowerCase();
        const attSnap = await getDocs(
          query(collection(db, 'attendances'), where('meetingId', '==', payload.agendaId))
        );
        const existingDoc = attSnap.docs.find((d) => {
          const item = d.data();
          if (myNia && item.memberNia === myNia) return true;
          if (myName && (item.memberName || '').trim().toLowerCase() === myName) return true;
          return false;
        });
        if (existingDoc) {
          setAlreadyCheckedInId(existingDoc.id);
        }
      }
    } catch (err) {
      console.warn('Instant attendance preparation notice:', err);
    } finally {
      setLoadingAgendaCheckIn(false);
    }
  };

  const parseQRContent = (decodedText: string): ParsedQRResult => {
    const text = decodedText.trim();

    // 1. Dynamic or Static Attendance Agenda QR
    const agendaPayload = parseAgendaQRPayload(text);
    if (agendaPayload) {
      const verification = verifyDynamicAgendaToken(
        agendaPayload.agendaId,
        agendaPayload.token,
        agendaPayload.slot,
        agendaPayload.intervalSeconds
      );

      const queryString = agendaPayload.isDynamic && agendaPayload.token && agendaPayload.slot
        ? `?dyn=${encodeURIComponent(agendaPayload.token)}&slot=${agendaPayload.slot}&iv=${agendaPayload.intervalSeconds}`
        : '';

      return {
        raw: text,
        type: 'attendance',
        title: agendaPayload.isDynamic ? 'QR Dinamis Presensi Kegiatan' : 'Presensi Kegiatan & Acara',
        description: verification.isAcceptable
          ? verification.isDynamic
            ? 'QR Dinamis aktif terverifikasi. Memuat detail agenda...'
            : 'Kode QR terhubung ke sesi presensi acara Caruban Core.'
          : verification.message,
        actionLabel: 'Buka Formulir Presensi',
        actionPath: `/presensi/public/${agendaPayload.agendaId}${queryString}`,
        agendaPayload,
        dynamicVerification: verification,
        details: {
          'ID Agenda': agendaPayload.agendaId,
          ...(agendaPayload.isDynamic && agendaPayload.token
            ? { 'Token Dinamis': `${agendaPayload.token} (Slot #${agendaPayload.slot})` }
            : {})
        }
      };
    }

    // 2. Member KTA (Kartu Tanda Anggota IPNU / IPPNU)
    const ktaMatch = text.match(/^(IPNU|IPPNU):(.+)$/i);
    if (ktaMatch) {
      const banom = ktaMatch[1].toUpperCase();
      const parts = ktaMatch[2].split(':');
      const nia = parts[0] || '-';
      const name = parts.slice(1).join(':') || `Anggota ${banom}`;
      return {
        raw: text,
        type: 'member_kta',
        title: `KTA Digital ${banom}`,
        description: `Teridentifikasi atas nama ${name} (${nia}).`,
        actionLabel: 'Buka Rekap Data Anggota',
        actionPath: `/anggota?search=${encodeURIComponent(nia)}`,
        details: {
          'Organisasi': banom,
          'Nama Kader': name,
          'Nomor Induk Anggota': nia
        }
      };
    }

    // Check JSON formatted KTA
    try {
      const json = JSON.parse(text);
      if (json.nia || json.nomorIndukAnggota) {
        const nia = json.nia || json.nomorIndukAnggota;
        const name = json.name || json.namaLengkap || 'Anggota';
        return {
          raw: text,
          type: 'member_kta',
          title: 'KTA Digital Terverifikasi',
          description: `Kader ${name} (${nia}).`,
          actionLabel: 'Lihat Data Anggota',
          actionPath: `/anggota?search=${encodeURIComponent(nia)}`,
          details: {
            'Nama Lengkap': name,
            'NIA': nia,
            'Sekolah/Komisariat': json.sekolah || json.namaSekolah || '-'
          }
        };
      }
    } catch {}

    // 3. Al-Qur'an Link or Code
    if (text.includes('/alquran?surah=') || text.startsWith('QURAN:')) {
      let surah = '1';
      let ayah: string | undefined = undefined;
      if (text.startsWith('QURAN:')) {
        const parts = text.split(':');
        surah = parts[1] || '1';
        ayah = parts[2];
      } else {
        try {
          const url = new URL(text);
          surah = url.searchParams.get('surah') || '1';
          ayah = url.searchParams.get('ayah') || undefined;
        } catch {}
      }
      return {
        raw: text,
        type: 'quran',
        title: 'Ayat Al-Qur\'an Digital',
        description: `Tautan langsung ke Surah ke-${surah}${ayah ? ` Ayat ${ayah}` : ''}.`,
        actionLabel: 'Buka di Al-Qur\'an',
        actionPath: `/alquran?surah=${surah}${ayah ? `&ayah=${ayah}` : ''}`,
        details: {
          'Nomor Surah': surah,
          ...(ayah ? { 'Nomor Ayat': ayah } : {})
        }
      };
    }

    // 3b. Verifikasi SK Kepengurusan atau Surat Digital (Lintas Host / Origin)
    const verifyTarget = parseVerifyUrlTarget(text);
    if (verifyTarget) {
      if (verifyTarget.kind === 'sk_kepengurusan') {
        return {
          raw: text,
          type: 'sk_kepengurusan',
          title: 'Verifikasi SK Kepengurusan',
          description: 'Kode QR resmi legalitas SK Ruang Kerja Kepengurusan IPNU–IPPNU.',
          actionLabel: 'Buka Hasil Verifikasi SK',
          actionPath: verifyTarget.path,
          details: {
            'ID Ruang Kerja': verifyTarget.workspaceId || '-',
            ...(verifyTarget.nomorSk ? { 'Nomor SK': verifyTarget.nomorSk } : {}),
          },
        };
      }
      return {
        raw: text,
        type: 'internal_link',
        title: 'Verifikasi Surat Digital',
        description: `Membuka halaman validasi dokumen nomor ${verifyTarget.suratId || '-'}.`,
        actionLabel: 'Verifikasi Surat Sekarang',
        actionPath: verifyTarget.path,
        details: {
          'Nomor / ID Surat': verifyTarget.suratId || '-',
        },
      };
    }

    // 4. Internal Caruban Core App Links
    if (text.startsWith('/') || (text.includes(window.location.host) && !text.includes('/presensi/public/'))) {
      let path = text;
      try {
        if (text.startsWith('http')) {
          const urlObj = new URL(text);
          path = urlObj.pathname + urlObj.search;
        }
      } catch {}

      return {
        raw: text,
        type: 'internal_link',
        title: 'Akses Cepat Modul Caruban',
        description: `Membuka halaman sistem: ${path}`,
        actionLabel: 'Buka Menu Sekarang',
        actionPath: path
      };
    }

    // 5. External Web Link
    if (text.startsWith('http://') || text.startsWith('https://')) {
      return {
        raw: text,
        type: 'external_link',
        title: 'Tautan Web Eksternal',
        description: text,
        actionLabel: 'Kunjungi Tautan',
        externalUrl: text
      };
    }

    // 6. Plain Text / NIA Code
    if (/^10\.20\.\w+\.\d+\.\d+$/i.test(text)) {
      return {
        raw: text,
        type: 'member_kta',
        title: 'Nomor Induk Anggota (NIA)',
        description: `Format NIA resmi: ${text}`,
        actionLabel: 'Cari Anggota Ini',
        actionPath: `/anggota?search=${encodeURIComponent(text)}`,
        details: { 'Nomor Induk': text }
      };
    }

    return {
      raw: text,
      type: 'text',
      title: 'Teks Terbaca',
      description: text.length > 120 ? text.slice(0, 120) + '...' : text
    };
  };

  const handleDecoded = (decodedText: string) => {
    playBeep();
    stopCamera();
    resetInstantAttendanceState();
    const result = parseQRContent(decodedText);
    setScanResult(result);

    if (result.type === 'attendance' && result.agendaPayload && result.dynamicVerification) {
      prepareInstantAttendance(result.agendaPayload, result.dynamicVerification);
    }
  };

  const startCamera = async () => {
    setScanError(null);
    try {
      setTimeout(async () => {
        try {
          if (!scannerRef.current) {
            scannerRef.current = new Html5Qrcode(readerElementId, {
              formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
              verbose: false
            });
          }

          await scannerRef.current.start(
            { facingMode },
            {
              fps: 15,
              qrbox: { width: 240, height: 240 }
            },
            (decodedText) => {
              handleDecoded(decodedText);
            },
            () => {}
          );
          setIsScanning(true);
        } catch (err: any) {
          console.warn('Camera error:', err);
          setScanError('Tidak dapat membuka kamera. Periksa izin browser atau gunakan opsi Unggah Foto.');
          setIsScanning(false);
        }
      }, 250);
    } catch (err: any) {
      setScanError(err?.message || 'Gagal memulai kamera.');
      setIsScanning(false);
    }
  };

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch (e) {
        console.warn('Stop scanner exception:', e);
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setScanError(null);
    try {
      const dummyId = 'global-qr-file-dummy';
      let dummyEl = document.getElementById(dummyId);
      if (!dummyEl) {
        dummyEl = document.createElement('div');
        dummyEl.id = dummyId;
        dummyEl.style.display = 'none';
        document.body.appendChild(dummyEl);
      }

      const fileScanner = new Html5Qrcode(dummyId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false
      });

      const decodedText = await fileScanner.scanFile(file, true);
      fileScanner.clear();
      handleDecoded(decodedText);
    } catch (err) {
      setScanError('Tidak ditemukan kode QR pada gambar yang diunggah. Pastikan gambar jelas dan tidak buram.');
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleFlipCamera = async () => {
    await stopCamera();
    setFacingMode(prev => prev === 'environment' ? 'user' : 'environment');
  };

  const handleExecuteAction = () => {
    if (!scanResult?.actionPath) return;
    if (scanResult.type === 'attendance' && isAgendaExpiredLocked) {
      showToast(agendaSchedule?.lockReason || 'Agenda sudah melewati jadwal dan tidak dapat dibuka.', 'error');
      return;
    }
    onClose();
    navigate(scanResult.actionPath);
  };

  const handleCopyRaw = async () => {
    if (!scanResult) return;
    const ok = await copyToClipboard(scanResult.raw);
    if (ok) {
      setCopied(true);
      showToast('Teks QR berhasil disalin', 'success');
      setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('Gagal menyalin teks QR', 'error');
    }
  };

  const handleResetScan = () => {
    setScanResult(null);
    setScanError(null);
    resetInstantAttendanceState();
    if (activeTab === 'camera') {
      startCamera();
    }
  };

  const agendaSchedule = agendaDocData ? getAgendaScheduleStatus(agendaDocData) : null;
  const isAgendaExpiredLocked = Boolean(agendaSchedule?.isExpired);

  const eligibility: AttendanceValidationResult | null = agendaDocData
    ? validateAttendanceEligibility(agendaDocData, userCoords)
    : null;

  const handleInstantCheckIn = async () => {
    if (!user || !scanResult?.agendaPayload || !agendaDocData) return;
    if (isAgendaExpiredLocked) {
      showToast(agendaSchedule?.lockReason || 'Agenda sudah melewati jadwal. Presensi otomatis ditutup.', 'error');
      return;
    }
    const verification = scanResult.dynamicVerification;
    if (!verification || !verification.isAcceptable) {
      showToast(verification?.message || 'Kode QR tidak valid atau kedaluwarsa.', 'error');
      return;
    }

    // Re-check dynamic QR freshness right before submit (with 1-slot grace)
    if (verification.isDynamic) {
      const recheck = verifyDynamicAgendaToken(
        scanResult.agendaPayload.agendaId,
        scanResult.agendaPayload.token,
        scanResult.agendaPayload.slot,
        scanResult.agendaPayload.intervalSeconds
      );
      if (!recheck.isAcceptable) {
        setScanResult((prev) => prev ? { ...prev, dynamicVerification: recheck } : prev);
        showToast(recheck.message, 'error');
        return;
      }
    }

    if (eligibility && !eligibility.isAllowed) {
      showToast(
        eligibility.timeStatus !== 'during'
          ? (eligibility.timeReason || 'Di luar waktu kegiatan.')
          : (eligibility.locationReason || 'Lokasi belum berada dalam radius acara.'),
        'error'
      );
      return;
    }

    setIsSubmittingCheckIn(true);
    try {
      const nowIso = new Date().toISOString();
      const memberName = userData?.displayName || user.displayName || user.email || 'Kader IPNU IPPNU';
      const memberNia = userData?.nomorIndukAnggota || userData?.nia || 'KADER';
      const memberSekolah = userData?.namaSekolah || userData?.komisariat || agendaDocData.organizer || 'Pelajar NU Kab. Cirebon';
      const memberPimpinan = userData?.statusPimpinan || userData?.role || 'Anggota';

      const record = stripUndefined({
        meetingId: scanResult.agendaPayload.agendaId,
        meetingTitle: agendaDocData.title || 'Agenda Kegiatan',
        memberId: userData?.memberId || user.uid,
        memberName,
        memberNia,
        memberSekolah,
        memberPimpinan,
        isGuest: false,
        status: 'Hadir',
        scannedAt: nowIso,
        createdAt: nowIso,
        scannedBy: verification.isDynamic ? 'QR Dinamis (Kamera App)' : 'QR Agenda (Kamera App)',
        checkInMethod: verification.isDynamic ? 'dynamic_qr_camera' : 'static_qr_camera',
        qrTokenSlot: verification.slot,
        attendeeCoords: userCoords || undefined,
        distanceMeters: eligibility?.distanceMeters
      });

      const docRef = await addDoc(collection(db, 'attendances'), record);
      setInstantSuccessId(docRef.id);
      setAlreadyCheckedInId(docRef.id);
      playBeep();
      showToast(`Presensi berhasil dicatat untuk ${memberName}`, 'success');
    } catch (err: any) {
      console.error('Instant check-in failed:', err);
      showToast('Gagal menyimpan presensi: ' + (err?.message || 'Coba lagi'), 'error');
    } finally {
      setIsSubmittingCheckIn(false);
    }
  };

  useEffect(() => {
    if (isOpen && !scanResult && activeTab === 'camera') {
      startCamera();
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, activeTab, facingMode]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[100] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="bg-zinc-950 border border-zinc-800 rounded-[36px] w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[90vh] text-white"
        >
          {/* Header */}
          <div className="p-5 border-b border-zinc-800/80 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <QrCode size={20} />
              </div>
              <div>
                <h3 className="font-black text-sm tracking-tight text-white flex items-center gap-1.5">
                  Pemindai QR Code Terpadu
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[9px] font-black uppercase">
                    Cepat
                  </span>
                </h3>
                <p className="text-[11px] text-zinc-400">Presensi QR dinamis, KTA anggota, atau akses modul</p>
              </div>
            </div>

            <button
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="p-2 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Mode Switch Tabs (Only when not viewing scan result) */}
          {!scanResult && (
            <div className="px-5 pt-3">
              <div className="grid grid-cols-2 p-1 bg-zinc-900 rounded-2xl border border-zinc-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('camera');
                  }}
                  className={cn(
                    "py-2 rounded-xl transition-all flex items-center justify-center gap-1.5",
                    activeTab === 'camera' ? "bg-emerald-600 text-white shadow-md" : "text-zinc-400 hover:text-white"
                  )}
                >
                  <Camera size={14} /> Kamera Langsung
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setActiveTab('file');
                  }}
                  className={cn(
                    "py-2 rounded-xl transition-all flex items-center justify-center gap-1.5",
                    activeTab === 'file' ? "bg-emerald-600 text-white shadow-md" : "text-zinc-400 hover:text-white"
                  )}
                >
                  <Upload size={14} /> Unggah Gambar
                </button>
              </div>
            </div>
          )}

          {/* Body Content */}
          <div className="p-5 overflow-y-auto space-y-4">
            {scanError && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2.5">
                <AlertCircle size={16} className="shrink-0 text-rose-400 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold">Pemindaian Gagal</p>
                  <p className="text-[11px] text-rose-200/80 mt-0.5">{scanError}</p>
                </div>
              </div>
            )}

            {/* SCAN RESULT VIEW */}
            {scanResult ? (
              <div className="space-y-4 py-1">
                {/* Main Card */}
                <div className="p-5 rounded-3xl bg-zinc-900 border border-zinc-800 space-y-3">
                  <div className="flex items-center gap-2.5">
                    {scanResult.type === 'attendance' && (
                      <div className={cn(
                        "p-2 rounded-xl border",
                        scanResult.dynamicVerification?.isAcceptable
                          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                          : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                      )}>
                        {scanResult.dynamicVerification?.isAcceptable ? <ShieldCheck size={20} /> : <Lock size={20} />}
                      </div>
                    )}
                    {scanResult.type === 'sk_kepengurusan' && (
                      <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        <ShieldCheck size={20} />
                      </div>
                    )}
                    {scanResult.type === 'member_kta' && (
                      <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <UserCheck size={20} />
                      </div>
                    )}
                    {scanResult.type === 'quran' && (
                      <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
                        <BookOpen size={20} />
                      </div>
                    )}
                    {scanResult.type === 'internal_link' && (
                      <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <ArrowUpRight size={20} />
                      </div>
                    )}
                    {scanResult.type === 'external_link' && (
                      <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        <ExternalLink size={20} />
                      </div>
                    )}
                    {scanResult.type === 'text' && (
                      <div className="p-2 rounded-xl bg-zinc-800 text-zinc-300 border border-zinc-700">
                        <QrCode size={20} />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <span className={cn(
                        "text-[10px] font-black uppercase tracking-wider",
                        scanResult.type === 'attendance' && !scanResult.dynamicVerification?.isAcceptable
                          ? "text-rose-400"
                          : "text-emerald-400"
                      )}>
                        {scanResult.type === 'attendance'
                          ? scanResult.dynamicVerification?.isDynamic
                            ? scanResult.dynamicVerification.isAcceptable
                              ? 'QR Dinamis Terverifikasi'
                              : 'QR Dinamis Kedaluwarsa'
                            : 'Presensi Acara'
                          : scanResult.type === 'sk_kepengurusan'
                            ? 'Legalitas SK Resmi'
                            : 'Hasil Pemindaian'}
                      </span>
                      <h4 className="font-black text-sm text-white truncate">{scanResult.title}</h4>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed bg-zinc-950/60 p-3 rounded-2xl border border-zinc-800/60 font-sans">
                    {scanResult.description}
                  </p>

                  {/* Dynamic Attendance Rich Panel */}
                  {scanResult.type === 'attendance' && (
                    <div className="space-y-3 pt-1">
                      {loadingAgendaCheckIn ? (
                        <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
                          <RefreshCw size={14} className="animate-spin text-emerald-400" />
                          <span>Memverifikasi jadwal, lokasi GPS, & data peserta...</span>
                        </div>
                      ) : agendaDocData ? (
                        <div className="space-y-2.5">
                          <div className="p-3 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-1.5 text-[11px] text-zinc-300">
                            <div className="flex items-center gap-2">
                              <Calendar size={13} className="text-emerald-400 shrink-0" />
                              <span>{agendaDocData.date || '-'}</span>
                              {(agendaDocData.startTime || agendaDocData.time) && (
                                <span className="font-mono text-zinc-400">• {agendaDocData.startTime || agendaDocData.time} WIB</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <MapPin size={13} className="text-emerald-400 shrink-0" />
                              <span className="truncate">{agendaDocData.location || 'Lokasi Acara'}</span>
                            </div>
                          </div>

                          {/* Validation status */}
                          {eligibility && (
                            <div className={cn(
                              "p-3 rounded-2xl border text-[11px] space-y-1.5",
                              eligibility.isAllowed
                                ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                                : "bg-amber-500/10 border-amber-500/25 text-amber-200"
                            )}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold flex items-center gap-1.5">
                                  <Clock size={12} />
                                  {eligibility.timeStatus === 'during' ? 'Waktu Sesuai' : 'Di Luar Jadwal'}
                                </span>
                                <span className="font-bold flex items-center gap-1.5">
                                  <Navigation size={12} />
                                  {userCoords
                                    ? eligibility.locationStatus === 'inside'
                                      ? `Dalam Radius (${formatDistance(eligibility.distanceMeters || 0)})`
                                      : `Jarak ${formatDistance(eligibility.distanceMeters || 0)}`
                                    : 'GPS Belum Aktif'}
                                </span>
                              </div>

                              {!eligibility.isAllowed && (
                                <div className="flex items-center justify-between gap-2 pt-1">
                                  <span className="text-[10px] opacity-90">
                                    {eligibility.timeStatus !== 'during'
                                      ? eligibility.timeReason
                                      : (gpsError || eligibility.locationReason)}
                                  </span>
                                  {eligibility.locationStatus !== 'inside' && (
                                    <button
                                      type="button"
                                      onClick={fetchGpsLocation}
                                      disabled={isLocatingGps}
                                      className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-emerald-400 font-bold text-[10px] shrink-0 border border-zinc-700"
                                    >
                                      {isLocatingGps ? 'Cek...' : 'Cek GPS'}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Instant Check-in Success / Duplicate / 1-Tap Action */}
                          {isAgendaExpiredLocked ? (
                            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-center space-y-1.5">
                              <div className="flex items-center justify-center gap-2 text-rose-400 font-black text-xs">
                                <Lock size={15} />
                                <span>Agenda Terlewat · Presensi Ditutup</span>
                              </div>
                              <p className="text-[11px] text-rose-200/90 leading-relaxed">
                                {agendaSchedule?.lockReason || 'Agenda sudah melewati jadwal sehingga tidak dapat dibuka untuk absensi.'}
                              </p>
                            </div>
                          ) : instantSuccessId || alreadyCheckedInId ? (
                            <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-center space-y-2.5">
                              <div className="flex items-center justify-center gap-2 text-emerald-300 font-black text-xs">
                                <CheckCircle2 size={16} />
                                <span>{instantSuccessId ? 'Presensi Berhasil Dicatat!' : 'Anda Sudah Tercatat Hadir'}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const targetId = instantSuccessId || alreadyCheckedInId;
                                  onClose();
                                  navigate(`/event-summary/${scanResult.agendaPayload?.agendaId}/${targetId}`);
                                }}
                                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs transition-all"
                              >
                                Lihat Summary & E-Card Presensi
                              </button>
                            </div>
                          ) : scanResult.dynamicVerification?.isAcceptable && user ? (
                            <button
                              type="button"
                              onClick={handleInstantCheckIn}
                              disabled={isSubmittingCheckIn || (eligibility ? !eligibility.isAllowed : false)}
                              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30 active:scale-95"
                            >
                              {isSubmittingCheckIn ? (
                                <>
                                  <RefreshCw size={15} className="animate-spin" />
                                  <span>Mencatat Kehadiran...</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 size={16} />
                                  <span>Konfirmasi Hadir Instan ({userData?.displayName || user.displayName || 'Saya'})</span>
                                </>
                              )}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px]">
                          Agenda ini tidak ditemukan atau sudah dihapus dari Menu Agenda.
                        </div>
                      )}
                    </div>
                  )}

                  {scanResult.details && (
                    <div className="space-y-1.5 pt-2 border-t border-zinc-800 text-xs">
                      {Object.entries(scanResult.details).map(([key, value]) => (
                        <div key={key} className="flex justify-between items-center text-[11px]">
                          <span className="text-zinc-500">{key}:</span>
                          <span className="font-bold text-white text-right truncate max-w-[200px]">{value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary / Fallback Action Button */}
                {scanResult.actionLabel &&
                  !(scanResult.type === 'attendance' && ((!loadingAgendaCheckIn && !agendaDocData) || isAgendaExpiredLocked)) && (
                  scanResult.externalUrl && !scanResult.actionPath ? (
                    <a
                      href={scanResult.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onClose()}
                      className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30"
                    >
                      <span>{scanResult.actionLabel}</span>
                      <ArrowRight size={14} />
                    </a>
                  ) : (
                    <button
                      onClick={handleExecuteAction}
                      className={cn(
                        "w-full py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2",
                        scanResult.type === 'attendance' && (instantSuccessId || alreadyCheckedInId || (scanResult.dynamicVerification?.isAcceptable && user))
                          ? "bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200"
                          : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30"
                      )}
                    >
                      <span>{scanResult.actionLabel}</span>
                      <ArrowRight size={14} />
                    </button>
                  )
                )}

                {/* Secondary Actions */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={handleCopyRaw}
                    className="py-3 px-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-200 transition-all flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                    {copied ? 'Tersalin' : 'Salin Teks'}
                  </button>

                  <button
                    onClick={handleResetScan}
                    className="py-3 px-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-emerald-400 transition-all flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    <Camera size={14} />
                    Pindai Lagi
                  </button>
                </div>
              </div>
            ) : activeTab === 'camera' ? (
              /* LIVE CAMERA SCANNER VIEW */
              <div className="space-y-3">
                <div className="relative rounded-3xl overflow-hidden bg-black border border-zinc-800 min-h-[260px] flex items-center justify-center">
                  <div id={readerElementId} className="w-full" />

                  {/* Camera overlay guideline */}
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-56 h-56 border-2 border-emerald-500/60 rounded-3xl relative">
                      <div className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
                      <div className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
                      <div className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
                      <div className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-zinc-400 px-2">
                  <span className="text-[11px]">Arahkan kamera ke QR Dinamis Agenda atau KTA</span>
                  <button
                    onClick={handleFlipCamera}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-[11px] font-bold transition-all"
                  >
                    <FlipHorizontal size={13} /> Ganti Kamera
                  </button>
                </div>
              </div>
            ) : (
              /* FILE / GALLERY UPLOAD VIEW */
              <div className="space-y-4 py-4 text-center">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-zinc-700 hover:border-emerald-500 rounded-3xl p-8 cursor-pointer transition-all bg-zinc-900/50 hover:bg-zinc-900 group"
                >
                  <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform">
                    <Upload size={30} />
                  </div>
                  <h4 className="text-sm font-bold text-white">Pilih Foto atau Screenshot QR</h4>
                  <p className="text-xs text-zinc-500 mt-1 max-w-xs mx-auto">
                    Pilih tangkapan layar KTA atau poster presensi kegiatan dari galeri ponsel Anda.
                  </p>
                  <span className="inline-block mt-4 px-4 py-2 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold">
                    Jelajahi File
                  </span>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
