import React, { useState, useRef, useEffect } from 'react';
import { 
  UserPlus, Upload, X, Camera, RefreshCw, CheckCircle2, 
  AlertCircle, Trash2, ShieldCheck, UserCheck, Eye, EyeOff, GraduationCap, Building2,
  MapPin, Navigation, Loader2, FileCheck2, FileText
} from 'lucide-react';
import { collection, limit, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { useFirebase } from './FirebaseProvider';
import { uploadDocumentFile } from '../utils/uploadUtils';
import { validateKaderisasiCertificateFile } from '../utils/documentValidation';
import { FilePreviewModal } from './FilePreviewModal';
import { 
  generateAutomaticNIA, 
  TINGKAT_CODES, 
  TINGKAT_LABELS, 
  parseNIADescription, 
  isNIAUnique,
  resolveMemberDualNia,
} from '../utils/niaGenerator';
import { processAndUploadMemberPhoto } from '../utils/memberPhotoUtils';
import MapPicker from './MapPicker';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  geocodeAddress,
  isDefaultCirebonPlaceholder,
  resolveEntityCoordinates,
} from '../utils/coordinateSync';

interface MemberFormProps {
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  resetForm: () => void;
  uploading?: boolean;
  handleFileChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isDark?: boolean;
  existingNias?: string[];
  membersList?: Array<{ id: string; nomorIndukAnggota: string; niaPusat?: string; niaCabang?: string }>;
  editingId?: string | null;
  onManualPinChange?: () => void;
  submitting?: boolean;
}

