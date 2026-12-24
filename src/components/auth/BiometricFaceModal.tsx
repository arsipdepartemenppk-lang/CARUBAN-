import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera,
  CheckCircle2,
  Fingerprint,
  Loader2,
  ScanFace,
  ShieldCheck,
  X,
  AlertCircle,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  BiometricVerifyResult,
  averageFaceDescriptors,
  computeFrameMotionDelta,
  enrollFaceDescriptor,
  extractFaceDescriptorFromVideo,
  isInCrossOriginIframe,
  loadLocalBiometricPrefs,
  saveLocalBiometricPrefs,
  verifyFaceDescriptor,
} from '../../utils/biometricAuth';
import { cn } from '../../lib/utils';

export type BiometricModalMode = 'enroll-face' | 'verify-face' | 'setup-prompt';

export interface BiometricFaceModalProps {
  isOpen: boolean;
  mode: BiometricModalMode;
  email?: string;
  userUid?: string;
  onClose: () => void;
  onEnrolled?: () => void;
  onVerified?: (result: BiometricVerifyResult) => void;
  onActivatePasskey?: () => Promise<void> | void;
  onStartFaceEnroll?: () => void;
  passkeyBusy?: boolean;
  passkeyMessage?: string;
  passkeyError?: string;
  passkeySupported?: boolean;
}

const REQUIRED_ENROLL_SAMPLES = 3;
const MOTION_LIVENESS_THRESHOLD = 1.5;
const CUMULATIVE_MOTION_TARGET = 3.0;

