import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { doc, getDoc, addDoc, collection, getDocs, query, where, orderBy, limit, Query, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import {
  Users, CheckCircle2, QrCode, MapPin, Calendar, Clock,
  ShieldCheck, Navigation, Lock, AlertCircle, Camera, Upload, ScanLine,
  X, Copy, Check, Image as ImageIcon, RefreshCw
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { getDeviceCoordinates, validateAttendanceEligibility, formatDistance, AttendanceValidationResult } from '../utils/geoUtils';
import { getAgendaScheduleStatus } from '../utils/agendaScheduleUtils';
import QRCode from 'react-qr-code';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  verifyDynamicAgendaToken,
  parseAgendaQRPayload,
  stripUndefined
} from '../utils/dynamicQrUtils';
import { formatDisplayDate } from '../utils/dateUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  buildParticipantLockKey,
  canAccessAttendanceMethod,
  loadAttendanceLockState,
  markAttendanceCompleted,
  markAttendanceMethodFailed,
  saveAttendanceLockState,
  selectAttendanceMethod,
  type AgendaAttendanceLockState,
  type PublicAttendanceMethodId,
} from '../utils/attendanceLockUtils';

const PUBLIC_ATTENDANCE_METHODS: readonly PublicAttendanceMethodId[] = [
  'kta_scan',
  'dynamic_qr',
  'web_form',
] as const;

const PUBLIC_METHOD_LABELS: Record<PublicAttendanceMethodId, string> = {
  kta_scan: 'Pindai KTA Digital',
  dynamic_qr: 'QR Dinamis Acara',
  web_form: 'Formulir Kehadiran',
};

interface DetectedKTA {
  nia: string;
  name: string;
  origin?: string;
  banom?: 'IPNU' | 'IPPNU';
}