export const MemberForm: React.FC<MemberFormProps> = ({ 
  formData, 
  setFormData, 
  onSubmit, 
  onCancel, 
  resetForm, 
  uploading: externalUploading = false,
  existingNias = [],
  membersList = [],
  editingId = null,
  onManualPinChange,
  submitting = false,
}) => {
  const { showToast } = useToast();
  const { user } = useFirebase();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPhotoProcessing, setIsPhotoProcessing] = useState(false);
  const [uploadingCertStage, setUploadingCertStage] = useState<string | null>(null);
  const [certErrors, setCertErrors] = useState<Record<string, string>>({});
  const [previewCert, setPreviewCert] = useState<{
    url: string;
    name?: string;
    type?: string;
    title: string;
  } | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [autoNiaGenerated, setAutoNiaGenerated] = useState(false);
  const [availablePKs, setAvailablePKs] = useState<any[]>([]);
  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'master_pk'), orderBy('namaPk', 'asc'), limit(500));
    const unsub = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map((docSnap) => {
        const raw = docSnap.data();
        return {
          id: docSnap.id,
          ...raw,
          namaPK: raw.namaPk || raw.namaPK || '',
        };
      });
      setAvailablePKs(data);
    }, (err) => {
      console.warn('Notice loading PKs for member form:', err);
    });
    return () => unsub();
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Jika form dibuka dan kedua NIA masih kosong, buat NIA Cabang otomatis secara instan
  useEffect(() => {
    if (!formData.nomorIndukAnggota && !formData.niaCabang && !formData.niaPusat && !editingId) {
      handleGenerateNIA();
    }
  }, []);

  // Matikan stream kamera HANYA saat komponen unmount (bukan saat state cameraStream berubah)
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const handleGenerateNIA = (targetStatus?: string) => {
    const status = (targetStatus || formData.statusPimpinan || 'PK') as 'PC' | 'PAC' | 'PK' | 'PR' | 'Anggota';
    const newNia = generateAutomaticNIA({
      statusPimpinan: status,
      existingNias
    });
    setFormData((prev: any) => ({
      ...prev,
      niaCabang: newNia,
      nomorIndukAnggota: newNia,
    }));
    setAutoNiaGenerated(true);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.nomorIndukAnggota;
      delete next.niaCabang;
      return next;
    });
  };

  const handleStatusChange = (newStatus: string) => {
    setFormData((prev: any) => {
      const updated = { ...prev, statusPimpinan: newStatus };
      // Jika NIA belum pernah diedit manual, sesuaikan kode tingkat otomatis
      if (!editingId && ((!prev.niaCabang && !prev.nomorIndukAnggota) || autoNiaGenerated)) {
        const nextNia = generateAutomaticNIA({
          statusPimpinan: newStatus as any,
          existingNias
        });
        updated.niaCabang = nextNia;
        updated.nomorIndukAnggota = nextNia;
      }
      return updated;
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setIsPhotoProcessing(true);
      try {
        const result = await processAndUploadMemberPhoto(file, formData.namaLengkap || 'kader');
        setFormData((prev: any) => ({
          ...prev,
          foto: result.url,
          fotoUrl: result.url
        }));
        showToast('Foto profil anggota berhasil dimuat', 'success');
      } catch (err: any) {
        console.error('Error memproses foto:', err);
        showToast('Gagal memproses foto: ' + (err.message || 'Format tidak didukung'), 'error');
      } finally {
        setIsPhotoProcessing(false);
        e.target.value = '';
      }
    }
  };

  const handleRemovePhoto = () => {
    setFormData((prev: any) => ({
      ...prev,
      foto: '',
      fotoUrl: ''
    }));
    if (fileInputRef.current) fileInputRef.current.value = '';
    showToast('Foto profil dihapus', 'info');
  };

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  // Ref callback to reliably attach stream as soon as video DOM node mounts in React
  const handleVideoRef = (node: HTMLVideoElement | null) => {
    videoRef.current = node;
    const activeStream = streamRef.current || cameraStream;
    if (node && activeStream) {
      if (node.srcObject !== activeStream) {
        node.srcObject = activeStream;
      }
      node.play().catch(err => console.warn('Video play error on ref attach:', err));
    }
  };

  // Ensure stream stays attached if stream updates while video is mounted
  useEffect(() => {
    const video = videoRef.current;
    const activeStream = streamRef.current || cameraStream;
    if (video && activeStream && isCameraActive) {
      if (video.srcObject !== activeStream) {
        video.srcObject = activeStream;
      }
      if (video.readyState >= 2 && video.videoWidth > 0) {
        setIsVideoReady(true);
      }
      video.play().catch(err => console.warn('Video play error on stream update:', err));
    }
  }, [cameraStream, isCameraActive, isStartingCamera]);

  // Native camera ref for mobile devices
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);

  // Helper to call getUserMedia with a timeout to allow user time to click Allow on browser permission prompt
  const getUserMediaWithTimeout = (constraints: MediaStreamConstraints, timeoutMs = 12000): Promise<MediaStream> => {
    return new Promise((resolve, reject) => {
      let isSettled = false;
      const timer = setTimeout(() => {
        if (!isSettled) {
          isSettled = true;
          const err = new Error('Waktu tunggu izin kamera habis');
          err.name = 'TimeoutError';
          reject(err);
        }
      }, timeoutMs);

      navigator.mediaDevices.getUserMedia(constraints)
        .then(stream => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            resolve(stream);
          } else {
            stream.getTracks().forEach(t => t.stop());
          }
        })
        .catch(err => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
    });
  };

  const stopActiveTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  // Live Camera Handlers
  const startCamera = async (targetFacing: 'user' | 'environment' = facingMode) => {
    setCameraError(null);
    setIsVideoReady(false);
    setIsStartingCamera(true);

    // Stop any previous stream tracks before opening the next one to avoid hardware lock
    stopActiveTracks();
    setCameraStream(null);

    if (!navigator?.mediaDevices?.getUserMedia) {
      setIsStartingCamera(false);
      setIsCameraActive(false);
      setCameraError('Browser atau konteks saat ini tidak mendukung akses kamera langsung. Gunakan tombol Kamera Perangkat atau Pilih dari Galeri.');
      showToast('Kamera langsung tidak didukung di browser ini. Silakan gunakan Kamera Perangkat.', 'info');
      return;
    }

    // Build progressive constraints ladder (ideal -> strict facing -> generic -> deviceId)
    const constraintOptions: MediaStreamConstraints[] = [
      { video: { facingMode: { ideal: targetFacing }, width: { ideal: 720 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: targetFacing }, audio: false },
      { video: true, audio: false }
    ];

    try {
      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        setHasMultipleCameras(videoInputs.length > 1);
        if (videoInputs.length > 0 && videoInputs[0].deviceId) {
          const preferred = targetFacing === 'environment' && videoInputs.length > 1
            ? videoInputs[videoInputs.length - 1]
            : videoInputs[0];
          constraintOptions.push({ video: { deviceId: { exact: preferred.deviceId } }, audio: false });
        }
      }
    } catch {
      // enumerateDevices is optional before permission is granted
    }

    let acquiredStream: MediaStream | null = null;
    let lastError: any = null;

    for (const constraints of constraintOptions) {
      try {
        const stream = await getUserMediaWithTimeout(constraints, 12000);
        acquiredStream = stream;
        break;
      } catch (err: any) {
        lastError = err;
        // Do not keep retrying if user explicitly denied camera permission
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          break;
        }
      }
    }

    if (acquiredStream) {
      streamRef.current = acquiredStream;
      setFacingMode(targetFacing);
      setCameraStream(acquiredStream);
      setIsCameraActive(true);
      setIsStartingCamera(false);
      setCameraError(null);

      // Refresh device count now that permission is granted
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        setHasMultipleCameras(videoInputs.length > 1);
      } catch {
        // Ignore
      }
    } else {
      console.warn('Camera stream acquisition failed:', lastError?.name, lastError?.message || lastError);
      setIsStartingCamera(false);
      setIsCameraActive(false);
      setIsVideoReady(false);

      let friendlyError = 'Tidak dapat mengakses kamera langsung. Anda tetap dapat mengambil foto lewat Kamera Perangkat atau Galeri.';
      if (lastError?.name === 'NotAllowedError' || lastError?.name === 'PermissionDeniedError') {
        friendlyError = 'Izin akses kamera ditolak atau diblokir oleh browser/iframe. Izinkan akses kamera atau gunakan tombol Kamera Perangkat di bawah.';
      } else if (lastError?.name === 'NotFoundError' || lastError?.name === 'DevicesNotFoundError') {
        friendlyError = 'Perangkat kamera tidak ditemukan. Pastikan webcam/kamera terpasang atau pilih foto dari galeri.';
      } else if (lastError?.name === 'NotReadableError' || lastError?.name === 'TrackStartError') {
        friendlyError = 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.';
      } else if (lastError?.name === 'TimeoutError') {
        friendlyError = 'Kamera terlalu lama merespons. Silakan coba lagi atau gunakan Kamera Perangkat.';
      }

      setCameraError(friendlyError);
      showToast(friendlyError, 'info');
    }
  };

  const toggleFacingMode = () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    startCamera(nextFacing);
  };

  const stopCamera = () => {
    stopActiveTracks();
    setCameraStream(null);
    setIsCameraActive(false);
    setIsStartingCamera(false);
    setIsVideoReady(false);
    setCameraError(null);
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    const activeStream = streamRef.current || cameraStream;
    if (!video || !activeStream) {
      showToast('Kamera belum siap. Tunggu sebentar hingga gambar tampil.', 'error');
      return;
    }

    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      showToast('Gambar kamera masih memuat. Tunggu 1 detik lalu tekan Ambil Gambar lagi.', 'info');
      return;
    }

    setIsPhotoProcessing(true);
    try {
      const width = video.videoWidth;
      const height = video.videoHeight;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Could not initialize canvas context');

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (facingMode === 'user') {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (!blob) throw new Error('Gagal membuat file gambar dari kamera');

      const result = await processAndUploadMemberPhoto(blob, formData.namaLengkap || 'kader');

      setFormData((prev: any) => ({
        ...prev,
        foto: result.url,
        fotoUrl: result.url
      }));

      showToast('Foto profil anggota berhasil diambil', 'success');
      stopCamera();
    } catch (err: any) {
      console.error('Photo capture error:', err);
      showToast('Gagal menangkap foto: ' + (err.message || 'Error internal'), 'error');
    } finally {
      setIsPhotoProcessing(false);
    }
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.namaLengkap?.trim()) newErrors.namaLengkap = 'Nama Lengkap wajib diisi';
    
    const cleanCabang = (formData.niaCabang ?? (formData.nomorIndukAnggota !== formData.niaPusat ? formData.nomorIndukAnggota : '') ?? '').trim();
    const cleanPusat = (formData.niaPusat || '').trim();
    const cleanPrimary = cleanCabang || cleanPusat || (formData.nomorIndukAnggota || '').trim();

    if (!cleanPrimary) {
      newErrors.nomorIndukAnggota = 'Minimal isi salah satu: NIA Kab. Cirebon atau NIA Pusat (PP)';
    } else {
      if (cleanCabang) {
        if (!/^[0-9./-]+$/.test(cleanCabang)) {
          newErrors.nomorIndukAnggota = 'NIA Kab. Cirebon hanya boleh berisi angka dan pemisah (./-)';
        } else if (cleanCabang.length < 6) {
          newErrors.nomorIndukAnggota = 'NIA Kab. Cirebon terlalu pendek (minimal 6 karakter)';
        } else if (!isNIAUnique(cleanCabang, existingNias, editingId || undefined, membersList)) {
          newErrors.nomorIndukAnggota = 'NIA Kab. Cirebon ini sudah digunakan oleh anggota lain';
        }
      }
      if (cleanPusat) {
        if (!/^[0-9./-]+$/.test(cleanPusat)) {
          newErrors.niaPusat = 'NIA Pusat (PP) hanya boleh berisi angka dan pemisah (./-)';
        } else if (cleanPusat.length < 6) {
          newErrors.niaPusat = 'NIA Pusat terlalu pendek (minimal 6 karakter)';
        } else if (!isNIAUnique(cleanPusat, existingNias, editingId || undefined, membersList)) {
          newErrors.niaPusat = 'NIA Pusat ini sudah digunakan oleh anggota lain';
        }
      }
    }
    
    if (!formData.noHp?.trim()) {
      newErrors.noHp = 'Nomor HP/WhatsApp wajib diisi';
    } else if (!/^(08|\+62)[0-9]{8,14}$/.test(formData.noHp.replace(/[- ]/g, ''))) {
      newErrors.noHp = 'Nomor HP tidak valid (harus diawali 08 atau +62, 10-15 digit)';
    }

    if (formData.email?.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email.trim())) {
        newErrors.email = 'Format email tidak valid';
      }
    }

    if (!formData.namaSekolah?.trim()) newErrors.namaSekolah = 'Nama Sekolah / Madrasah / Pesantren wajib diisi';
    if (!formData.alamatLengkap?.trim()) newErrors.alamatLengkap = 'Alamat Domisili wajib diisi';
    if (!formData.statusPimpinan) newErrors.statusPimpinan = 'Status Pimpinan wajib dipilih';
    if (!formData.kelasTingkat?.trim()) newErrors.kelasTingkat = 'Kelas/Tingkat wajib diisi (contoh: X / XI / XII / Semester 1)';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validate()) {
      onSubmit(e);
    } else {
      showToast('Mohon lengkapi kolom yang bertanda merah', 'error');
    }
  };

  const handleCancel = () => {
    stopCamera();
    resetForm();
    onCancel();
  };

  const currentFoto = formData.foto || formData.fotoUrl;
  const dualNia = resolveMemberDualNia(formData);
  const currentCabangNia = formData.niaCabang ?? dualNia.niaCabang;
  const niaParsed = parseNIADescription(currentCabangNia || dualNia.primaryNia);

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-[var(--text-main)]">
      {/* ============================================================== */}
      {/* 1. SEKSI FOTO PROFIL ANGGOTA */}
      {/* ============================================================== */}
      <div className="bg-[var(--bg-app)]/60 border border-[var(--border-main)] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
          <div className="flex items-center gap-2">
            <Camera size={18} className="text-emerald-500" />
            <h3 className="text-xs font-black uppercase tracking-wider text-[var(--text-main)]">
              Foto Profil Anggota
            </h3>
          </div>
          <span className="text-[10px] text-[var(--text-muted)] font-medium">
            Format JPG/PNG • Otomatis dikompresi untuk KTA
          </span>
        </div>

        {/* Hidden inputs selalu ter-mount agar dapat dipanggil dari tombol fallback maupun utama */}
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          onChange={(e) => {
            setCameraError(null);
            handlePhotoUpload(e);
          }}
          className="hidden"
        />
        <input
          type="file"
          ref={nativeCameraInputRef}
          accept="image/*"
          capture={facingMode === 'environment' ? 'environment' : 'user'}
          onChange={(e) => {
            setCameraError(null);
            handlePhotoUpload(e);
          }}
          className="hidden"
        />

        {/* Inline Error / Fallback Panel when live camera cannot open */}
        {cameraError && !isCameraActive && !isStartingCamera && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-300">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-400" />
              <p className="leading-relaxed">{cameraError}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 transition-all"
              >
                <RefreshCw size={12} /> Coba Lagi Kamera
              </button>
              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 text-[11px] font-bold flex items-center gap-1.5 transition-all"
              >
                <Camera size={12} /> Buka Kamera Perangkat
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--border-main)] text-[var(--text-main)] border border-[var(--border-main)] text-[11px] font-bold flex items-center gap-1.5 transition-all"
              >
                <Upload size={12} /> Pilih Galeri
              </button>
              <button
                type="button"
                onClick={() => setCameraError(null)}
                className="ml-auto px-2.5 py-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] text-[11px] font-bold"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* Live Camera Viewfinder Modal / Inline */}
        {(isCameraActive || isStartingCamera) ? (
          <div className="flex flex-col items-center justify-center p-4 bg-black/50 rounded-2xl border border-emerald-500/40 gap-4 shadow-xl">
            <div className="relative w-64 h-64 rounded-2xl overflow-hidden border-2 border-emerald-500 shadow-2xl bg-black flex items-center justify-center">
              {isStartingCamera ? (
                <div className="flex flex-col items-center gap-2">
                  <RefreshCw className="animate-spin text-emerald-500" size={32} />
                  <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-tighter">Memulai Sensor...</span>
                </div>
              ) : (
                <>
                  <video
                    ref={handleVideoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setIsVideoReady(true);
                      }
                      v.play().catch(() => {});
                    }}
                    onCanPlay={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setIsVideoReady(true);
                      }
                    }}
                    style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
                    className="w-full h-full object-cover"
                  />
                  {!isVideoReady && (
                    <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="animate-spin text-emerald-400" size={24} />
                      <span className="text-[10px] text-zinc-300 font-bold">Menyiapkan pratinjau...</span>
                    </div>
                  )}
                  {/* Face Guide Oval */}
                  <div className="absolute inset-6 border-2 border-dashed border-emerald-400/60 rounded-full pointer-events-none opacity-70" />
                  <div className="absolute top-2 left-2 bg-emerald-600/90 text-white text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow">
                    <span className="w-1.5 h-1.5 rounded-full bg-white" /> Live Kamera ({facingMode === 'user' ? 'Depan' : 'Belakang'})
                  </div>

                  {hasMultipleCameras && (
                    <button
                      type="button"
                      onClick={toggleFacingMode}
                      title="Ganti Kamera Depan / Belakang"
                      className="absolute top-2 right-2 p-1.5 rounded-xl bg-black/70 hover:bg-black text-white text-xs border border-white/20 transition-all shadow"
                    >
                      <RefreshCw size={14} />
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={capturePhoto}
                disabled={isStartingCamera || !isCameraActive || !isVideoReady || isPhotoProcessing}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/30 flex items-center gap-2 active:scale-95 transition-all disabled:opacity-50"
              >
                {isPhotoProcessing ? (
                  <>
                    <RefreshCw size={15} className="animate-spin" />
                    Memproses...
                  </>
                ) : (
                  <>
                    <Camera size={15} />
                    Ambil Gambar
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={toggleFacingMode}
                disabled={isStartingCamera || isPhotoProcessing}
                className="px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50"
                title="Putar / Ganti Kamera"
              >
                <RefreshCw size={13} /> Putar
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold transition-all"
              >
                Tutup Kamera
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center gap-5">
            {/* Foto Thumbnail Container */}
            <div className="relative group shrink-0">
              <div className="w-24 h-28 sm:w-28 sm:h-32 rounded-2xl bg-[var(--bg-card)] border-2 border-dashed border-[var(--border-main)] flex items-center justify-center overflow-hidden shadow-sm group-hover:border-emerald-500/50 transition-all">
                {currentFoto ? (
                  <img 
                    src={currentFoto} 
                    alt="Foto Anggota" 
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-center p-2 text-[var(--text-muted)]">
                    <UserPlus size={32} className="opacity-30 mb-1" />
                    <span className="text-[9px] font-bold uppercase tracking-wider">Tanpa Foto</span>
                  </div>
                )}
              </div>

              {currentFoto && (
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  title="Hapus foto"
                  className="absolute -top-2 -right-2 p-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-md transition-all"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>

            {/* Tombol Aksi Upload & Kamera */}
            <div className="flex-1 space-y-2.5 w-full">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPhotoProcessing || externalUploading}
                  className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold transition-all disabled:opacity-50"
                >
                  <Upload size={14} />
                  <span>{isPhotoProcessing ? 'Mengompres...' : 'Pilih Foto Galeri'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => startCamera()}
                  disabled={isPhotoProcessing || externalUploading}
                  className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-sm active:scale-95"
                >
                  <Camera size={14} />
                  <span>Ambil via Kamera</span>
                </button>
              </div>

              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Foto profil akan digunakan pada <strong>Kartu Tanda Anggota (KTA) Digital</strong>, lembar verifikasi presensi acara, dan buku induk kaderisasi.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* 2. NOMOR INDUK ANGGOTA DUAL-NIA (CARUBAN CORE & PUSAT / PP)    */}
      {/* ============================================================== */}
      <div className="bg-[var(--bg-app)]/60 border border-[var(--border-main)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-main)] pb-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-emerald-500" />
              <h3 className="text-xs font-black uppercase tracking-wider text-[var(--text-main)]">
                Nomor Induk Anggota (Dual-NIA)
              </h3>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-1">
              NIA Kab. Cirebon dibuat otomatis oleh aplikasi Caruban Core. Jika kader sudah memiliki NIA resmi dari Pimpinan Pusat (PP/SIPP), isi juga di kolom sebelah kanan agar tersimpan bersamaan.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleGenerateNIA()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold transition-all w-fit shrink-0"
          >
            <RefreshCw size={12} className={cn(autoNiaGenerated && "rotate-180 transition-transform")} />
            <span>Generate Otomatis (Caruban Core)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* NIA Kab. Cirebon (Otomatis Caruban Core) */}
          <div className="space-y-1.5">
            <label htmlFor="niaCabang" className="text-[11px] font-bold text-[var(--text-main)] flex items-center justify-between gap-2">
              <span>NIA Kab. Cirebon (Caruban Core)</span>
              <span className="text-[10px] font-semibold text-emerald-400">Otomatis · 10.20...</span>
            </label>
            <div className="relative">
              <input
                id="niaCabang"
                type="text"
                value={currentCabangNia}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData((prev: any) => ({
                    ...prev,
                    niaCabang: val,
                    nomorIndukAnggota: val.trim() || (prev.niaPusat || '').trim(),
                  }));
                  setAutoNiaGenerated(false);
                }}
                placeholder="Contoh: 10.20.03.26.0042"
                className={cn(
                  "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-3 text-sm font-mono font-bold tracking-wider text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all",
                  errors.nomorIndukAnggota ? "border-rose-500" : "border-[var(--border-main)]"
                )}
              />
              {autoNiaGenerated && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 text-[10px] font-bold border border-emerald-500/20">
                  <CheckCircle2 size={11} /> Caruban Core
                </span>
              )}
            </div>
            {errors.nomorIndukAnggota && (
              <p className="text-[11px] text-rose-500 flex items-center gap-1 font-medium">
                <AlertCircle size={12} /> {errors.nomorIndukAnggota}
              </p>
            )}
          </div>

          {/* NIA Pusat / PP (SIPP) */}
          <div className="space-y-1.5">
            <label htmlFor="niaPusat" className="text-[11px] font-bold text-[var(--text-main)] flex items-center justify-between gap-2">
              <span>NIA Pusat / PP (SIPP)</span>
              <span className="text-[10px] font-semibold text-sky-400">Opsional (Dari PP)</span>
            </label>
            <input
              id="niaPusat"
              type="text"
              value={formData.niaPusat || ''}
              onChange={(e) => {
                const val = e.target.value;
                setFormData((prev: any) => ({
                  ...prev,
                  niaPusat: val,
                  nomorIndukAnggota: (prev.niaCabang || '').trim() || val.trim(),
                }));
              }}
              placeholder="Contoh: 10.20.00.000123 (Jika sudah terbit dari PP)"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-3 text-sm font-mono font-bold tracking-wider text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all",
                errors.niaPusat ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.niaPusat && (
              <p className="text-[11px] text-rose-500 flex items-center gap-1 font-medium">
                <AlertCircle size={12} /> {errors.niaPusat}
              </p>
            )}
          </div>
        </div>

        {/* Breakdown / Pembacaan Struktur NIA Kab. Cirebon */}
        {niaParsed.valid && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[10px]">
            <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)]">
              <span className="text-[var(--text-muted)] block">Wilayah / PW:</span>
              <span className="font-bold text-emerald-400">Jawa Barat (10)</span>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)]">
              <span className="text-[var(--text-muted)] block">Cabang / PC:</span>
              <span className="font-bold text-emerald-400">Kab. Cirebon (20)</span>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)]">
              <span className="text-[var(--text-muted)] block">Tingkatan:</span>
              <span className="font-bold text-emerald-400">{niaParsed.tingkat}</span>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)]">
              <span className="text-[var(--text-muted)] block">Tahun / Urutan:</span>
              <span className="font-bold text-emerald-400">{niaParsed.tahun} • {niaParsed.urutan}</span>
            </div>
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* 3. BIODATA KADER & ANGGOTA */}
      {/* ============================================================== */}
      <div className="space-y-3">
        <h3 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-main)] pb-1.5 flex items-center gap-2">
          <UserCheck size={15} className="text-emerald-500" />
          Biodata Lengkap & Pilihan Organisasi
        </h3>

        {/* Pilihan Organisasi IPNU / IPPNU */}
        <div className="bg-[var(--bg-app)]/80 p-3 rounded-xl border border-[var(--border-main)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
          <div>
            <label className="text-xs font-black uppercase tracking-wider text-[var(--text-main)] block">
              Pilihan Organisasi <span className="text-rose-500">*</span>
            </label>
            <span className="text-[10px] text-[var(--text-muted)]">
              Tentukan organisasi kader (Pelajar Putra / Putri Kab. Cirebon)
            </span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setFormData({ ...formData, organisasi: 'IPNU' })}
              className={cn(
                "flex-1 sm:flex-initial px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0",
                (formData.organisasi || 'IPNU') === 'IPNU'
                  ? "bg-emerald-600 text-white border-emerald-500 shadow-md shadow-emerald-600/30"
                  : "bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]"
              )}
            >
              <span>IPNU (Rekan)</span>
            </button>
            <button
              type="button"
              onClick={() => setFormData({ ...formData, organisasi: 'IPPNU' })}
              className={cn(
                "flex-1 sm:flex-initial px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0",
                formData.organisasi === 'IPPNU'
                  ? "bg-teal-600 text-white border-teal-500 shadow-md shadow-teal-600/30"
                  : "bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]"
              )}
            >
              <span>IPPNU (Rekanita)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {/* Nama Lengkap */}
          <div className="space-y-1.5">
            <label htmlFor="namaLengkap" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Nama Lengkap <span className="text-rose-500">*</span>
            </label>
            <input
              id="namaLengkap"
              type="text"
              value={formData.namaLengkap || ''}
              onChange={(e) => setFormData({ ...formData, namaLengkap: e.target.value })}
              placeholder="Nama lengkap sesuai KTP/Ijazah"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                errors.namaLengkap ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.namaLengkap && <p className="text-[10px] text-rose-500">{errors.namaLengkap}</p>}
          </div>

          {/* Status Pimpinan */}
          <div className="space-y-1.5">
            <label htmlFor="statusPimpinan" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Status Pimpinan / Tingkatan <span className="text-rose-500">*</span>
            </label>
            <select
              id="statusPimpinan"
              value={formData.statusPimpinan || 'PK'}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            >
              <option value="PK">Pimpinan Komisariat (PK) - Sekolah/Madrasah/Pesantren</option>
              <option value="PAC">Pimpinan Anak Cabang (PAC) - Tingkat Kecamatan</option>
              <option value="PR">Pimpinan Ranting (PR) - Tingkat Desa/Kelurahan</option>
              <option value="PC">Pimpinan Cabang (PC) - Tingkat Kabupaten</option>
              <option value="Anggota">Anggota Biasa</option>
            </select>
          </div>

          {/* No. HP / WhatsApp */}
          <div className="space-y-1.5">
            <label htmlFor="noHp" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              No. WhatsApp / HP <span className="text-rose-500">*</span>
            </label>
            <input
              id="noHp"
              type="text"
              value={formData.noHp || ''}
              onChange={(e) => setFormData({ ...formData, noHp: e.target.value })}
              placeholder="08xxxxxxxxxx"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                errors.noHp ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.noHp && <p className="text-[10px] text-rose-500">{errors.noHp}</p>}
          </div>

          {/* Email */}
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Alamat Email (Opsional)
            </label>
            <input
              id="email"
              type="email"
              value={formData.email || ''}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="email@pelajarnu.id"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                errors.email ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.email && <p className="text-[10px] text-rose-500">{errors.email}</p>}
          </div>

          {/* Nama Sekolah / Madrasah / Pesantren (Sinkron dengan Master PK) */}
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between">
              <label htmlFor="namaSekolah" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-1.5">
                <Building2 size={13} className="text-emerald-500" />
                Sekolah / Madrasah / Pesantren (Basis PK) <span className="text-rose-500">*</span>
              </label>
              {availablePKs.length > 0 && (
                <span className="text-[10px] text-teal-400 font-bold bg-teal-500/10 px-2 py-0.5 rounded-full border border-teal-500/20">
                  {availablePKs.length} Master PK Terdaftar
                </span>
              )}
            </div>
            
            <div className="space-y-2">
              <input
                id="namaSekolah"
                list="master-pks-list"
                type="text"
                value={formData.namaSekolah || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  const matched = availablePKs.find(p => (p.namaPK || '').toLowerCase() === val.toLowerCase());
                  if (matched) {
                    setFormData((prev: any) => {
                      const usePkCoords = isDefaultCirebonPlaceholder(prev.lat, prev.lng);
                      const resolvedPk = resolveEntityCoordinates({
                        primaryLat: matched.lat,
                        primaryLng: matched.lng,
                        kecamatan: matched.kecamatan,
                        alamat: matched.alamat,
                        organisasi: matched.organisasi || prev.organisasi,
                      });
                      return {
                        ...prev,
                        namaSekolah: matched.namaPK,
                        alamatSekolah: matched.alamat || prev.alamatSekolah,
                        kecamatan: matched.kecamatan || prev.kecamatan,
                        zona: matched.zona || prev.zona,
                        pkId: matched.id,
                        ...(usePkCoords ? { lat: resolvedPk.lat, lng: resolvedPk.lng } : {}),
                      };
                    });
                  } else {
                    setFormData((prev: any) => ({ ...prev, namaSekolah: val }));
                  }
                }}
                placeholder="Ketik atau pilih nama Pimpinan Komisariat (contoh: MA NU Cirebon)..."
                className={cn(
                  "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                  errors.namaSekolah ? "border-rose-500" : "border-[var(--border-main)]"
                )}
              />
              <datalist id="master-pks-list">
                {availablePKs.map((pk) => (
                  <option key={pk.id} value={pk.namaPK}>
                    {pk.kecamatan ? `Kec. ${pk.kecamatan} (${pk.zona || ''})` : pk.zona}
                  </option>
                ))}
              </datalist>

              {/* Quick Recommendation Pill Buttons */}
              {availablePKs.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[10px] custom-scrollbar">
                  <span className="text-zinc-500 shrink-0 font-bold text-[9px] uppercase tracking-wider">Pilih Cepat:</span>
                  {availablePKs.slice(0, 5).map((pk) => (
                    <button
                      key={pk.id}
                      type="button"
                      onClick={() => {
                        setFormData((prev: any) => {
                          const usePkCoords = isDefaultCirebonPlaceholder(prev.lat, prev.lng);
                          const resolvedPk = resolveEntityCoordinates({
                            primaryLat: pk.lat,
                            primaryLng: pk.lng,
                            kecamatan: pk.kecamatan,
                            alamat: pk.alamat,
                            organisasi: pk.organisasi || prev.organisasi,
                          });
                          return {
                            ...prev,
                            namaSekolah: pk.namaPK,
                            alamatSekolah: pk.alamat || prev.alamatSekolah,
                            kecamatan: pk.kecamatan || prev.kecamatan,
                            zona: pk.zona || prev.zona,
                            pkId: pk.id,
                            ...(usePkCoords ? { lat: resolvedPk.lat, lng: resolvedPk.lng } : {}),
                          };
                        });
                      }}
                      className={cn(
                        "px-2.5 py-1 rounded-lg border text-nowrap shrink-0 transition-all text-[11px]",
                        formData.namaSekolah === pk.namaPK
                          ? "bg-emerald-600 text-white border-emerald-500 font-bold shadow-sm"
                          : "bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:border-zinc-500"
                      )}
                    >
                      {pk.namaPK}
                    </button>
                  ))}
                </div>
              )}

              {/* Verified Synchronization Badge */}
              {formData.pkId && (
                <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 w-fit">
                  <CheckCircle2 size={12} />
                  <span>Tersinkronisasi otomatis dengan Data Master PK ({availablePKs.find(p => p.id === formData.pkId)?.zona || 'Kab. Cirebon'})</span>
                </div>
              )}
            </div>
            {errors.namaSekolah && <p className="text-[10px] text-rose-500">{errors.namaSekolah}</p>}
          </div>

          {/* Kelas / Tingkat */}
          <div className="space-y-1.5">
            <label htmlFor="kelasTingkat" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Kelas / Tingkat <span className="text-rose-500">*</span>
            </label>
            <input
              id="kelasTingkat"
              type="text"
              value={formData.kelasTingkat || ''}
              onChange={(e) => setFormData({ ...formData, kelasTingkat: e.target.value })}
              placeholder="Contoh: X IPA 1 / Kelas XI / Semester 2"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                errors.kelasTingkat ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.kelasTingkat && <p className="text-[10px] text-rose-500">{errors.kelasTingkat}</p>}
          </div>

          {/* Tanggal Lahir */}
          <div className="space-y-1.5">
            <label htmlFor="tanggalLahir" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Tanggal Lahir
            </label>
            <input
              id="tanggalLahir"
              type="date"
              value={formData.tanggalLahir || ''}
              onChange={(e) => setFormData({ ...formData, tanggalLahir: e.target.value })}
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            >
            </input>
          </div>

          {/* Status Keanggotaan */}
          <div className="space-y-1.5">
            <label htmlFor="statusKeanggotaan" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Status Keanggotaan
            </label>
            <select
              id="statusKeanggotaan"
              value={formData.statusKeanggotaan || 'Aktif'}
              onChange={(e) => setFormData({ ...formData, statusKeanggotaan: e.target.value })}
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            >
              <option value="Aktif">Aktif</option>
              <option value="Pengurus">Pengurus Aktif</option>
              <option value="Alumni">Alumni / Demisioner</option>
            </select>
          </div>

          {/* Alamat Lengkap Domisili & Titik Koordinat */}
          <div className="space-y-2 sm:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="alamatLengkap" className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Alamat Domisili / Tempat Tinggal <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isGeocodingAddress}
                  onClick={async () => {
                    if (!formData.alamatLengkap?.trim() && !formData.kecamatan?.trim()) {
                      showToast('Isi alamat domisili terlebih dahulu', 'error');
                      return;
                    }
                    setIsGeocodingAddress(true);
                    try {
                      const res = await geocodeAddress({
                        address: formData.alamatLengkap,
                        kecamatan: formData.kecamatan,
                        namaLembaga: formData.namaSekolah,
                      });
                      onManualPinChange?.();
                      setFormData((prev: any) => ({ ...prev, lat: res.lat, lng: res.lng }));
                      setShowLocationPicker(true);
                      if (res.precision === 'address' || res.precision === 'village') {
                        showToast(`Titik domisili disinkronkan: ${res.shortName || res.displayName}`, 'success');
                      } else {
                        showToast(`Alamat detail belum terindeks, titik diarahkan ke Kec. ${res.matchedKecamatan || 'Cirebon'}. Cari atau geser pin di peta bila perlu.`, 'info');
                      }
                    } finally {
                      setIsGeocodingAddress(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold transition-all disabled:opacity-50"
                >
                  {isGeocodingAddress ? <Loader2 size={11} className="animate-spin" /> : <Navigation size={11} />}
                  <span>{isGeocodingAddress ? 'Mencari...' : 'Cari Titik Alamat'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLocationPicker((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-app)] text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold transition-all"
                >
                  <MapPin size={11} className="text-emerald-500" />
                  <span>{showLocationPicker ? 'Sembunyikan Peta' : 'Pilih Pin Peta'}</span>
                </button>
              </div>
            </div>
            <textarea
              id="alamatLengkap"
              rows={2}
              value={formData.alamatLengkap || ''}
              onChange={(e) => setFormData({ ...formData, alamatLengkap: e.target.value })}
              placeholder="Contoh: Jl. Merdeka No. 14, Blok Pahing, RT 02 RW 01, Desa Sende, Kec. Arjawinangun, Patokan Depan Masjid"
              className={cn(
                "w-full bg-[var(--bg-card)] border rounded-xl px-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50",
                errors.alamatLengkap ? "border-rose-500" : "border-[var(--border-main)]"
              )}
            />
            {errors.alamatLengkap && <p className="text-[10px] text-rose-500">{errors.alamatLengkap}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
              <span>
                Koordinat peta:{' '}
                <strong className="font-mono text-[var(--text-main)]">
                  {Number(formData.lat ?? DEFAULT_CIREBON_LAT).toFixed(5)}, {Number(formData.lng ?? DEFAULT_CIREBON_LNG).toFixed(5)}
                </strong>
                {isDefaultCirebonPlaceholder(formData.lat, formData.lng) && ' (masih titik default, klik "Cari Titik Alamat")'}
              </span>
            </div>

            {showLocationPicker && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.000001"
                    value={formData.lat ?? DEFAULT_CIREBON_LAT}
                    onChange={(e) => {
                      onManualPinChange?.();
                      setFormData({ ...formData, lat: parseFloat(e.target.value) || 0 });
                    }}
                    aria-label="Latitude Anggota"
                    className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.000001"
                    value={formData.lng ?? DEFAULT_CIREBON_LNG}
                    onChange={(e) => {
                      onManualPinChange?.();
                      setFormData({ ...formData, lng: parseFloat(e.target.value) || 0 });
                    }}
                    aria-label="Longitude Anggota"
                    className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none"
                  />
                </div>
                <MapPicker
                  lat={formData.lat}
                  lng={formData.lng}
                  heightClassName="h-48"
                  initialQuery={formData.alamatLengkap || ''}
                  contextKecamatan={formData.kecamatan}
                  contextNamaLembaga={formData.namaSekolah}
                  searchPlaceholder="Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                  onChange={(newLat, newLng, resolvedAddr) => {
                    onManualPinChange?.();
                    setFormData((prev: any) => ({
                      ...prev,
                      lat: newLat,
                      lng: newLng,
                      ...(!prev.alamatLengkap?.trim() && resolvedAddr ? { alamatLengkap: resolvedAddr } : {}),
                    }));
                  }}
                />
              </div>
            )}
          </div>

          {/* Minat & Bakat */}
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Minat & Bakat Kader
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl custom-scrollbar">
              {[
                'Jurnalistik', 'Media & IT', 'Desain Grafis', 'Fotografi & Video', 
                'Kepemimpinan', 'Kewirausahaan', 'Public Speaking', 'Hadroh & Sholawat', 
                'Seni Musik', 'Olahraga', 'Pramuka / CBP', 'Literasi & Riset'
              ].map(item => {
                const selected = (formData.minatBakat || []).includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      const current = formData.minatBakat || [];
                      const updated = selected ? current.filter((x: string) => x !== item) : [...current, item];
                      setFormData({ ...formData, minatBakat: updated });
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all",
                      selected 
                        ? "bg-emerald-600 text-white shadow-sm" 
                        : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
                    )}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 4. RIWAYAT 4 JENJANG KADERISASI FORMAL */}
      {/* ============================================================== */}
      <div className="bg-[var(--bg-app)]/60 border border-[var(--border-main)] rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-main)] pb-2.5">
          <div className="flex items-center gap-2">
            <GraduationCap size={17} className="text-emerald-500" />
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-[var(--text-main)]">
                Riwayat Jenjang Kaderisasi Formal
              </h3>
              <p className="text-[10px] text-[var(--text-muted)]">
                Bisa dicentang dan diisi seluruhnya (ke-4 jenjang) jika kader telah melaksanakannya
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-black uppercase tracking-wider w-fit shrink-0">
            <span>Tingkat Tertinggi:</span>
            <span className="text-white">{formData.jenjangKaderisasi || 'Belum Kaderisasi'}</span>
          </div>
        </div>

        {/* 4 Cards for the 4 Stages */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {[
            {
              key: 'makesta',
              title: '1. MAKESTA (Masa Kesetiaan Anggota)',
              level: 'MAKESTA',
              desc: 'Kaderisasi formal tingkat pertama / penerimaan anggota baru (Komisariat/PAC)',
              badgeColor: 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
            },
            {
              key: 'lakmud',
              title: '2. LAKMUD (Latihan Kader Muda)',
              level: 'LAKMUD',
              desc: 'Kaderisasi formal tingkat menengah pembentukan watak & kepemimpinan (Cabang/PAC)',
              badgeColor: 'border-blue-500/30 text-blue-400 bg-blue-500/10'
            },
            {
              key: 'lakut',
              title: '3. LAKUT (Latihan Kader Utama)',
              level: 'LAKUT',
              desc: 'Kaderisasi formal tingkat lanjut ideologis & analis kebijakan (Wilayah/PW)',
              badgeColor: 'border-sky-500/30 text-sky-400 bg-sky-500/10'
            },
            {
              key: 'laknas',
              title: '4. LAKNAS (Latihan Kader Nasional)',
              level: 'LAKNAS',
              desc: 'Kaderisasi formal tertinggi (Pimpinan Pusat / Nasional, termasuk alumni LATIN)',
              badgeColor: 'border-amber-500/30 text-amber-400 bg-amber-500/10'
            }
          ].map((stage) => {
            const isStage4 = stage.key === 'laknas';
            const isChecked = Boolean(
              formData.riwayatKaderisasi?.[stage.key]?.diikuti ||
              (isStage4 && formData.riwayatKaderisasi?.latin?.diikuti) ||
              formData.jenjangKaderisasi === stage.level ||
              (isStage4 && formData.jenjangKaderisasi === 'LATIN')
            );
            const stageData =
              formData.riwayatKaderisasi?.[stage.key] ||
              (isStage4 ? formData.riwayatKaderisasi?.latin : undefined) || {
                waktu:
                  formData.jenjangKaderisasi === stage.level ||
                  (isStage4 && formData.jenjangKaderisasi === 'LATIN')
                    ? formData.waktuKaderisasi || ''
                    : '',
                tempat:
                  formData.jenjangKaderisasi === stage.level ||
                  (isStage4 && formData.jenjangKaderisasi === 'LATIN')
                    ? formData.tempatKaderisasi || ''
                    : ''
              };

            const handleToggle = (checked: boolean) => {
              const updatedRiwayat = {
                ...(formData.riwayatKaderisasi || {}),
                [stage.key]: {
                  ...stageData,
                  diikuti: checked
                }
              };

              // Hitung jenjang kaderisasi tertinggi
              let highestLevel = 'Belum Kaderisasi';
              if (updatedRiwayat.laknas?.diikuti || updatedRiwayat.latin?.diikuti) highestLevel = 'LAKNAS';
              else if (updatedRiwayat.lakut?.diikuti) highestLevel = 'LAKUT';
              else if (updatedRiwayat.lakmud?.diikuti) highestLevel = 'LAKMUD';
              else if (updatedRiwayat.makesta?.diikuti) highestLevel = 'MAKESTA';

              const activeStageData = updatedRiwayat[stage.key];

              setFormData({
                ...formData,
                jenjangKaderisasi: highestLevel,
                riwayatKaderisasi: updatedRiwayat,
                waktuKaderisasi: activeStageData?.waktu || formData.waktuKaderisasi || '',
                tempatKaderisasi: activeStageData?.tempat || formData.tempatKaderisasi || ''
              });
            };

            const handleFieldChange = (field: 'waktu' | 'tempat', val: string) => {
              const updatedRiwayat = {
                ...(formData.riwayatKaderisasi || {}),
                [stage.key]: {
                  ...stageData,
                  diikuti: true,
                  [field]: val
                }
              };

              let highestLevel = formData.jenjangKaderisasi;
              if (!highestLevel || highestLevel === 'Belum Kaderisasi') {
                highestLevel = stage.level;
              }

              setFormData({
                ...formData,
                jenjangKaderisasi: highestLevel,
                riwayatKaderisasi: updatedRiwayat,
                ...(field === 'waktu' && stage.level === highestLevel ? { waktuKaderisasi: val } : {}),
                ...(field === 'tempat' && stage.level === highestLevel ? { tempatKaderisasi: val } : {})
              });
            };

            return (
              <div 
                key={stage.key}
                className={cn(
                  "p-4 rounded-2xl border transition-all space-y-3",
                  isChecked 
                    ? "bg-[var(--bg-card)] border-emerald-500/40 shadow-sm" 
                    : "bg-[var(--bg-card)]/40 border-[var(--border-main)] hover:border-zinc-700 opacity-80 hover:opacity-100"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <label className="flex items-start gap-3 cursor-pointer select-none flex-1">
                    <input 
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => handleToggle(e.target.checked)}
                      className="mt-1 w-4 h-4 rounded border-zinc-700 text-emerald-600 focus:ring-emerald-500 bg-zinc-900 cursor-pointer"
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs text-[var(--text-main)]">
                          {stage.title}
                        </span>
                        <span className={cn("px-2 py-0.5 rounded-md text-[9px] font-black uppercase border", stage.badgeColor)}>
                          {isChecked ? 'Sudah Lulus' : 'Belum'}
                        </span>
                      </div>
                      <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        {stage.desc}
                      </p>
                    </div>
                  </label>
                </div>

                {/* Kolom Waktu, Tempat & Bukti Sertifikat yang aktif jika dicentang */}
                {isChecked && (
                  <div className="space-y-3 pt-2 border-t border-[var(--border-main)]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider block">
                          Waktu Pelaksanaan {stage.level}
                        </label>
                        <input 
                          type="text"
                          value={stageData.waktu || ''}
                          onChange={(e) => handleFieldChange('waktu', e.target.value)}
                          placeholder="Contoh: 12-14 Oktober 2023"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider block">
                          Tempat / Penyelenggara {stage.level}
                        </label>
                        <input 
                          type="text"
                          value={stageData.tempat || ''}
                          onChange={(e) => handleFieldChange('tempat', e.target.value)}
                          placeholder="Contoh: Ponpes Babakan Ciwaringin / PAC Weru"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    {/* Bukti Sertifikat Pengkaderan */}
                    <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)]/70 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <FileCheck2 size={13} className={stageData.sertifikatUrl ? 'text-emerald-500' : 'text-[var(--text-muted)]'} />
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-main)]">
                            Bukti Sertifikat {stage.level}
                          </span>
                        </div>
                        <label
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer',
                            uploadingCertStage === stage.key
                              ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400 opacity-70 cursor-wait'
                              : 'bg-[var(--bg-card)] hover:border-emerald-500/50 border-[var(--border-main)] text-[var(--text-main)]'
                          )}
                        >
                          {uploadingCertStage === stage.key ? (
                            <Loader2 size={11} className="animate-spin text-emerald-500" />
                          ) : (
                            <Upload size={11} className="text-emerald-500" />
                          )}
                          <span>
                            {uploadingCertStage === stage.key
                              ? 'Memvalidasi & Mengunggah...'
                              : stageData.sertifikatUrl
                                ? 'Ganti Sertifikat'
                                : 'Upload Sertifikat'}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,image/jpeg,image/png,image/webp"
                            disabled={uploadingCertStage === stage.key}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              setCertErrors((prev) => {
                                const next = { ...prev };
                                delete next[stage.key];
                                return next;
                              });
                              setUploadingCertStage(stage.key);
                              try {
                                const check = await validateKaderisasiCertificateFile(file, stage.level);
                                if (!check.valid) {
                                  const msg = check.error || 'File ditolak karena tidak sesuai format sertifikat.';
                                  setCertErrors((prev) => ({ ...prev, [stage.key]: msg }));
                                  showToast(msg, 'error');
                                  return;
                                }
                                const uploaded = await uploadDocumentFile(
                                  file,
                                  `sertifikat-kaderisasi/${stage.key}`,
                                  user?.uid || 'member-cert'
                                );
                                setFormData((prev: any) => ({
                                  ...prev,
                                  riwayatKaderisasi: {
                                    ...(prev.riwayatKaderisasi || {}),
                                    [stage.key]: {
                                      ...(prev.riwayatKaderisasi?.[stage.key] || stageData),
                                      diikuti: true,
                                      sertifikatUrl: uploaded.url,
                                      sertifikatName: uploaded.fileName,
                                      sertifikatType: uploaded.fileType,
                                      sertifikatUploadedAt: new Date().toISOString(),
                                    },
                                  },
                                }));
                                showToast(`Sertifikat ${stage.level} tervalidasi & berhasil diunggah.`, 'success');
                              } catch (err: any) {
                                const msg = err?.message || `Gagal mengunggah sertifikat ${stage.level}.`;
                                setCertErrors((prev) => ({ ...prev, [stage.key]: msg }));
                                showToast(msg, 'error');
                              } finally {
                                setUploadingCertStage(null);
                              }
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {stageData.sertifikatUrl ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FileText size={12} className="text-emerald-400 shrink-0" />
                            <span className="text-[11px] font-semibold text-emerald-400 truncate max-w-[180px]">
                              {stageData.sertifikatName || `Sertifikat ${stage.level}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewCert({
                                  url: stageData.sertifikatUrl,
                                  name: stageData.sertifikatName || `Sertifikat_${stage.level}`,
                                  type: stageData.sertifikatType,
                                  title: `Sertifikat ${stage.level}`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-bold"
                            >
                              <Eye size={11} />
                              <span>Lihat</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFormData((prev: any) => ({
                                  ...prev,
                                  riwayatKaderisasi: {
                                    ...(prev.riwayatKaderisasi || {}),
                                    [stage.key]: {
                                      ...(prev.riwayatKaderisasi?.[stage.key] || stageData),
                                      sertifikatUrl: '',
                                      sertifikatName: '',
                                      sertifikatType: '',
                                      sertifikatUploadedAt: '',
                                    },
                                  },
                                }));
                                showToast(`Lampiran sertifikat ${stage.level} dihapus.`, 'info');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[10px] font-bold"
                            >
                              <Trash2 size={11} />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
                          Hanya menerima file Sertifikat/Syahadah asli (PDF maks. 4 hal atau JPG/PNG/WEBP). File SK, proposal, struk, atau dokumen lain otomatis ditolak.
                        </p>
                      )}

                      {certErrors[stage.key] && (
                        <p className="text-[10px] text-rose-400 font-semibold flex items-start gap-1">
                          <AlertCircle size={12} className="shrink-0 mt-0.5" />
                          <span>{certErrors[stage.key]}</span>
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Tombol Aksi Bawah */}
      <div className="flex items-center gap-3 pt-4 border-t border-[var(--border-main)]">
        <button
          type="button"
          onClick={handleCancel}
          className="flex-1 py-3 px-4 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--border-main)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-muted)] transition-all"
        >
          Batalkan
        </button>
        <button
          type="submit"
          disabled={isPhotoProcessing || externalUploading || submitting || Boolean(uploadingCertStage)}
          className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-emerald-600/30 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <CheckCircle2 size={16} />
          <span>{submitting ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Daftarkan Anggota'}</span>
        </button>
      </div>

      <FilePreviewModal
        isOpen={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        fileUrl={previewCert?.url || ''}
        fileName={previewCert?.name}
        fileType={previewCert?.type}
        title={previewCert?.title || 'Pratinjau Sertifikat Pengkaderan'}
        subtitle={formData.namaLengkap || undefined}
      />
    </form>
  );
};
