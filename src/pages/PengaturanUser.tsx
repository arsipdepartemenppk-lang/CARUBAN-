import React, { useState, useEffect } from 'react';
import imageCompression from 'browser-image-compression';
import { useFirebase } from '../components/FirebaseProvider';
import { auth, db } from '../firebase';
import { updateProfile } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Link } from 'react-router-dom';
import {
  LogOut,
  Camera,
  Bell,
  ChevronRight,
  Clock,
  Calendar,
  Sun,
  Moon,
  Loader2,
  HelpCircle,
  X,
  MapPin,
  MessageCircle,
  BellOff,
  Share2,
  CheckCircle2,
  Phone,
  Send,
} from 'lucide-react';
import { useTheme } from '../components/ThemeProvider';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import { logActivity } from '../utils/activityLogger';
import { uploadMedia } from '../utils/uploadUtils';
import { syncUserToLinkedMember } from '../utils/memberUserSync';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
  isWithinQuietHours,
  mergeNotificationPreferences,
  sendWhatsAppNotification,
} from '../utils/adminNotificationService';
import {
  formatWhatsAppDisplay,
  isValidWhatsAppNumber,
  normalizeWhatsAppNumber,
} from '../utils/whatsappUtils';
import { isAdminOrDeveloper } from '../utils/rbac';
import { BiometricSecurityCard } from '../components/auth/BiometricSecurityCard';