export const BiometricFaceModal: React.FC<BiometricFaceModalProps> = ({
  isOpen,
  mode,
  email = '',
  userUid,
  onClose,
  onEnrolled,
  onVerified,
  onActivatePasskey,
  onStartFaceEnroll,
  passkeyBusy = false,
  passkeyMessage = '',
  passkeyError = '',
  passkeySupported = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [statusText, setStatusText] = useState('Menyiapkan kamera...');
  const [qualityOk, setQualityOk] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Enrollment progress
  const [samples, setSamples] = useState<number[][]>([]);
  const lastPatchRef = useRef<number[] | null>(null);

  // Verification liveness state
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [motionScore, setMotionScore] = useState(0);
  const [verifyAttempted, setVerifyAttempted] = useState(false);
  const cumulativeMotionRef = useRef(0);
  const samplesLengthRef = useRef(0);
  const livenessPassedRef = useRef(false);
  const processingRef = useRef(false);
  const successMsgRef = useRef('');
  const inIframe = isInCrossOriginIframe();

  useEffect(() => {
    samplesLengthRef.current = samples.length;
  }, [samples.length]);

  useEffect(() => {
    livenessPassedRef.current = livenessPassed;
  }, [livenessPassed]);

  useEffect(() => {
    processingRef.current = processing;
  }, [processing]);

  useEffect(() => {
    successMsgRef.current = successMsg;
  }, [successMsg]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const attachStreamToVideo = useCallback(async (stream: MediaStream) => {
    const video = videoRef.current;
    if (!video) return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    if (video.readyState < 1) {
      await new Promise<void>((resolve) => {
        const done = () => {
          video.removeEventListener('loadedmetadata', done);
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(done, 1500);
        video.addEventListener('loadedmetadata', done, { once: true });
      });
    }
    await video.play().catch(() => {});
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError('');
    setErrorMsg('');
    setSuccessMsg('');
    setStatusText('Meminta izin kamera depan...');

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Browser atau perangkat ini tidak mendukung akses kamera langsung.');
      return;
    }

    const constraintAttempts: MediaStreamConstraints[] = [
      { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false },
      { video: { facingMode: 'user' }, audio: false },
      { video: true, audio: false },
    ];

    let stream: MediaStream | null = null;
    let lastErr: any = null;
    for (const constraints of constraintAttempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err: any) {
        lastErr = err;
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          break;
        }
      }
    }

    if (!stream) {
      const name = lastErr?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Izin kamera ditolak. Aktifkan izin kamera pada browser Anda untuk menggunakan Pengenalan Wajah.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('Kamera tidak ditemukan pada perangkat ini.');
      } else {
        setCameraError(lastErr?.message || 'Gagal membuka kamera depan.');
      }
      return;
    }

    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;
    await attachStreamToVideo(stream);
    setCameraReady(true);
    setStatusText(
      mode === 'enroll-face'
        ? 'Posisikan wajah di dalam oval, lalu ambil 3 sampel.'
        : 'Hadapkan wajah ke kamera dan gerakkan kepala sedikit atau kedipkan mata.'
    );
  }, [mode, stopCamera, attachStreamToVideo]);

  // Ensure active stream is always attached if <video> mounts right after mode switch
  useEffect(() => {
    if (isOpen && (mode === 'enroll-face' || mode === 'verify-face') && streamRef.current) {
      attachStreamToVideo(streamRef.current).catch(() => {});
    }
  }, [isOpen, mode, cameraReady, attachStreamToVideo]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setSamples([]);
      setLivenessPassed(false);
      setMotionScore(0);
      setVerifyAttempted(false);
      setErrorMsg('');
      setSuccessMsg('');
      setCameraError('');
      setProcessing(false);
      lastPatchRef.current = null;
      cumulativeMotionRef.current = 0;
      return;
    }

    if (mode === 'enroll-face' || mode === 'verify-face') {
      setSamples([]);
      setLivenessPassed(false);
      setMotionScore(0);
      setVerifyAttempted(false);
      lastPatchRef.current = null;
      cumulativeMotionRef.current = 0;
      startCamera();
    } else {
      stopCamera();
    }
  }, [isOpen, mode, startCamera, stopCamera]);

  // Continuous lightweight quality & liveness analysis loop (stable interval via refs)
  useEffect(() => {
    if (!isOpen || !cameraReady || (mode !== 'enroll-face' && mode !== 'verify-face')) {
      return;
    }

    let cancelled = false;
    let running = false;
    const interval = window.setInterval(async () => {
      if (cancelled || running || processingRef.current || successMsgRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      running = true;
      try {
        const analysis = await extractFaceDescriptorFromVideo(video, canvas);
        if (cancelled || !analysis) return;

        setQualityOk(analysis.qualityOk);
        if (!analysis.qualityOk) {
          setStatusText(analysis.qualityMessage);
        } else if (mode === 'enroll-face') {
          setStatusText(
            `Sampel ${samplesLengthRef.current}/${REQUIRED_ENROLL_SAMPLES} siap diambil. Tatap kamera.`
          );
        } else if (!livenessPassedRef.current) {
          setStatusText('Kedipkan mata atau miringkan kepala sedikit untuk cek keaktifan.');
        } else {
          setStatusText('Keaktifan terverifikasi! Siap mencocokkan wajah.');
        }

        if (lastPatchRef.current) {
          const delta = computeFrameMotionDelta(lastPatchRef.current, analysis.previewPatch);
          cumulativeMotionRef.current += delta;
          const effectiveScore = Math.max(delta, cumulativeMotionRef.current * 0.5);
          setMotionScore((prev) => Math.max(prev * 0.7, effectiveScore));
          if (
            delta >= MOTION_LIVENESS_THRESHOLD ||
            cumulativeMotionRef.current >= CUMULATIVE_MOTION_TARGET
          ) {
            setLivenessPassed(true);
          }
        }
        lastPatchRef.current = analysis.previewPatch;
      } finally {
        running = false;
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isOpen, cameraReady, mode]);

  const handleCaptureEnrollSample = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || processing) return;

    setErrorMsg('');
    setProcessing(true);
    try {
      const analysis = await extractFaceDescriptorFromVideo(video, canvas);
      if (!analysis) {
        setErrorMsg('Frame kamera belum siap. Coba lagi sebentar.');
        return;
      }
      if (!analysis.qualityOk) {
        setErrorMsg(analysis.qualityMessage);
        return;
      }

      const nextSamples = [...samples, analysis.descriptor];
      setSamples(nextSamples);

      if (nextSamples.length < REQUIRED_ENROLL_SAMPLES) {
        setStatusText(
          `Sampel ${nextSamples.length}/${REQUIRED_ENROLL_SAMPLES} tersimpan! Miringkan wajah sedikit lalu ambil lagi.`
        );
        return;
      }

      // Average 3 samples into a single stable 128-dim descriptor
      setStatusText('Menyimpan profil pengenalan wajah...');
      const avgDescriptor = averageFaceDescriptors(nextSamples);
      const res = await enrollFaceDescriptor(avgDescriptor);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal menyimpan data pengenalan wajah.');
        setSamples([]);
        return;
      }

      const nowIso = new Date().toISOString();
      const normalizedEmail = email.trim().toLowerCase();
      if (userUid) {
        try {
          await setDoc(
            doc(db, 'users', userUid),
            {
              biometricFaceEnabled: true,
              biometricAutoLock: true,
              biometricUpdatedAt: nowIso,
            },
            { merge: true }
          );
        } catch {
          // Non-fatal if rules haven't propagated yet; server SQLite holds template
        }
      }

      const existingPrefs = loadLocalBiometricPrefs();
      if (normalizedEmail) {
        saveLocalBiometricPrefs({
          email: normalizedEmail,
          passkeyEnabled:
            existingPrefs && existingPrefs.email === normalizedEmail
              ? existingPrefs.passkeyEnabled
              : false,
          faceEnabled: true,
          autoLockOnReturn: true,
          updatedAt: nowIso,
        });
      }

      setSuccessMsg('Pengenalan wajah berhasil diaktifkan untuk akun Anda.');
      stopCamera();
      window.setTimeout(() => {
        if (mountedRef.current) onEnrolled?.();
      }, 900);
    } finally {
      if (mountedRef.current) setProcessing(false);
    }
  };

  const handleRunVerify = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || processingRef.current || successMsgRef.current) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Masukkan alamat email akun terlebih dahulu sebelum verifikasi wajah.');
      return;
    }

    if (!livenessPassedRef.current && cumulativeMotionRef.current < 1.2) {
      setErrorMsg('Gerakkan kepala sedikit atau kedipkan mata sekali di depan kamera untuk verifikasi keaktifan.');
      return;
    }

    setErrorMsg('');
    setProcessing(true);
    setVerifyAttempted(true);
    try {
      setStatusText('Memindai & mencocokkan beberapa frame wajah...');
      const frames: number[][] = [];
      let lastQualityMsg = 'Frame kamera belum siap. Coba lagi.';
      for (let i = 0; i < 3; i++) {
        if (!mountedRef.current) return;
        const analysis = await extractFaceDescriptorFromVideo(video, canvas);
        if (analysis?.qualityOk) {
          frames.push(analysis.descriptor);
        } else if (analysis?.qualityMessage) {
          lastQualityMsg = analysis.qualityMessage;
        }
        if (i < 2) {
          await new Promise((r) => window.setTimeout(r, 110));
        }
      }

      if (frames.length === 0) {
        setErrorMsg(lastQualityMsg);
        return;
      }

      const averaged = averageFaceDescriptors(frames);
      const result = await verifyFaceDescriptor({
        email: cleanEmail,
        descriptor: averaged,
        livenessPassed: true,
      });

      if (!mountedRef.current) return;
      if (!result.ok || !result.verified) {
        setErrorMsg(
          result.error ||
            `Wajah belum cocok${typeof result.similarity === 'number' ? ` (kemiripan ${result.similarity}%)` : ''}. Coba hadap kamera lebih lurus.`
        );
        return;
      }

      setSuccessMsg(
        `Wajah terverifikasi${typeof result.similarity === 'number' ? ` (${result.similarity}% cocok)` : ''}!`
      );
      stopCamera();
      window.setTimeout(() => {
        if (mountedRef.current) onVerified?.(result);
      }, 650);
    } finally {
      if (mountedRef.current) setProcessing(false);
    }
  }, [email, onVerified, stopCamera]);

  // Auto-trigger verification once liveness + quality are both achieved (first attempt only)
  useEffect(() => {
    if (
      isOpen &&
      mode === 'verify-face' &&
      cameraReady &&
      qualityOk &&
      livenessPassed &&
      !processing &&
      !verifyAttempted &&
      !successMsg &&
      email.includes('@')
    ) {
      const timer = window.setTimeout(() => {
        handleRunVerify();
      }, 750);
      return () => window.clearTimeout(timer);
    }
  }, [
    isOpen,
    mode,
    cameraReady,
    qualityOk,
    livenessPassed,
    processing,
    verifyAttempted,
    successMsg,
    email,
    handleRunVerify,
  ]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (!processing && !passkeyBusy) onClose();
          }}
          className="absolute inset-0 bg-black/75 backdrop-blur-sm"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="relative w-full max-w-md rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)] shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-[var(--border-main)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                {mode === 'setup-prompt' ? <ShieldCheck size={20} /> : <ScanFace size={20} />}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black tracking-tight truncate">
                  {mode === 'setup-prompt'
                    ? 'Aktifkan Login Biometrik & Wajah'
                    : mode === 'enroll-face'
                      ? 'Daftarkan Pengenalan Wajah'
                      : 'Verifikasi Pengenalan Wajah'}
                </h2>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  {mode === 'setup-prompt'
                    ? 'Masuk lebih cepat dan aman tanpa mengetik ulang kata sandi.'
                    : email || 'Pastikan wajah terlihat jelas di dalam bingkai.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!processing && !passkeyBusy) onClose();
              }}
              aria-label="Tutup"
              className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 space-y-4">
            {mode === 'setup-prompt' ? (
              <>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Akun Anda sudah terdaftar. Pilih metode keamanan cepat di perangkat ini. Anda juga bisa mengubahnya kapan saja di menu <strong>Pengaturan</strong>.
                </p>

                {inIframe && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed space-y-1.5">
                    <p>
                      Di jendela pratinjau, gunakan <strong>Pengenalan Wajah (Kamera)</strong> atau buka aplikasi di tab penuh untuk mengaktifkan <strong>Sidik Jari / Face ID</strong> perangkat.
                    </p>
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold underline hover:opacity-80"
                    >
                      <ExternalLink size={11} />
                      <span>Buka di Tab Baru</span>
                    </a>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={passkeyBusy || !passkeySupported}
                    onClick={() => onActivatePasskey?.()}
                    className="w-full flex items-center gap-3.5 p-4 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/60 transition-all text-left disabled:opacity-60 cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      {passkeyBusy ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <Fingerprint size={20} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold">Aktifkan Sidik Jari / Face ID</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {passkeySupported
                          ? 'Gunakan sensor biometrik bawaan perangkat (WebAuthn).'
                          : 'Browser ini belum mendukung WebAuthn platform.'}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={passkeyBusy}
                    onClick={() => onStartFaceEnroll?.()}
                    className="w-full flex items-center gap-3.5 p-4 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-teal-500/60 transition-all text-left disabled:opacity-60 cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                      <ScanFace size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold">Aktifkan Pengenalan Wajah</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Pindai wajah 3 kali dengan deteksi keaktifan kamera depan.
                      </p>
                    </div>
                  </button>
                </div>

                {passkeyMessage && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                    <span>{passkeyMessage}</span>
                  </div>
                )}

                {passkeyError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{passkeyError}</span>
                  </div>
                )}

                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
                  >
                    Nanti Saja
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Live Camera Frame */}
                <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-[var(--border-main)] flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  <canvas ref={canvasRef} className="hidden" />

                  {/* Oval face alignment guide */}
                  {cameraReady && !cameraError && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div
                        className={cn(
                          'w-[54%] h-[78%] rounded-full border-2 transition-colors duration-300 shadow-[0_0_0_9999px_rgba(2,6,23,0.48)]',
                          successMsg
                            ? 'border-emerald-400'
                            : qualityOk && (mode === 'enroll-face' || livenessPassed)
                              ? 'border-emerald-400'
                              : qualityOk
                                ? 'border-amber-400'
                                : 'border-white/60'
                        )}
                      />
                    </div>
                  )}

                  {!cameraReady && !cameraError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-white px-4 text-center">
                      <Loader2 size={24} className="animate-spin text-emerald-400" />
                      <span className="text-xs text-slate-300">{statusText}</span>
                    </div>
                  )}

                  {cameraError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 text-white px-6 text-center">
                      <AlertCircle size={28} className="text-rose-400" />
                      <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                      >
                        <RefreshCw size={13} />
                        Coba Lagi
                      </button>
                    </div>
                  )}

                  {cameraReady && !cameraError && (
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                      {mode === 'verify-face' ? (
                        <span
                          className={cn(
                            'px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border pointer-events-none',
                            livenessPassed
                              ? 'bg-emerald-500/80 border-emerald-300/60 text-white'
                              : 'bg-black/60 border-white/20 text-slate-100'
                          )}
                        >
                          {livenessPassed ? 'Keaktifan OK' : `Gerak: ${Math.min(100, Math.round((motionScore / MOTION_LIVENESS_THRESHOLD) * 100))}%`}
                        </span>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => void startCamera()}
                        title="Muat ulang kamera"
                        className="p-1.5 rounded-full bg-black/60 border border-white/20 text-white hover:bg-black/80 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Progress Dots for enrollment */}
                {mode === 'enroll-face' && (
                  <div className="flex items-center justify-center gap-2">
                    {Array.from({ length: REQUIRED_ENROLL_SAMPLES }).map((_, i) => (
                      <div
                        key={i}
                        className={cn(
                          'h-2 rounded-full transition-all',
                          i < samples.length
                            ? 'w-8 bg-emerald-500'
                            : 'w-5 bg-[var(--border-main)]'
                        )}
                      />
                    ))}
                    <span className="ml-2 text-[11px] font-bold text-[var(--text-muted)]">
                      {samples.length}/{REQUIRED_ENROLL_SAMPLES}
                    </span>
                  </div>
                )}

                {/* Status text */}
                {!successMsg && !errorMsg && (
                  <p className="text-xs text-center text-[var(--text-muted)] leading-relaxed">
                    {statusText}
                  </p>
                )}

                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {successMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                    <span>{successMsg}</span>
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={processing}
                    onClick={onClose}
                    className="flex-1 py-2.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold hover:opacity-80 transition-opacity disabled:opacity-50 cursor-pointer"
                  >
                    Batal
                  </button>

                  {mode === 'enroll-face' ? (
                    <button
                      type="button"
                      disabled={!cameraReady || processing || Boolean(successMsg)}
                      onClick={handleCaptureEnrollSample}
                      className="flex-[1.5] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {processing ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Camera size={14} />
                      )}
                      <span>
                        {samples.length === 0
                          ? 'Ambil Sampel 1'
                          : samples.length === 1
                            ? 'Ambil Sampel 2'
                            : 'Simpan Wajah (3/3)'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!cameraReady || processing || Boolean(successMsg)}
                      onClick={handleRunVerify}
                      className="flex-[1.5] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {processing ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <ScanFace size={14} />
                      )}
                      <span>Verifikasi Sekarang</span>
                    </button>
                  )}
                </div>

                <p className="text-[10px] text-center text-[var(--text-muted)] leading-snug">
                  Sistem hanya menyimpan ringkasan numerik fitur wajah terenkripsi (bukan foto mentah).
                </p>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