export default function PublicAttendance() {
  const { agendaId } = useParams<{ agendaId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, userData } = useFirebase();

  const [agenda, setAgenda] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successId, setSuccessId] = useState<string | null>(null);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    origin: '',
    phone: ''
  });

  // Dynamic QR verification tick
  const [nowMs, setNowMs] = useState(() => Date.now());
  const dynToken = searchParams.get('dyn') || searchParams.get('token');
  const dynSlot = searchParams.get('slot');
  const dynInterval = searchParams.get('iv');

  // QR Code States
  const [detectedKTA, setDetectedKTA] = useState<DetectedKTA | null>(null);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [scannerPurpose, setScannerPurpose] = useState<'kta' | 'dynamic_qr'>('kta');
  const [showPageQRModal, setShowPageQRModal] = useState(false);
  const [scannerMode, setScannerMode] = useState<'camera' | 'file'>('camera');
  const [scanError, setScanError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);

  const participantLockKey = useMemo(
    () =>
      buildParticipantLockKey(
        user?.uid,
        detectedKTA?.nia || userData?.nomorIndukAnggota || userData?.nia,
        'public-browser'
      ),
    [user?.uid, detectedKTA?.nia, userData?.nomorIndukAnggota, userData?.nia]
  );

  const [lockState, setLockState] = useState<AgendaAttendanceLockState<PublicAttendanceMethodId>>(() =>
    loadAttendanceLockState<PublicAttendanceMethodId>('public', agendaId || '', participantLockKey)
  );
  const [selectedMethod, setSelectedMethod] = useState<PublicAttendanceMethodId | null>(null);

  useEffect(() => {
    if (!agendaId) return;
    const loaded = loadAttendanceLockState<PublicAttendanceMethodId>(
      'public',
      agendaId,
      participantLockKey
    );
    setLockState(loaded);
    if (loaded.completedMethod) {
      setSuccessId(loaded.completedRecordId || 'recorded');
      setSelectedMethod(loaded.completedMethod);
    } else if (loaded.lockedMethod) {
      setSelectedMethod(loaded.lockedMethod);
    }
  }, [agendaId, participantLockKey]);

  const updateLockState = (
    updater: (
      prev: AgendaAttendanceLockState<PublicAttendanceMethodId>
    ) => AgendaAttendanceLockState<PublicAttendanceMethodId>
  ) => {
    setLockState((prev) => {
      const next = updater(prev);
      saveAttendanceLockState('public', next);
      return next;
    });
  };

  const failMethodWithReason = (method: PublicAttendanceMethodId, reason: string) => {
    updateLockState((prev) =>
      markAttendanceMethodFailed(prev, method, reason, PUBLIC_ATTENDANCE_METHODS)
    );
    setSelectedMethod(null);
  };

  const handleSelectPublicMethod = (method: PublicAttendanceMethodId) => {
    const access = canAccessAttendanceMethod(lockState, method);
    if (!access.allowed) {
      setSubmitError(access.reason || 'Opsi absensi terkunci.');
      return;
    }
    const { nextState, accepted, reason } = selectAttendanceMethod(lockState, method);
    if (!accepted) {
      setSubmitError(reason || 'Opsi absensi terkunci.');
      return;
    }
    saveAttendanceLockState('public', nextState);
    setLockState(nextState);
    setSelectedMethod(method);
    setSubmitError(null);
  };

  useEffect(() => {
    const intervalMs = dynToken || dynSlot ? 5000 : 15000;
    const timer = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [dynToken, dynSlot]);

  // Auto-prefill when user is already signed in
  useEffect(() => {
    if (!user) return;
    const displayName = userData?.displayName || user.displayName || '';
    const nia = userData?.nomorIndukAnggota || userData?.nia || '';
    const origin = userData?.namaSekolah || userData?.komisariat || userData?.statusPimpinan || '';

    setFormData((prev) => ({
      name: prev.name || displayName,
      origin: prev.origin || origin,
      phone: prev.phone || userData?.noHp || ''
    }));

    if (nia && !detectedKTA) {
      setDetectedKTA({
        nia,
        name: displayName || 'Kader IPNU IPPNU',
        origin
      });
    }
  }, [user, userData]);

  // Cross-device server duplicate guard when user is logged in
  useEffect(() => {
    const myUid = user?.uid;
    const myMemberKey = userData?.memberId || myUid;
    const myNia = String(userData?.nomorIndukAnggota || userData?.nia || '').trim().toUpperCase();
    if (!agendaId || (!myMemberKey && !myNia)) return;
    let cancelled = false;
    (async () => {
      try {
        const candidateQueries: Query<DocumentData>[] = [];
        if (myMemberKey) {
          candidateQueries.push(
            query(
              collection(db, 'attendances'),
              where('memberId', '==', myMemberKey),
              orderBy('scannedAt', 'desc'),
              limit(30)
            )
          );
        }
        if (myUid && myUid !== myMemberKey) {
          candidateQueries.push(
            query(
              collection(db, 'attendances'),
              where('userId', '==', myUid),
              orderBy('scannedAt', 'desc'),
              limit(30)
            )
          );
        }
        const snaps = await Promise.all(candidateQueries.map((q) => getDocs(q)));
        const existingDoc = snaps
          .flatMap((s) => s.docs)
          .find((d) => {
            const data = d.data();
            if (data.meetingId !== agendaId) return false;
            if (myUid && (data.userId === myUid || data.memberId === myUid)) return true;
            if (myMemberKey && data.memberId === myMemberKey) return true;
            if (myNia && data.memberNia && String(data.memberNia).trim().toUpperCase() === myNia) {
              return true;
            }
            return false;
          });
        if (!cancelled && existingDoc) {
          setSuccessId(existingDoc.id);
          updateLockState((prev) =>
            markAttendanceCompleted(
              prev,
              prev.completedMethod || 'web_form',
              existingDoc.id,
              existingDoc.data()?.memberName
            )
          );
        }
      } catch {
        // Offline or rule-restricted query: rely on local lock state
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [agendaId, user?.uid, userData?.memberId, userData?.nomorIndukAnggota, userData?.nia]);

  const dynamicVerification = useMemo(() => {
    return verifyDynamicAgendaToken(agendaId || '', dynToken, dynSlot, dynInterval, nowMs);
  }, [agendaId, dynToken, dynSlot, dynInterval, nowMs]);

  useEffect(() => {
    if (!dynamicVerification.isDynamic) return;
    if (!dynamicVerification.isAcceptable && selectedMethod === 'dynamic_qr') {
      failMethodWithReason('dynamic_qr', dynamicVerification.message);
    } else if (
      dynamicVerification.isAcceptable &&
      !lockState.completedMethod &&
      !lockState.lockedMethod &&
      !lockState.failedMethods['dynamic_qr']
    ) {
      handleSelectPublicMethod('dynamic_qr');
    }
  }, [dynamicVerification.isDynamic, dynamicVerification.isAcceptable]);

  const refreshLocation = async () => {
    setIsLocating(true);
    setLocationError(null);
    try {
      const coords = await getDeviceCoordinates();
      setUserCoords({ lat: coords.lat, lng: coords.lng });
    } catch (err: any) {
      console.warn('GPS location notice:', err);
      setLocationError(err?.message || 'Gagal membaca sensor GPS');
    } finally {
      setIsLocating(false);
    }
  };

  useEffect(() => {
    refreshLocation();
  }, []);

  useEffect(() => {
    const fetchAgenda = async () => {
      if (!agendaId) return;
      try {
        const docSnap = await getDoc(doc(db, 'agendas', agendaId));
        if (docSnap.exists()) {
          setAgenda(docSnap.data());
        }
      } catch (err) {
        console.error('Error fetching agenda:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchAgenda();
  }, [agendaId]);

  useEffect(() => {
    return () => {
      if (html5QrCodeRef.current) {
        try {
          if (html5QrCodeRef.current.isScanning) {
            html5QrCodeRef.current.stop().catch(() => {});
          }
        } catch {}
      }
    };
  }, []);

  const parseKTAData = (decodedText: string): DetectedKTA | null => {
    const trimmed = decodedText.trim();
    const ktaMatch = trimmed.match(/^(IPNU|IPPNU):(.+)$/i);
    if (ktaMatch) {
      const banom = ktaMatch[1].toUpperCase() as 'IPNU' | 'IPPNU';
      const restParts = ktaMatch[2].split(':');
      if (restParts.length >= 2) {
        return {
          nia: restParts[0].trim(),
          name: restParts.slice(1).join(':').trim(),
          banom
        };
      }
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.nia && (parsed.name || parsed.namaLengkap)) {
        return {
          nia: parsed.nia,
          name: parsed.name || parsed.namaLengkap,
          origin: parsed.sekolah || parsed.namaSekolah
        };
      }
    } catch {}

    if (/^(10\.20|32\.09)\.\w+\.\d+\.\d+$/i.test(trimmed)) {
      return {
        nia: trimmed,
        name: formData.name || 'Kader Pelajar NU'
      };
    }

    return null;
  };

  const handleApplyDecodedText = (decodedText: string) => {
    if (isAgendaExpiredLocked) {
      setScanError(scheduleStatus?.lockReason || 'Agenda sudah melewati jadwal. Presensi otomatis ditutup.');
      stopCameraScanner();
      setShowScannerModal(false);
      return;
    }
    // Check if scanned QR is an Agenda Dynamic QR (for refreshing expired QR or camera scan)
    const agendaPayload = parseAgendaQRPayload(decodedText);
    if (agendaPayload) {
      const verify = verifyDynamicAgendaToken(
        agendaPayload.agendaId,
        agendaPayload.token,
        agendaPayload.slot,
        agendaPayload.intervalSeconds
      );
      if (!verify.isAcceptable) {
        setScanError(verify.message);
        if (scannerPurpose === 'dynamic_qr') {
          failMethodWithReason('dynamic_qr', verify.message);
        }
        return;
      }
      if (agendaPayload.isDynamic && agendaPayload.token && agendaPayload.slot) {
        setSearchParams({
          dyn: agendaPayload.token,
          slot: String(agendaPayload.slot),
          iv: String(agendaPayload.intervalSeconds)
        });
        setNowMs(Date.now());
      }
      setScanError(null);
      setSubmitError(null);
      stopCameraScanner();
      setShowScannerModal(false);
      return;
    }

    // Otherwise check KTA QR format
    const parsed = parseKTAData(decodedText);
    if (parsed) {
      setDetectedKTA(parsed);
      setFormData(prev => ({
        ...prev,
        name: parsed.name || prev.name,
        origin: parsed.origin || prev.origin || 'Kader IPNU IPPNU'
      }));
      setScanError(null);
      stopCameraScanner();
      setShowScannerModal(false);
    } else {
      const errMsg =
        scannerPurpose === 'dynamic_qr'
          ? 'QR Code ini bukan QR Dinamis agenda yang valid.'
          : `Format QR tidak dikenali sebagai KTA: "${decodedText.slice(0, 30)}..."`;
      setScanError(errMsg);
      failMethodWithReason(scannerPurpose === 'dynamic_qr' ? 'dynamic_qr' : 'kta_scan', errMsg);
    }
  };

  const startCameraScanner = async () => {
    setScanError(null);
    setScannerMode('camera');
    try {
      await stopCameraScanner();
      html5QrCodeRef.current = new Html5Qrcode('public-kta-qr-reader', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false
      });

      const config = { fps: 15, qrbox: { width: 240, height: 240 } };
      let started = false;

      try {
        await html5QrCodeRef.current.start(
          { facingMode: 'environment' },
          config,
          (decodedText) => handleApplyDecodedText(decodedText),
          () => {}
        );
        started = true;
      } catch (e1) {
        console.warn('Fallback environment camera in public attendance:', e1);
      }

      if (!started) {
        try {
          await html5QrCodeRef.current.start(
            { facingMode: 'user' },
            config,
            (decodedText) => handleApplyDecodedText(decodedText),
            () => {}
          );
          started = true;
        } catch (e2) {
          console.warn('Fallback user camera in public attendance:', e2);
        }
      }

      if (!started) {
        const cameras = await Html5Qrcode.getCameras();
        if (cameras && cameras.length > 0) {
          const selectedCam = cameras.find(c =>
            c.label.toLowerCase().includes('back') ||
            c.label.toLowerCase().includes('rear') ||
            c.label.toLowerCase().includes('belakang')
          ) || cameras[0];
          await html5QrCodeRef.current.start(
            selectedCam.id,
            config,
            (decodedText) => handleApplyDecodedText(decodedText),
            () => {}
          );
          started = true;
        }
      }

      if (!started) {
        throw new Error('Tidak dapat menemukan sensor kamera aktif.');
      }
    } catch (err: any) {
      console.error('Camera start error:', err);
      const camFailMsg =
        'Kamera gagal dibuka atau izin ditolak. Anda sekarang diperbolehkan memilih opsi absensi lain atau mengunggah foto QR.';
      setScanError(camFailMsg);
      failMethodWithReason(scannerPurpose === 'dynamic_qr' ? 'dynamic_qr' : 'kta_scan', camFailMsg);
    }
  };

  const stopCameraScanner = async () => {
    if (html5QrCodeRef.current) {
      try {
        if (html5QrCodeRef.current.isScanning) {
          await html5QrCodeRef.current.stop();
        }
      } catch {}
      try {
        html5QrCodeRef.current.clear();
      } catch {}
      html5QrCodeRef.current = null;
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setScanError(null);
    let scanner: Html5Qrcode | null = null;
    try {
      scanner = new Html5Qrcode('public-kta-file-dummy', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false
      });
      const decodedText = await scanner.scanFile(file, true);
      handleApplyDecodedText(decodedText);
    } catch {
      const fileErr = 'Gagal mendeteksi kode QR pada foto yang diunggah.';
      setScanError(fileErr);
      failMethodWithReason(scannerPurpose === 'dynamic_qr' ? 'dynamic_qr' : 'kta_scan', fileErr);
    } finally {
      try {
        scanner?.clear();
      } catch {}
      if (e.target) e.target.value = '';
    }
  };

  const openScanner = (purpose: 'kta' | 'dynamic_qr', preferredMode: 'camera' | 'file' = 'camera') => {
    if (isAgendaExpiredLocked) {
      setSubmitError(scheduleStatus?.lockReason || 'Agenda sudah melewati jadwal dan otomatis ditutup.');
      return;
    }
    const targetMethod: PublicAttendanceMethodId = purpose === 'dynamic_qr' ? 'dynamic_qr' : 'kta_scan';
    const access = canAccessAttendanceMethod(lockState, targetMethod);
    if (!access.allowed) {
      setSubmitError(access.reason || 'Opsi ini sedang terkunci.');
      return;
    }
    handleSelectPublicMethod(targetMethod);
    setScannerPurpose(purpose);
    setScanError(null);
    setScannerMode(preferredMode);
    setShowScannerModal(true);
    if (preferredMode === 'camera') {
      setTimeout(() => startCameraScanner(), 200);
    }
  };

  const scheduleStatus = useMemo(
    () => (agenda ? getAgendaScheduleStatus(agenda, new Date(nowMs)) : null),
    [agenda, nowMs]
  );
  const isAgendaExpiredLocked = Boolean(agenda && scheduleStatus?.isExpired);

  useEffect(() => {
    if (!isAgendaExpiredLocked) return;
    stopCameraScanner();
    setShowScannerModal(false);
    setShowPageQRModal(false);
  }, [isAgendaExpiredLocked]);

  const validation: AttendanceValidationResult = agenda
    ? validateAttendanceEligibility(agenda, userCoords)
    : {
        isAllowed: false,
        isExpired: false,
        enforceLocation: true,
        enforceTime: true,
        hasVenueCoords: false,
        timeStatus: 'during',
        locationStatus: 'no_coords',
        allowedRadiusMeters: 100,
        targetVenueName: '',
        timeReason: 'Memuat data agenda...',
        locationReason: 'Mencari lokasi GPS...',
        distanceMeters: 0
      };

  const activeMethod: PublicAttendanceMethodId =
    selectedMethod ||
    lockState.lockedMethod ||
    (dynamicVerification.isDynamic ? 'dynamic_qr' : detectedKTA ? 'kta_scan' : 'web_form');

  const canSubmit = !isAgendaExpiredLocked && validation.isAllowed && dynamicVerification.isAcceptable && !lockState.completedMethod;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (isAgendaExpiredLocked) {
      setSubmitError(scheduleStatus?.lockReason || 'Agenda sudah melewati jadwal. Presensi otomatis ditutup.');
      return;
    }
    if (!formData.name.trim() || !agendaId) return;

    if (lockState.completedMethod || successId) {
      setSubmitError('Anda sudah melakukan absensi 1 kali untuk agenda ini.');
      return;
    }

    const chosenMethod = activeMethod;
    const access = canAccessAttendanceMethod(lockState, chosenMethod);
    if (!access.allowed) {
      setSubmitError(access.reason || 'Opsi absensi terkunci.');
      return;
    }

    // Lock the selected method upon first submit if not already locked
    if (!lockState.lockedMethod) {
      handleSelectPublicMethod(chosenMethod);
    }

    // Re-check dynamic QR freshness right on submission
    const latestDynamicCheck = verifyDynamicAgendaToken(agendaId, dynToken, dynSlot, dynInterval);
    if (!latestDynamicCheck.isAcceptable) {
      setNowMs(Date.now());
      setSubmitError(latestDynamicCheck.message);
      failMethodWithReason(chosenMethod, latestDynamicCheck.message);
      return;
    }

    if (chosenMethod === 'kta_scan' && !detectedKTA) {
      const ktaMissing = 'Silakan pindai QR Code KTA Anda terlebih dahulu atau beralih ke Formulir Kehadiran jika pemindaian KTA gagal.';
      setSubmitError(ktaMissing);
      failMethodWithReason('kta_scan', ktaMissing);
      return;
    }

    if (!validation.isAllowed) {
      const valReason =
        validation.timeStatus !== 'during'
          ? (validation.timeReason || 'Di luar waktu kegiatan.')
          : (validation.locationReason || 'Lokasi belum berada dalam radius kegiatan.');
      setSubmitError(valReason);
      failMethodWithReason(chosenMethod, valReason);
      return;
    }

    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const record = stripUndefined({
        meetingId: agendaId,
        meetingTitle: agenda?.title || 'Agenda Publik',
        ...(user?.uid ? { userId: user.uid } : {}),
        memberId: userData?.memberId || user?.uid,
        memberName: formData.name.trim(),
        memberNia: detectedKTA?.nia || 'GUEST',
        memberSekolah: formData.origin.trim() || detectedKTA?.origin || 'Umum / Tamu',
        memberPimpinan: detectedKTA
          ? (userData?.statusPimpinan || `Kader ${detectedKTA.banom || 'IPNU IPPNU'}`)
          : 'Tamu',
        isGuest: !detectedKTA,
        guestOrigin: formData.origin.trim(),
        status: 'Hadir',
        scannedAt: nowIso,
        createdAt: nowIso,
        scannedBy: latestDynamicCheck.isDynamic
          ? 'QR Dinamis (Kamera)'
          : detectedKTA
            ? 'KTA Self-Scan (Web)'
            : 'Public Web Form',
        checkInMethod: latestDynamicCheck.isDynamic
          ? 'dynamic_qr_camera'
          : detectedKTA
            ? 'kta_self_scan'
            : 'public_web_form',
        qrTokenSlot: latestDynamicCheck.slot,
        attendeeCoords: userCoords || undefined,
        distanceMeters: validation.distanceMeters
      });

      const docRef = await addDoc(collection(db, 'attendances'), record);
      setSuccessId(docRef.id);
      updateLockState((prev) =>
        markAttendanceCompleted(prev, chosenMethod, docRef.id, formData.name.trim())
      );
    } catch (err) {
      console.error('Error submitting attendance:', err);
      const errTxt = 'Gagal mengirim presensi ke database. Opsi lain dibuka jika Anda ingin mencoba metode alternatif.';
      setSubmitError(errTxt);
      failMethodWithReason(chosenMethod, errTxt);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!agenda) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-8 text-center">
        <Users size={48} className="text-zinc-700 mb-4" />
        <h1 className="text-xl font-black text-white">Agenda Tidak Ditemukan</h1>
        <p className="text-sm text-zinc-500 mt-2">Link presensi ini tidak valid atau sudah dihapus.</p>
        <Link to="/" className="mt-6 px-6 py-2 bg-emerald-600 text-white rounded-xl font-bold text-xs">Kembali</Link>
      </div>
    );
  }

  if (isAgendaExpiredLocked) {
    return (
      <div className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-zinc-900 border border-rose-500/35 rounded-[36px] p-7 space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-3xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
            <Lock size={32} />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[10px] font-black uppercase tracking-widest">
              <Lock size={11} /> Agenda Terlewat · Ditutup Otomatis
            </span>
            <h1 className="text-xl font-black text-white leading-snug">{agenda.title}</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {scheduleStatus?.lockReason ||
                'Agenda ini sudah melewati jadwal yang ditentukan sehingga otomatis tidak dapat dibuka dan tidak bisa melakukan absensi.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2 text-xs text-zinc-400 text-left">
            <div className="flex items-center gap-2">
              <Calendar size={14} className="text-rose-400 shrink-0" />
              <span>{formatDisplayDate(agenda.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            </div>
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-rose-400 shrink-0" />
              <span>{scheduleStatus?.startTime || agenda.startTime || '08:00'} - {scheduleStatus?.endTime || agenda.endTime || '23:59'} WIB</span>
            </div>
            {agenda.location && (
              <div className="flex items-center gap-2">
                <MapPin size={14} className="text-rose-400 shrink-0" />
                <span className="truncate">{agenda.location}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              to={`/event-summary/${agendaId}`}
              className="flex-1 py-3 px-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-white font-black text-xs transition-all text-center"
            >
              Lihat Ringkasan
            </Link>
            <Link
              to="/"
              className="flex-1 py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs transition-all text-center"
            >
              Kembali ke Beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white p-4 md:p-12 selection:bg-emerald-500/30">
      <div id="public-kta-file-dummy" className="hidden" />

      <div className="max-w-xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck size={12} /> Sistem Presensi Terintegrasi
          </div>

          <button
            onClick={() => setShowPageQRModal(true)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-emerald-400 transition-all shadow-sm active:scale-95"
            title="Tampilkan QR Code untuk dipindai rekan di lokasi"
          >
            <QrCode size={13} />
            <span>QR Halaman Ini</span>
          </button>
        </div>

        <div className="text-center space-y-2">
          <h1 className="text-2xl md:text-3xl font-black tracking-tight leading-tight">Konfirmasi Kehadiran</h1>
          <p className="text-zinc-400 text-xs md:text-sm">
            Silakan isi formulir atau pindai KTA Digital untuk mencatat kehadiran Anda pada kegiatan ini.
          </p>
        </div>

        {/* Dynamic QR Status Banner */}
        {dynamicVerification.isDynamic && (
          <div className={cn(
            "p-4 rounded-3xl border text-xs flex items-center justify-between gap-3",
            dynamicVerification.isAcceptable
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
              : "bg-rose-500/15 border-rose-500/35 text-rose-200"
          )}>
            <div className="flex items-start gap-2.5">
              {dynamicVerification.isAcceptable ? (
                <ShieldCheck size={18} className="text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={18} className="text-rose-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-black text-xs">
                  {dynamicVerification.isAcceptable ? 'QR Dinamis Terverifikasi' : 'Kode QR Dinamis Kedaluwarsa'}
                </p>
                <p className="text-[11px] opacity-90 mt-0.5">{dynamicVerification.message}</p>
              </div>
            </div>

            {!dynamicVerification.isAcceptable && (
              <button
                type="button"
                onClick={() => openScanner('dynamic_qr', 'camera')}
                className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-[11px] shrink-0 flex items-center gap-1.5 transition-all active:scale-95"
              >
                <RefreshCw size={12} /> Pindai Ulang
              </button>
            )}
          </div>
        )}

        <div className="bg-zinc-900 border border-zinc-800 rounded-[36px] p-6 md:p-8 shadow-2xl relative overflow-hidden">
          <div className="relative space-y-6">
            {/* Agenda Details */}
            <div className="p-5 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base md:text-lg font-black text-emerald-400 leading-snug">{agenda.title}</h2>
                <button
                  type="button"
                  onClick={() => setShowPageQRModal(true)}
                  className="p-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 shrink-0"
                  title="Bagikan QR Link Acara"
                >
                  <QrCode size={16} />
                </button>
              </div>

              <div className="space-y-2 text-xs text-zinc-400 font-bold">
                <div className="flex items-center gap-2">
                  <Calendar size={14} className="text-zinc-600" />
                  <span>{formatDisplayDate(agenda.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock size={14} className="text-zinc-600" />
                  <span>{agenda.startTime || agenda.time} WIB</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin size={14} className="text-zinc-600" />
                  <span className="truncate">{agenda.location}</span>
                </div>
              </div>
            </div>

            {/* Validation & Geofencing Card */}
            <div className={cn(
              "p-4 rounded-3xl border transition-all text-xs space-y-3",
              validation.isAllowed
                ? "bg-emerald-950/20 border-emerald-500/30"
                : "bg-rose-950/20 border-rose-500/30"
            )}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {validation.isAllowed ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 size={12} /> Lokasi & Waktu Terverifikasi
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center gap-1">
                      <Lock size={12} /> Presensi Terkunci
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={refreshLocation}
                  disabled={isLocating}
                  className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-300 flex items-center gap-1.5"
                >
                  <Navigation size={12} className={cn("text-emerald-400", isLocating && "animate-spin")} />
                  {isLocating ? 'Cek GPS...' : 'Cek Posisi GPS'}
                </button>
              </div>

              <div className="space-y-1.5 text-zinc-300 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span>Waktu Kegiatan:</span>
                  <span className={validation.timeStatus === 'during' ? "text-emerald-400 font-bold text-right" : "text-rose-400 font-bold text-right"}>
                    {!validation.enforceTime
                      ? 'Bebas Waktu'
                      : validation.timeStatus === 'during'
                        ? 'Sesi Dibuka'
                        : (validation.timeReason || 'Di Luar Jam')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Status Lokasi / Radius:</span>
                  <span className={validation.locationStatus === 'inside' ? "text-emerald-400 font-bold text-right" : "text-rose-400 font-bold text-right"}>
                    {!validation.enforceLocation
                      ? `Bebas Lokasi${validation.distanceMeters !== undefined ? ` (${formatDistance(validation.distanceMeters)})` : ''}`
                      : validation.locationStatus === 'loc_error'
                        ? 'Titik Lokasi Acara Belum Diatur'
                        : userCoords
                          ? validation.locationStatus === 'inside'
                            ? `Dalam Radius (${formatDistance(validation.distanceMeters || 0)} / Max ${validation.allowedRadiusMeters}m)`
                            : `Di Luar Radius (${formatDistance(validation.distanceMeters || 0)}, Max ${validation.allowedRadiusMeters}m)`
                          : (locationError || 'GPS Belum Terdeteksi')}
                  </span>
                </div>
              </div>

              {!validation.isAllowed && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px] flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 text-rose-400 mt-0.5" />
                  <span>
                    {validation.timeStatus !== 'during' && validation.enforceTime
                      ? validation.timeReason
                      : validation.locationReason || 'Presensi hanya dapat dikirim saat Anda berada dalam radius lokasi acara.'}
                  </span>
                </div>
              )}
            </div>

            {submitError && (
              <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2">
                <AlertCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <AnimatePresence mode="wait">
              {!successId && !lockState.completedMethod ? (
                <motion.form
                  key="form"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onSubmit={handleSubmit}
                  className="space-y-4"
                >
                  {/* Pilihan Metode Absensi (1 Pilihan Aktif per Agenda) */}
                  <div className="p-4 rounded-3xl bg-zinc-950 border border-zinc-800/80 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-white">Pilih 1 Metode Absensi</p>
                        <p className="text-[10px] text-zinc-400">
                          Hanya 1 opsi dapat dipilih (maks. 1x absen). Opsi lain terbuka otomatis jika opsi pilihan Anda gagal.
                        </p>
                      </div>
                      {lockState.lockedMethod && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black text-emerald-400 uppercase shrink-0">
                          Terkunci: {PUBLIC_METHOD_LABELS[lockState.lockedMethod]}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'kta_scan' as const, label: 'Pindai KTA', Icon: ScanLine },
                          { id: 'dynamic_qr' as const, label: 'QR Dinamis', Icon: QrCode },
                          { id: 'web_form' as const, label: 'Form Web', Icon: Users },
                        ]
                      ).map(({ id, label, Icon }) => {
                        const access = canAccessAttendanceMethod(lockState, id);
                        const isSelected = selectedMethod === id || lockState.lockedMethod === id;
                        const isFailed = access.status === 'failed';
                        return (
                          <button
                            key={id}
                            type="button"
                            disabled={!access.allowed}
                            onClick={() => {
                              if (id === 'kta_scan') {
                                openScanner('kta', 'camera');
                              } else if (id === 'dynamic_qr') {
                                openScanner('dynamic_qr', 'camera');
                              } else {
                                handleSelectPublicMethod('web_form');
                              }
                            }}
                            className={cn(
                              'p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2',
                              isSelected
                                ? 'bg-emerald-600/20 border-emerald-500 text-white shadow-sm'
                                : isFailed
                                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 opacity-75 cursor-not-allowed'
                                  : !access.allowed
                                    ? 'bg-zinc-900/60 border-zinc-800 text-zinc-500 opacity-50 cursor-not-allowed'
                                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200 cursor-pointer'
                            )}
                          >
                            <Icon size={15} className={cn(isSelected ? 'text-emerald-400' : isFailed ? 'text-rose-400' : 'text-zinc-400')} />
                            <div className="min-w-0">
                              <p className="text-[11px] font-black truncate">{label}</p>
                              <p className="text-[9px] opacity-80 truncate">
                                {isFailed ? 'Gagal' : !access.allowed ? 'Terkunci' : isSelected ? 'Aktif' : 'Pilih'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {Object.keys(lockState.failedMethods).length > 0 && (
                      <div className="p-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                        Metode sebelumnya gagal diverifikasi. Silakan pilih salah satu opsi alternatif yang masih tersedia di atas.
                      </div>
                    )}

                    {detectedKTA && (
                      <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                          <div>
                            <p className="font-bold text-white">{detectedKTA.name}</p>
                            <p className="text-[10px] font-mono text-emerald-300">NIA: {detectedKTA.nia}</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-500 ml-1">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Masukkan nama lengkap Anda..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-500 ml-1">Asal Organisasi / Pimpinan / Sekolah</label>
                    <input
                      type="text"
                      required
                      value={formData.origin}
                      onChange={(e) => setFormData({ ...formData, origin: e.target.value })}
                      placeholder="Contoh: PAC Weru, PK SMA Nahdlatul Ulama, atau Umum"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-500 ml-1">Nomor WhatsApp (Opsional)</label>
                    <input
                      type="text"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="08xxxxxxxxxx"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !canSubmit}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black py-4 rounded-2xl shadow-lg shadow-emerald-900/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 mt-4 uppercase tracking-widest text-xs"
                  >
                    {submitting
                      ? 'Memproses...'
                      : !dynamicVerification.isAcceptable
                        ? 'QR Dinamis Kedaluwarsa (Pindai Ulang)'
                        : !validation.isAllowed
                          ? 'Presensi Terkunci (Lokasi / Waktu)'
                          : 'Kirim Presensi Kehadiran'}
                  </button>
                </motion.form>
              ) : (
                <motion.div
                  key="success"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="py-10 text-center space-y-6"
                >
                  <div className="w-20 h-20 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center mx-auto shadow-2xl shadow-emerald-500/20">
                    <CheckCircle2 size={40} />
                  </div>
                  <div>
                    <h3 className="text-xl font-black">Presensi Berhasil (1x Per Agenda)!</h3>
                    <p className="text-zinc-400 text-xs mt-1">
                      Data kehadiran Anda telah tercatat resmi menggunakan{' '}
                      <strong className="text-emerald-400">
                        {PUBLIC_METHOD_LABELS[lockState.completedMethod || 'web_form']}
                      </strong>
                      . Setiap peserta hanya dapat melakukan absensi 1 kali untuk kegiatan ini.
                    </p>
                  </div>
                  <div className="flex flex-col gap-3">
                    <Link
                      to={`/event-summary/${agendaId}/${successId || lockState.completedRecordId || 'recorded'}`}
                      className="w-full py-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-white font-black text-xs uppercase tracking-widest transition-all"
                    >
                      Lihat Ringkasan Kegiatan
                    </Link>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="text-center space-y-4">
          <p className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.3em]">
            Caruban Core &copy; PC IPNU IPPNU Kabupaten Cirebon
          </p>
        </div>
      </div>

      {/* MODAL 1: SCANNER KTA ATAU QR DINAMIS (Camera / Foto File) */}
      <AnimatePresence>
        {showScannerModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-950 border border-zinc-800 rounded-3xl w-full max-w-sm overflow-hidden p-6 space-y-5 text-white"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                <div className="flex items-center gap-2">
                  <QrCode size={18} className="text-emerald-400" />
                  <h3 className="font-bold text-sm">
                    {scannerPurpose === 'dynamic_qr' ? 'Pindai QR Dinamis Terbaru' : 'Pindai KTA Digital'}
                  </h3>
                </div>
                <button
                  onClick={() => {
                    stopCameraScanner();
                    setShowScannerModal(false);
                  }}
                  className="p-1 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              {scanError && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 text-rose-400 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              {/* Mode switch */}
              <div className="flex gap-2 p-1 bg-zinc-900 rounded-2xl border border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setScannerMode('camera');
                    startCameraScanner();
                  }}
                  className={cn(
                    "flex-1 py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5",
                    scannerMode === 'camera' ? "bg-emerald-600 text-white shadow-sm" : "text-zinc-400 hover:text-white"
                  )}
                >
                  <Camera size={14} /> Scan via Kamera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraScanner();
                    setScannerMode('file');
                  }}
                  className={cn(
                    "flex-1 py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5",
                    scannerMode === 'file' ? "bg-emerald-600 text-white shadow-sm" : "text-zinc-400 hover:text-white"
                  )}
                >
                  <Upload size={14} /> Unggah Foto QR
                </button>
              </div>

              {scannerMode === 'file' ? (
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
                    <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform">
                      <ImageIcon size={28} />
                    </div>
                    <p className="text-xs font-bold text-white">Klik untuk Pilih Gambar QR</p>
                    <p className="text-[10px] text-zinc-500 mt-1">Pilih screenshot atau foto QR dari galeri HP</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    id="public-kta-qr-reader"
                    className="w-full rounded-2xl overflow-hidden bg-black border border-zinc-800 min-h-[250px]"
                  />
                  <p className="text-[11px] text-zinc-400 text-center">
                    {scannerPurpose === 'dynamic_qr'
                      ? 'Arahkan kamera ke layar QR Dinamis milik panitia acara'
                      : 'Arahkan kamera ke QR Code KTA Anda'}
                  </p>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 2: TAMPILKAN QR HALAMAN INI */}
      <AnimatePresence>
        {showPageQRModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-950 border border-zinc-800 rounded-[36px] w-full max-w-sm overflow-hidden p-6 space-y-5 text-white"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                <div className="flex items-center gap-2">
                  <QrCode size={18} className="text-emerald-400" />
                  <h3 className="font-bold text-sm">QR Code Presensi Acara</h3>
                </div>
                <button
                  onClick={() => setShowPageQRModal(false)}
                  className="p-1 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="text-center space-y-3">
                <div className="bg-white p-4 rounded-3xl inline-block shadow-2xl border-4 border-emerald-500/20">
                  <QRCode
                    value={`${window.location.origin}/presensi/public/${agendaId}`}
                    size={200}
                    level="M"
                  />
                </div>

                <div>
                  <h4 className="text-sm font-bold text-white leading-tight">{agenda.title}</h4>
                  <p className="text-[10px] text-zinc-400 mt-1">Pindai kode ini untuk membuka form presensi langsung di HP rekan Anda.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  onClick={async () => {
                    const ok = await copyToClipboard(`${window.location.origin}/presensi/public/${agendaId}`);
                    if (ok) {
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }
                  }}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-200 transition-all active:scale-95"
                >
                  {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copiedLink ? 'Tersalin' : 'Salin Link'}
                </button>

                <button
                  onClick={() => setShowPageQRModal(false)}
                  className="py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-900/20 transition-all active:scale-95"
                >
                  Selesai
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