export default function PengaturanUser() {
  const { user, role, userData } = useFirebase();
  const { theme, setTheme, resolvedTheme, backdropMode, setBackdropMode } = useTheme();
  const { showToast } = useToast();
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [profileForm, setProfileForm] = useState({
    displayName: user?.displayName || '',
    photoURL: user?.photoURL || '',
  });
  const [photoPreview, setPhotoPreview] = useState<string | null>(user?.photoURL || null);

  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [reminderForm, setReminderForm] = useState({
    title: '',
    date: '',
    type: 'deadline' as 'deadline' | 'visit',
  });

  const [waNumberInput, setWaNumberInput] = useState('');
  const [savingWaNumber, setSavingWaNumber] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [testWaFallbackUrl, setTestWaFallbackUrl] = useState('');
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const isManagement =
    isAdminOrDeveloper(role) || ['PC', 'PAC', 'PK', 'PR', 'Pengurus'].includes(String(role || ''));
  const quietNow = isWithinQuietHours(notificationPrefs);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'GOOGLE_AUTH_SUCCESS') {
        showToast('Berhasil terhubung ke Google Calendar', 'success');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [showToast]);

  useEffect(() => {
    if (userData?.notificationPreferences) {
      setNotificationPrefs(mergeNotificationPreferences(userData.notificationPreferences));
    }
    if (userData?.phoneNumber) {
      setWaNumberInput(userData.phoneNumber);
    }
    if (userData?.displayName || user?.displayName) {
      setProfileForm({
        displayName: userData?.displayName || user?.displayName || '',
        photoURL: userData?.photoURL || user?.photoURL || '',
      });
    }
    if (userData?.photoURL || user?.photoURL) {
      setPhotoPreview(userData?.photoURL || user?.photoURL || null);
    }
  }, [userData, user?.displayName, user?.photoURL]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const mimeLower = String(file.type || '').toLowerCase();
    const isImageFile =
      mimeLower.startsWith('image/') ||
      /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp)$/i.test(file.name || '');
    if (!isImageFile) {
      showToast('Pilih file foto (JPG, PNG, WebP, atau HEIC)', 'error');
      e.target.value = '';
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('Ukuran file maksimal 15MB', 'error');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
    setIsUploadingPhoto(true);
    try {
      let fileToUpload: File | Blob = file;
      const canCompress =
        mimeLower.startsWith('image/') &&
        mimeLower !== 'image/gif' &&
        mimeLower !== 'image/heic' &&
        mimeLower !== 'image/heif';
      if (canCompress) {
        try {
          fileToUpload = await imageCompression(file, {
            maxSizeMB: 0.25,
            maxWidthOrHeight: 720,
            initialQuality: 0.82,
            useWebWorker: false,
          });
        } catch (compErr) {
          console.warn('Settings photo compression fallback:', compErr);
          fileToUpload = file;
        }
      }
      const downloadURL = await uploadMedia(fileToUpload, 'profile_pictures', user.uid);
      const absolutePhotoUrl =
        downloadURL.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${downloadURL}`
          : downloadURL;

      await setDoc(
        doc(db, 'users', user.uid),
        { photoURL: downloadURL, updatedAt: new Date().toISOString() },
        { merge: true }
      );
      await updateProfile(user, { photoURL: absolutePhotoUrl }).catch((err) =>
        console.warn('Auth updateProfile photoURL notice:', err)
      );
      if (userData?.memberId) {
        syncUserToLinkedMember({
          uid: user.uid,
          memberId: userData.memberId,
          foto: downloadURL,
        }).catch(() => {});
      }
      await logActivity(user.uid, user.email, 'UPDATE_PROFILE_PHOTO', 'Settings', user.uid, {
        photoURL: downloadURL,
      }).catch(() => {});

      setProfileForm((prev) => ({ ...prev, photoURL: downloadURL }));
      setPhotoPreview(downloadURL);
      showToast('Foto profil berhasil diperbarui', 'success');
    } catch (error: any) {
      console.error('Photo upload failed:', error);
      setPhotoPreview(userData?.photoURL || user?.photoURL || null);
      showToast(error?.message || 'Gagal mengunggah foto profil', 'error');
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const saveNotificationPrefs = async (newPrefs: NotificationPreferences) => {
    if (!user) return;
    setSavingPrefs(true);
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          notificationPreferences: newPrefs,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      await logActivity(user.uid, user.email, 'UPDATE_NOTIFICATION_PREFS', 'Settings', user.uid, {
        newPrefs,
      });
      showToast('Preferensi notifikasi disimpan', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`, auth);
      showToast('Gagal menyimpan preferensi', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const updatePref = <K extends keyof NotificationPreferences>(
    key: K,
    value: NotificationPreferences[K]
  ) => {
    const newPrefs: NotificationPreferences = { ...notificationPrefs, [key]: value };
    setNotificationPrefs(newPrefs);
    saveNotificationPrefs(newPrefs);
  };

  const updateWhatsAppEventPref = (
    eventKey: keyof NotificationPreferences['whatsappEvents'],
    value: boolean
  ) => {
    const newPrefs: NotificationPreferences = {
      ...notificationPrefs,
      whatsappEvents: {
        ...notificationPrefs.whatsappEvents,
        [eventKey]: value,
      },
    };
    setNotificationPrefs(newPrefs);
    saveNotificationPrefs(newPrefs);
  };

  const handleSaveWhatsAppNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const normalized = normalizeWhatsAppNumber(waNumberInput);
    if (!normalized) {
      showToast('Nomor WhatsApp tidak valid (contoh: 081234567890)', 'error');
      return;
    }
    setSavingWaNumber(true);
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          phoneNumber: normalized,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      if (userData?.memberId) {
        syncUserToLinkedMember({
          uid: user.uid,
          memberId: userData.memberId,
          noHp: normalized,
        }).catch(() => {});
      }
      setWaNumberInput(normalized);
      setTestWaFallbackUrl('');
      showToast('Nomor WhatsApp notifikasi berhasil disimpan', 'success');
    } catch (err: any) {
      showToast('Gagal menyimpan nomor WhatsApp: ' + (err?.message || 'Error'), 'error');
    } finally {
      setSavingWaNumber(false);
    }
  };

  const handleTestWhatsApp = async () => {
    const targetPhone = waNumberInput || userData?.phoneNumber;
    if (!isValidWhatsAppNumber(targetPhone)) {
      showToast('Masukkan dan simpan nomor WhatsApp yang valid terlebih dahulu', 'error');
      return;
    }
    setTestingWa(true);
    setTestWaFallbackUrl('');
    try {
      const res = await sendWhatsAppNotification({
        to: targetPhone,
        message: [
          '*UJI NOTIFIKASI WHATSAPP — CARUBAN CORE*',
          `Halo Rekan/Rekanita *${user?.displayName || userData?.displayName || 'Pengguna'}*,`,
          'Nomor WhatsApp ini telah terhubung dengan sistem pemberitahuan Caruban Core PC IPNU & IPPNU Kab. Cirebon.',
        ].join('\n'),
        contextType: 'test_notification',
      });

      if (res.whatsappSent) {
        showToast(`Pesan uji WhatsApp berhasil dikirim ke ${formatWhatsAppDisplay(targetPhone)}`, 'success');
      } else if (res.waUrl) {
        setTestWaFallbackUrl(res.waUrl);
        showToast(
          'Tautan WhatsApp siap! Klik "Buka Tautan WhatsApp" di bawah untuk mengirim pesan.',
          'success'
        );
      }
    } finally {
      setTestingWa(false);
    }
  };

  const requestNotificationPermission = async () => {
    try {
      if (typeof Notification === 'undefined') {
        showToast('Peramban tidak mendukung notifikasi desktop/web', 'error');
        return;
      }
      const permission = await Notification.requestPermission();
      setNotifPermission(permission);
      if (permission === 'granted') {
        showToast('Izin notifikasi browser aktif', 'success');
      } else {
        showToast('Izin notifikasi browser belum diberikan', 'info');
      }
      await logActivity(user?.uid, user?.email, 'REQUEST_PERMISSION', 'Settings', user?.uid, {
        type: 'notifications',
        permission,
      });
    } catch {
      showToast('Gagal meminta izin notifikasi browser', 'error');
    }
  };

  const addReminder = () => {
    if (!reminderForm.title || !reminderForm.date) {
      showToast('Judul dan tanggal harus diisi', 'error');
      return;
    }
    const newReminder = {
      id: Math.random().toString(36).substring(7),
      ...reminderForm,
    };
    const newPrefs: NotificationPreferences = {
      ...notificationPrefs,
      scheduledReminders: [...(notificationPrefs.scheduledReminders || []), newReminder],
    };
    setNotificationPrefs(newPrefs);
    saveNotificationPrefs(newPrefs);
    setReminderForm({ title: '', date: '', type: 'deadline' });
    showToast('Pengingat berhasil ditambahkan', 'success');
  };

  const removeReminder = (id: string) => {
    const newPrefs: NotificationPreferences = {
      ...notificationPrefs,
      scheduledReminders: notificationPrefs.scheduledReminders.filter((r) => r.id !== id),
    };
    setNotificationPrefs(newPrefs);
    saveNotificationPrefs(newPrefs);
    showToast('Pengingat dihapus', 'info');
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingPrefs(true);
    try {
      await updateProfile(user, {
        displayName: profileForm.displayName,
        photoURL: profileForm.photoURL,
      });

      await setDoc(
        doc(db, 'users', user.uid),
        {
          displayName: profileForm.displayName,
          photoURL: profileForm.photoURL,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      if (userData?.memberId) {
        syncUserToLinkedMember({
          uid: user.uid,
          memberId: userData.memberId,
          namaLengkap: profileForm.displayName,
          foto: profileForm.photoURL || undefined,
        }).catch(() => {});
      }
      await logActivity(user.uid, user.email, 'UPDATE_PROFILE', 'Settings', user.uid, { profileForm });
      showToast('Profil berhasil diperbarui', 'success');
      setIsEditingProfile(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`, auth);
      showToast('Gagal memperbarui profil', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const confirmLogout = async () => {
    if (user) {
      await logActivity(user.uid, user.email, 'LOGOUT', 'Auth', user.uid, {});
    }
    auth.signOut();
    setLogoutConfirm(false);
  };

  const ToggleRow = ({
    label,
    description,
    checked,
    onChange,
  }: {
    label: string;
    description?: string;
    checked: boolean;
    onChange: (val: boolean) => void;
  }) => (
    <label className="flex items-center justify-between gap-4 py-2.5 cursor-pointer select-none">
      <div className="min-w-0">
        <p className="text-xs font-bold text-[var(--text-main)]">{label}</p>
        {description && <p className="text-[11px] text-[var(--text-muted)]">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer',
          checked ? 'bg-emerald-600' : 'bg-zinc-600/50'
        )}
      >
        <span
          className={cn(
            'block w-5 h-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5' : 'translate-x-0'
          )}
        />
      </button>
    </label>
  );

  return (
    <div className="space-y-5 max-w-2xl mx-auto text-[var(--text-main)]">
      <div>
        <h1 className="text-3xl font-black tracking-tighter uppercase">Pengaturan</h1>
        <p className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-widest mt-1">
          Akun, Preferensi Notifikasi & WhatsApp
        </p>
      </div>

      {/* Profile Header Card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-[var(--bg-card)] p-6 sm:p-8 rounded-[32px] border border-[var(--border-main)] shadow-sm flex flex-col items-center gap-5"
      >
        <div className="relative">
          <div className="relative w-24 h-24 sm:w-28 sm:h-28">
            {photoPreview ? (
              <img
                src={photoPreview}
                alt="Profil"
                className={cn(
                  'w-full h-full rounded-[28px] border-4 border-[var(--accent-primary)]/20 shadow-xl object-cover transition-opacity',
                  isUploadingPhoto && 'opacity-50'
                )}
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full rounded-[28px] bg-[var(--bg-primary)] flex items-center justify-center font-black text-white text-3xl shadow-xl border-4 border-[var(--accent-primary)]/20">
                {user?.email?.charAt(0).toUpperCase()}
              </div>
            )}
            {isUploadingPhoto && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 size={28} className="animate-spin text-[var(--accent-primary)]" />
              </div>
            )}
          </div>
          <label
            htmlFor="profile-photo-input"
            className={cn(
              'absolute -bottom-2 -right-2 w-9 h-9 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl flex items-center justify-center text-[var(--accent-primary)] shadow-lg cursor-pointer hover:opacity-80 transition-all',
              isUploadingPhoto && 'opacity-50 cursor-not-allowed'
            )}
          >
            <Camera size={18} />
          </label>
          <input
            id="profile-photo-input"
            type="file"
            className="hidden"
            accept="image/*"
            onChange={handlePhotoSelect}
            disabled={isUploadingPhoto}
          />
        </div>

        <div className="text-center">
          <h2 className="text-xl font-black tracking-tight">{user?.displayName || 'Pengguna'}</h2>
          <p className="text-[var(--text-muted)] font-bold text-xs uppercase tracking-widest mt-1">
            {role === 'admin'
              ? 'Admin/Developer'
              : role === 'PC'
                ? 'PC (Pimpinan Cabang)'
                : role === 'PAC'
                  ? 'PAC (Pimpinan Anak Cabang)'
                  : role === 'PK'
                    ? 'PK (Pimpinan Komisariat)'
                    : role === 'PR'
                      ? 'PR (Pimpinan Ranting)'
                      : 'Anggota / User'}
          </p>
          {(userData?.banom || userData?.tingkatanPimpinan || userData?.asalPimpinan) && (
            <p className="text-xs text-emerald-500 font-semibold mt-1">
              {[userData?.banom, userData?.tingkatanPimpinan, userData?.asalPimpinan]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <button
            type="button"
            onClick={() => setIsEditingProfile(!isEditingProfile)}
            className="mt-4 px-5 py-2 bg-[var(--bg-app)] hover:opacity-80 text-[var(--text-main)] rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border border-[var(--border-main)] cursor-pointer"
          >
            {isEditingProfile ? 'Batal Edit' : 'Edit Nama Tampilan'}
          </button>
        </div>

        {isEditingProfile && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            onSubmit={handleUpdateProfile}
            className="w-full space-y-4 pt-4 border-t border-[var(--border-main)]"
          >
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                Nama Tampilan
              </label>
              <input
                type="text"
                value={profileForm.displayName}
                onChange={(e) => setProfileForm({ ...profileForm, displayName: e.target.value })}
                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl px-4 py-3 text-sm focus:outline-none focus:border-[var(--accent-primary)] transition-all"
                placeholder="Masukkan nama..."
              />
            </div>
            <button
              type="submit"
              disabled={savingPrefs}
              className="w-full bg-[var(--accent-primary)] hover:opacity-90 text-white font-black py-3 rounded-2xl transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-[10px] cursor-pointer"
            >
              {savingPrefs ? <Loader2 size={16} className="animate-spin" /> : 'Simpan Perubahan'}
            </button>
          </motion.form>
        )}
      </motion.div>

      {/* Section 1: WhatsApp Notifications */}
      <div className="space-y-3">
        <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] ml-3">
          Notifikasi WhatsApp
        </h3>
        <div className="bg-[var(--bg-card)] rounded-[32px] border border-[var(--border-main)] shadow-sm p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-500/10 text-emerald-500 rounded-xl shrink-0">
                <MessageCircle size={20} />
              </div>
              <div>
                <p className="text-sm font-bold">Nomor WhatsApp Terdaftar</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Nomor dari pendaftaran dipakai untuk pemberitahuan surat, agenda, visitasi, CORE, dan verifikasi akun.
                </p>
              </div>
            </div>
            {isValidWhatsAppNumber(userData?.phoneNumber) && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-black shrink-0 flex items-center gap-1">
                <CheckCircle2 size={12} /> Aktif
              </span>
            )}
          </div>

          <form onSubmit={handleSaveWhatsAppNumber} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Phone
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="tel"
                inputMode="tel"
                value={waNumberInput}
                onChange={(e) => setWaNumberInput(e.target.value)}
                placeholder="081234567890 atau 6281234567890"
                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-10 pr-3 py-2.5 text-xs font-mono focus:border-emerald-500 outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingWaNumber}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {savingWaNumber ? 'Menyimpan...' : 'Simpan No. WA'}
            </button>
          </form>

          <div className="divide-y divide-[var(--border-main)] border-t border-[var(--border-main)] pt-2">
            <ToggleRow
              label="Aktifkan Pemberitahuan WhatsApp"
              description="Izinkan pengiriman pemberitahuan penting ke nomor WhatsApp Anda"
              checked={notificationPrefs.enableWhatsApp}
              onChange={(val) => updatePref('enableWhatsApp', val)}
            />
            {notificationPrefs.enableWhatsApp && (
              <>
                <ToggleRow
                  label="Status Peninjauan Surat Masuk"
                  description="Diterima, revisi, atau ditolak oleh sekretariat"
                  checked={notificationPrefs.whatsappEvents.suratReview}
                  onChange={(val) => updateWhatsAppEventPref('suratReview', val)}
                />
                <ToggleRow
                  label="Jadwal Visitasi & Akreditasi CORE"
                  description="Pemberitahuan kunjungan cabang dan hasil verifikasi CORE PK"
                  checked={notificationPrefs.whatsappEvents.visitasi}
                  onChange={(val) => {
                    const nextPrefs: NotificationPreferences = {
                      ...notificationPrefs,
                      whatsappEvents: {
                        ...notificationPrefs.whatsappEvents,
                        visitasi: val,
                        core: val,
                      },
                    };
                    setNotificationPrefs(nextPrefs);
                    saveNotificationPrefs(nextPrefs);
                  }}
                />
                <ToggleRow
                  label="Verifikasi Akun & Perubahan Hak Akses"
                  description="Informasi saat admin menyetujui atau memperbarui peran Anda"
                  checked={notificationPrefs.whatsappEvents.akun}
                  onChange={(val) => updateWhatsAppEventPref('akun', val)}
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleTestWhatsApp}
              disabled={testingWa}
              className="px-4 py-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testingWa ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              <span>Uji Kirim WhatsApp</span>
            </button>

            {testWaFallbackUrl && (
              <a
                href={testWaFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5"
              >
                <MessageCircle size={13} />
                <span>Buka Tautan WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: Filter Kategori, Tingkatan & Waktu Tenang */}
      <div className="space-y-3">
        <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] ml-3">
          Filter & Waktu Tenang Notifikasi
        </h3>
        <div className="bg-[var(--bg-card)] rounded-[32px] border border-[var(--border-main)] shadow-sm p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500/10 text-amber-500 rounded-xl">
                <BellOff size={20} />
              </div>
              <div>
                <p className="text-sm font-bold">Mode Waktu Tenang (Quiet Hours)</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Membisukan toast & pop-up browser saat jam istirahat (notifikasi tetap masuk ke kotak masuk).
                </p>
              </div>
            </div>
            {quietNow && (
              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-500 text-[10px] font-black shrink-0">
                Aktif Sekarang
              </span>
            )}
          </div>

          <ToggleRow
            label="Aktifkan Waktu Tenang Terjadwal"
            checked={notificationPrefs.quietHours}
            onChange={(val) => updatePref('quietHours', val)}
          />

          {notificationPrefs.quietHours && (
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <div>
                <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">
                  Mulai Hening
                </label>
                <input
                  type="time"
                  value={notificationPrefs.quietStart}
                  onChange={(e) => updatePref('quietStart', e.target.value)}
                  className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">
                  Selesai Hening
                </label>
                <input
                  type="time"
                  value={notificationPrefs.quietEnd}
                  onChange={(e) => updatePref('quietEnd', e.target.value)}
                  className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs outline-none focus:border-amber-500"
                />
              </div>
            </div>
          )}

          <div className="divide-y divide-[var(--border-main)] border-t border-[var(--border-main)] pt-2">
            <ToggleRow
              label="Pengumuman & Siaran Umum"
              description="Informasi umum dari cabang dan panduan otomatis"
              checked={notificationPrefs.enableAll}
              onChange={(val) => updatePref('enableAll', val)}
            />
            <ToggleRow
              label="Agenda & Kalender Kegiatan"
              description="Notifikasi saat ada agenda atau kaderisasi baru"
              checked={notificationPrefs.enableAgenda}
              onChange={(val) => updatePref('enableAgenda', val)}
            />
            <ToggleRow
              label="Persuratan (Masuk, Keluar & Status)"
              description="Pemberitahuan penerimaan, revisi, atau penolakan surat"
              checked={notificationPrefs.enablePersuratan}
              onChange={(val) => updatePref('enablePersuratan', val)}
            />
            <ToggleRow
              label="Visitasi & Evaluasi CORE PK"
              description="Jadwal kunjungan dan pembaruan akreditasi PK"
              checked={notificationPrefs.enableVisitasiCore}
              onChange={(val) => updatePref('enableVisitasiCore', val)}
            />
            <ToggleRow
              label="Keanggotaan & Akun"
              description="Pembaruan profil, verifikasi peran, dan tautan NIA"
              checked={notificationPrefs.enableKeanggotaan}
              onChange={(val) => updatePref('enableKeanggotaan', val)}
            />
            <ToggleRow
              label="Marketplace & Pesanan"
              description="Pesanan masuk, bukti bayar, dan pembaruan status transaksi"
              checked={notificationPrefs.enableMarketplace}
              onChange={(val) => updatePref('enableMarketplace', val)}
            />
            <ToggleRow
              label="Pesan & Chat"
              description="Pemberitahuan percakapan baru dari rekan atau pimpinan"
              checked={notificationPrefs.enableChat}
              onChange={(val) => updatePref('enableChat', val)}
            />
            <ToggleRow
              label="Koordinasi & Database"
              description="Pembaruan data induk organisasi dan koordinasi lintas bidang"
              checked={notificationPrefs.enableKoordinasi}
              onChange={(val) => updatePref('enableKoordinasi', val)}
            />
          </div>

          {isManagement && (
            <div className="border-t border-[var(--border-main)] pt-3 space-y-1">
              <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Filter Tingkatan Kepengurusan
              </p>
              <div className="divide-y divide-[var(--border-main)]">
                <ToggleRow
                  label="Notifikasi Tingkat PC"
                  checked={notificationPrefs.enablePC}
                  onChange={(val) => updatePref('enablePC', val)}
                />
                <ToggleRow
                  label="Notifikasi Tingkat PAC"
                  checked={notificationPrefs.enablePAC}
                  onChange={(val) => updatePref('enablePAC', val)}
                />
                <ToggleRow
                  label="Notifikasi Tingkat PK"
                  checked={notificationPrefs.enablePK}
                  onChange={(val) => updatePref('enablePK', val)}
                />
                <ToggleRow
                  label="Notifikasi Tingkat PR"
                  checked={notificationPrefs.enablePR}
                  onChange={(val) => updatePref('enablePR', val)}
                />
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-main)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <Bell size={15} className="text-emerald-500" />
              <span>
                Status Notifikasi Browser:{' '}
                <strong className="uppercase">
                  {notifPermission === 'granted'
                    ? 'Diizinkan'
                    : notifPermission === 'denied'
                      ? 'Diblokir'
                      : 'Belum Diaktifkan'}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={requestNotificationPermission}
              className="text-[10px] font-black text-emerald-500 hover:bg-emerald-500/10 px-4 py-2.5 rounded-xl border border-emerald-500/25 uppercase tracking-widest transition-all cursor-pointer"
            >
              {notifPermission === 'granted' ? 'Periksa Izin Browser' : 'Aktifkan Notif Browser'}
            </button>
          </div>
        </div>
      </div>

      {/* Section 3: Local Scheduled Reminders */}
      <div className="space-y-3">
        <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] ml-3">
          Penjadwalan Pengingat Tugas
        </h3>
        <div className="bg-[var(--bg-card)] rounded-[32px] border border-[var(--border-main)] shadow-sm overflow-hidden p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-lg">
              <Calendar size={20} />
            </div>
            <div>
              <p className="text-sm font-bold">Atur Pengingat Deadline & Visitasi</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Otomatis memunculkan pengingat saat waktu tiba (mengikuti Mode Waktu Tenang).
              </p>
            </div>
          </div>

          <div className="grid gap-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Judul Pengingat (cth: Laporan Bulanan)"
                value={reminderForm.title}
                onChange={(e) => setReminderForm({ ...reminderForm, title: e.target.value })}
                className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs focus:border-emerald-500 outline-none"
              />
              <input
                type="datetime-local"
                value={reminderForm.date}
                onChange={(e) => setReminderForm({ ...reminderForm, date: e.target.value })}
                className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs focus:border-emerald-500 outline-none"
              />
            </div>
            <div className="flex gap-3">
              <select
                value={reminderForm.type}
                onChange={(e) => setReminderForm({ ...reminderForm, type: e.target.value as any })}
                className="flex-1 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-4 py-2.5 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="deadline">Deadline Administrasi</option>
                <option value="visit">Jadwal Visitasi</option>
              </select>
              <button
                type="button"
                onClick={addReminder}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-black px-5 py-2.5 rounded-xl text-[10px] uppercase tracking-widest transition-all cursor-pointer"
              >
                TAMBAH
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[var(--border-main)]">
            {notificationPrefs.scheduledReminders?.length > 0 ? (
              notificationPrefs.scheduledReminders.map((reminder) => (
                <div
                  key={reminder.id}
                  className="flex items-center justify-between p-3.5 bg-[var(--bg-app)] rounded-2xl border border-[var(--border-main)]"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        'p-1.5 rounded-lg',
                        reminder.type === 'deadline'
                          ? 'bg-rose-500/10 text-rose-500'
                          : 'bg-blue-500/10 text-blue-500'
                      )}
                    >
                      {reminder.type === 'deadline' ? <Clock size={14} /> : <MapPin size={14} />}
                    </div>
                    <div>
                      <p className="text-xs font-bold">{reminder.title}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {new Date(reminder.date).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeReminder(reminder.id)}
                    className="text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              ))
            ) : (
              <p className="text-[11px] text-[var(--text-muted)] text-center py-3 italic">
                Belum ada pengingat terjadwal
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Section 3b: Keamanan, Biometrik & Pengenalan Wajah */}
      <BiometricSecurityCard />

      {/* Section 4: Pengaturan Tampilan Umum */}
      <div className="space-y-3">
        <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] ml-3">
          Tampilan Aplikasi
        </h3>
        <div className="bg-[var(--bg-card)] rounded-[32px] border border-[var(--border-main)] shadow-sm overflow-hidden">
          <div className="p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 bg-[var(--bg-app)] rounded-lg border border-[var(--border-main)]">
                {resolvedTheme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
              </div>
              <p className="text-sm font-bold">Mode Tampilan</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={cn(
                    'py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border cursor-pointer',
                    theme === t
                      ? 'bg-[var(--bg-primary)] border-[var(--accent-primary)]/50 text-white shadow-md'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  {t === 'system' ? 'Otomatis' : t === 'light' ? 'Terang' : 'Gelap'}
                </button>
              ))}
            </div>
          </div>
          <div className="p-5 border-t border-[var(--border-main)]">
            <p className="text-sm font-bold mb-1">Latar Belakang Aplikasi</p>
            <p className="text-xs text-[var(--text-muted)] mb-3">
              Pilih tampilan latar belakang seluruh menu: arsip foto pendiri, emblem logo IPNU–IPPNU, atau polos.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'founders', label: 'Foto Pendiri' },
                { id: 'logo', label: 'Logo IPNU–IPPNU' },
                { id: 'plain', label: 'Polos' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setBackdropMode(opt.id);
                    showToast(`Latar belakang diubah ke mode ${opt.label}`, 'success');
                  }}
                  className={cn(
                    'py-2.5 px-2 rounded-2xl text-[10px] font-black uppercase tracking-wider transition-all border cursor-pointer truncate',
                    backdropMode === opt.id
                      ? 'bg-[var(--bg-primary)] border-[var(--accent-primary)]/50 text-white shadow-md'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Link
        to="/bagikan"
        className="w-full bg-[var(--bg-card)] hover:border-emerald-500/50 border border-[var(--border-main)] rounded-[32px] p-5 transition-all flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 bg-emerald-500/10 text-emerald-500 rounded-xl shrink-0">
            <Share2 size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold">Bagikan Aplikasi</p>
            <p className="text-xs text-[var(--text-muted)] truncate">
              Kartu poster visual, kode QR & pesan siap kirim ke WhatsApp.
            </p>
          </div>
        </div>
        <ChevronRight size={18} className="text-[var(--text-muted)] shrink-0" />
      </Link>

      <Link
        to="/panduan"
        className="w-full bg-[var(--bg-card)] hover:border-emerald-500/50 border border-[var(--border-main)] rounded-[32px] p-5 transition-all flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 bg-emerald-500/10 text-emerald-500 rounded-xl shrink-0">
            <HelpCircle size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold">Panduan Penggunaan & Hak Akses</p>
            <p className="text-xs text-[var(--text-muted)] truncate">
              Manual lengkap seluruh menu, tersinkron otomatis dengan notifikasi.
            </p>
          </div>
        </div>
        <ChevronRight size={18} className="text-[var(--text-muted)] shrink-0" />
      </Link>

      <button
        type="button"
        onClick={() => setLogoutConfirm(true)}
        className="w-full bg-rose-500/5 hover:bg-rose-500/10 text-rose-500 border border-rose-500/20 font-black py-4 rounded-[32px] transition-all flex items-center justify-center gap-3 uppercase tracking-widest text-xs cursor-pointer"
      >
        <LogOut size={18} />
        Keluar dari Aplikasi
      </button>

      <ConfirmDialog
        isOpen={logoutConfirm}
        title="Keluar Akun"
        message="Apakah Anda yakin ingin keluar dari aplikasi? Anda perlu masuk kembali untuk mengakses data."
        onConfirm={confirmLogout}
        onCancel={() => setLogoutConfirm(false)}
      />
    </div>
  );
}
