import React, { useState, useEffect } from 'react';
import { useFirebase } from '../components/FirebaseProvider';
import { doc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { updateProfile } from 'firebase/auth';
import { useToast } from '../components/Toast';
import { 
  Camera, Save, Loader2, Info, LifeBuoy, ChevronRight, 
  LogOut, QrCode, Download, Copy, Check, ShieldCheck, HeartHandshake, 
  Maximize2, Fingerprint, RefreshCw, Sun, Moon, Monitor, Smartphone, Lock,
  Link2, Award, MapPin, Hash, UserCheck, Database
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useTheme } from '../components/ThemeProvider';
import imageCompression from 'browser-image-compression';
import { uploadMedia } from '../utils/uploadUtils';
import { Logo } from '../components/Logo';
import { motion } from 'framer-motion';
import { loadLocalBiometricPrefs } from '../utils/biometricAuth';
import { ContributionCalendar } from '../components/ContributionCalendar';
import { DigitalMemberCard } from '../components/DigitalMemberCard';
import { MemberQRModal } from '../components/MemberQRModal';
import { Link } from 'react-router-dom';
import {
  PageHeaderToolbar,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import {
  decryptMemberRecord,
  findMatchingMemberForUser,
  linkUserAndMember,
  syncUserToLinkedMember,
} from '../utils/memberUserSync';
import { NetworkSyncStatus } from '../components/NetworkSyncStatus';
import { PWAInstallModal } from '../components/PWAInstallModal';
import {
  BanomType,
  TingkatanPimpinan,
  formatAsalPimpinan,
  getTingkatanLabel,
  inferOriginFields,
  resolveUserOrigin,
} from '../utils/userOrigin';
import { UserOriginSelector } from '../components/UserOriginSelector';
import { isAdminOrDeveloper } from '../utils/rbac';
import { normalizeWhatsAppNumber } from '../utils/whatsappUtils';
import { copyToClipboard } from '../utils/clipboardUtils';
import { toSafeText } from '../utils/safeRender';
import { resolveMemberDualNia } from '../utils/niaGenerator';

export default function ProfilPengguna() {
  const { user, userData, loading: firebaseLoading, role } = useFirebase();
  const { showToast } = useToast();
  const { theme, setTheme } = useTheme();
  const [loading, setLoading] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showAbout, setShowAbout] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isPWAInstallOpen, setIsPWAInstallOpen] = useState(false);
  const [memberData, setMemberData] = useState<any>(null);
  const [linkedMemberId, setLinkedMemberId] = useState<string | null>(null);
  const [niaToLink, setNiaToLink] = useState('');
  const [isLinkingMember, setIsLinkingMember] = useState(false);
  const [formData, setFormData] = useState({
    displayName: '',
    email: '',
    phoneNumber: '',
    alamatLengkap: '',
    minatBakatText: '',
    banom: 'IPNU' as BanomType,
    tingkatanPimpinan: 'PK' as TingkatanPimpinan,
    wilayahKecamatan: '',
    asalPimpinan: '',
    notificationSettings: { email: true, push: true },
  });

  // Resolve and subscribe in real-time to the individual's linked member document
  useEffect(() => {
    if (!user) {
      setLinkedMemberId(null);
      setMemberData(null);
      setPhotoPreview(null);
      return;
    }
    let active = true;
    let unsubMember: (() => void) | null = null;

    const resolveAndSubscribe = async () => {
      try {
        const matched = await findMatchingMemberForUser({
          uid: user.uid,
          email: user.email,
          memberId: userData?.memberId,
          nia: userData?.nomorIndukAnggota || userData?.nia,
        });

        if (!active) return;

        if (matched?.id) {
          setLinkedMemberId(matched.id);
          setMemberData(matched);

          // Persist bidirectional link if not yet stored on user or member
          const needsUserBind = !userData?.memberId || userData.memberId !== matched.id;
          const needsMemberBind = !matched.userId;
          if (needsUserBind || needsMemberBind) {
            linkUserAndMember({
              uid: user.uid,
              userEmail: user.email,
              userData,
              memberDocId: matched.id,
              memberData: matched,
              isAdminActor: isAdminOrDeveloper(role || userData?.role),
            }).catch((err) => console.warn('Auto-bind user-member notice:', err));
          }

          unsubMember = onSnapshot(
            doc(db, 'members', matched.id),
            (snap) => {
              if (!active || !snap.exists()) return;
              const dec = decryptMemberRecord(snap.data(), snap.id);
              if (dec) setMemberData(dec);
            },
            (err) => console.warn('Member real-time listener notice:', err)
          );
          return;
        }

        setLinkedMemberId(null);
        const userNia = userData?.nomorIndukAnggota || userData?.nia;
        if (userNia) {
          const origin = resolveUserOrigin(userData);
          setMemberData({
            namaLengkap: userData.displayName || user.displayName || 'Anggota',
            nomorIndukAnggota: userNia,
            organisasi: origin.banom || 'IPNU',
            namaSekolah: userData.namaSekolah || userData.sekolah || origin.asalPimpinan || 'PC IPNU Kab. Cirebon',
            statusPimpinan: userData.statusPimpinan || userData.role || 'Anggota',
            foto: user.photoURL,
          });
        } else {
          setMemberData(null);
        }
      } catch (err) {
        console.warn('Fetch member profile notice:', err);
      }
    };

    void resolveAndSubscribe();

    return () => {
      active = false;
      if (unsubMember) unsubMember();
    };
  }, [user, userData?.memberId, userData?.nomorIndukAnggota, userData?.nia, role]);

  useEffect(() => {
    if (userData && !firebaseLoading) {
      const origin = resolveUserOrigin(userData, memberData);
      const effectiveTingkatan = origin.tingkatanPimpinan || 'PK';
      const inferred = inferOriginFields(origin.asalPimpinan, effectiveTingkatan);

      setFormData({
        displayName: userData.displayName || memberData?.namaLengkap || user?.displayName || '',
        email: userData.email || user?.email || '',
        phoneNumber: userData.phoneNumber || memberData?.noHp || '',
        alamatLengkap: memberData?.alamatLengkap || '',
        minatBakatText: Array.isArray(memberData?.minatBakat)
          ? memberData.minatBakat.join(', ')
          : '',
        banom: origin.banom || 'IPNU',
        tingkatanPimpinan: effectiveTingkatan,
        wilayahKecamatan: inferred.kecamatan,
        asalPimpinan: inferred.detail,
        notificationSettings: userData.notificationSettings || { email: true, push: true },
      });
    }
  }, [userData, memberData, user, firebaseLoading]);

  const handleLinkByNia = async (manualNia?: string) => {
    if (!user) return;
    const cleanNia = (manualNia ?? niaToLink).trim();
    setIsLinkingMember(true);
    try {
      const matched = await findMatchingMemberForUser({
        uid: user.uid,
        email: user.email,
        nia: cleanNia || undefined,
      });

      if (!matched?.id) {
        showToast(
          cleanNia
            ? `Data anggota dengan NIA "${cleanNia}" tidak ditemukan di database.`
            : 'Tidak ditemukan data anggota yang cocok dengan email akun Anda. Masukkan NIA Anda atau hubungi Admin.',
          'error'
        );
        return;
      }

      const result = await linkUserAndMember({
        uid: user.uid,
        userEmail: user.email,
        userData,
        memberDocId: matched.id,
        memberData: matched,
        isAdminActor: isAdminOrDeveloper(role || userData?.role),
      });

      if (!result.ok) {
        showToast(result.error || 'Gagal menghubungkan akun dengan data anggota.', 'error');
        return;
      }

      setLinkedMemberId(matched.id);
      setMemberData(matched);
      setNiaToLink('');
      showToast(
        `Profil berhasil terhubung dengan Data Anggota (${matched.namaLengkap} · NIA ${matched.nomorIndukAnggota})!`,
        'success'
      );
    } catch (err: any) {
      console.error('Link member error:', err);
      showToast('Gagal menghubungkan data anggota: ' + (err?.message || 'Terjadi kesalahan'), 'error');
    } finally {
      setIsLinkingMember(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);
    try {
      const originSnapshot = resolveUserOrigin(userData, memberData);
      const isUserAdmin = isAdminOrDeveloper(role || userData?.role);
      const allowOriginWrite = isUserAdmin || !originSnapshot.isComplete;

      const orgFields: Record<string, any> = {};
      if (allowOriginWrite) {
        const resolvedAsal = formatAsalPimpinan(
          formData.banom,
          formData.tingkatanPimpinan,
          formData.tingkatanPimpinan === 'PAC' ? formData.wilayahKecamatan : formData.asalPimpinan,
          formData.wilayahKecamatan
        ).slice(0, 160);

        if (isUserAdmin || !userData?.banom) {
          orgFields.banom = formData.banom;
        }
        if (isUserAdmin || !userData?.tingkatanPimpinan) {
          orgFields.tingkatanPimpinan = formData.tingkatanPimpinan;
        }
        if (isUserAdmin || !userData?.asalPimpinan) {
          orgFields.asalPimpinan = resolvedAsal;
        }
        if (isUserAdmin || !userData?.statusPimpinan) {
          orgFields.statusPimpinan = formData.tingkatanPimpinan;
        }
        if (isUserAdmin || !userData?.namaSekolah) {
          orgFields.namaSekolah = resolvedAsal;
        }
      }

      const normalizedPhone = normalizeWhatsAppNumber(formData.phoneNumber) || formData.phoneNumber.trim();
      const updates: Promise<any>[] = [];
      if (formData.displayName !== user.displayName) {
        updates.push(updateProfile(user, { displayName: formData.displayName }));
      }
      updates.push(updateDoc(doc(db, 'users', user.uid), {
        displayName: formData.displayName,
        phoneNumber: normalizedPhone,
        ...orgFields,
        notificationSettings: formData.notificationSettings,
        updatedAt: new Date().toISOString(),
      }));

      // Sync personal biodata back to linked member record if connected
      const targetMemberId = linkedMemberId || userData?.memberId;
      if (targetMemberId && memberData?.userId === user.uid) {
        const parsedMinat = formData.minatBakatText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        updates.push(
          syncUserToLinkedMember({
            uid: user.uid,
            memberId: targetMemberId,
            memberIsEncrypted: memberData?._isEncrypted !== false,
            namaLengkap: formData.displayName,
            noHp: normalizedPhone,
            alamatLengkap: formData.alamatLengkap,
            minatBakat: parsedMinat.length > 0 ? parsedMinat : undefined,
          }).catch((err) => console.warn('Member sync notice:', err))
        );
      }
      
      await Promise.all(updates);
      showToast(
        targetMemberId && memberData?.userId === user.uid
          ? 'Profil pengguna & data anggota terintegrasi berhasil diperbarui'
          : allowOriginWrite
            ? 'Profil & identitas pimpinan berhasil disimpan'
            : 'Profil berhasil diperbarui',
        'success'
      );
    } catch (error) {
      console.error('Profile update failed:', error);
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`, auth);
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setIsUploadingPhoto(true);

    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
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
          console.warn('Profil photo compression fallback:', compErr);
          fileToUpload = file;
        }
      }
      const url = await uploadMedia(fileToUpload, 'profiles', user.uid);
      const absolutePhotoUrl =
        url.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${url}`
          : url;

      await updateDoc(doc(db, 'users', user.uid), {
        photoURL: url,
        updatedAt: new Date().toISOString(),
      });

      const secondaryUpdates: Promise<any>[] = [
        updateProfile(user, { photoURL: absolutePhotoUrl }).catch((err) =>
          console.warn('Auth updateProfile photoURL notice:', err)
        ),
      ];
      const targetMemberId = linkedMemberId || userData?.memberId;
      if (targetMemberId && memberData?.userId === user.uid) {
        secondaryUpdates.push(
          syncUserToLinkedMember({
            uid: user.uid,
            memberId: targetMemberId,
            memberIsEncrypted: memberData?._isEncrypted !== false,
            foto: url,
          }).catch((err) => console.warn('Member photo sync notice:', err))
        );
      }
      await Promise.all(secondaryUpdates);

      setPhotoPreview(url);
      showToast('Foto profil berhasil diperbarui & disinkronkan', 'success');
    } catch (error: any) {
      console.error('Photo upload failed:', error);
      setPhotoPreview(userData?.photoURL || user?.photoURL || null);
      showToast(error?.message || 'Gagal memperbarui foto profil', 'error');
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const resolvedOrigin = resolveUserOrigin(userData, memberData);
  const canEditOrgIdentity = isAdminOrDeveloper(role || userData?.role) || !resolvedOrigin.isComplete;
  const effectiveBanom = toSafeText(resolvedOrigin.banom || formData.banom, 'IPNU');
  const effectiveTingkatan = toSafeText(resolvedOrigin.tingkatanPimpinan, '');
  const dualNia = resolveMemberDualNia(memberData || userData);
  const effectiveNia = toSafeText(
    dualNia.primaryNia || userData?.nomorIndukAnggota || userData?.nia || user?.uid?.slice(0, 10).toUpperCase(),
    'IPNU-MEMBER'
  );
  const effectiveName = toSafeText(
    memberData?.namaLengkap || formData.displayName || userData?.displayName || user?.displayName,
    'Anggota IPNU'
  );
  const effectiveSekolah = toSafeText(
    resolvedOrigin.asalPimpinan || memberData?.namaSekolah || userData?.namaSekolah || userData?.sekolah,
    'PC IPNU IPPNU Kab. Cirebon'
  );
  const effectivePimpinan = effectiveTingkatan
    ? `${effectiveBanom ? `${effectiveBanom} · ` : ''}${effectiveTingkatan}`
    : toSafeText(memberData?.statusPimpinan || userData?.statusPimpinan || userData?.role, 'Anggota');
  const qrIdentityValue = `${effectiveBanom || 'IPNU'}:${effectiveNia}:${effectiveName}`;
  const displayRole = toSafeText(userData?.role, 'user');
  const displayPoinSkill = toSafeText(userData?.poinSkill ?? 0, '0');

  const avatarSrc =
    photoPreview ||
    userData?.photoURL ||
    user?.photoURL ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(effectiveName || 'User')}`;

  return (
    <div className="max-w-5xl mx-auto text-[var(--text-main)]">
      {/* Clean Page Header with Avatar & Quick Identity Summary */}
      <div className="mb-6 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative shrink-0">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20">
              <img
                src={avatarSrc}
                alt={effectiveName}
                className={cn(
                  'w-full h-full rounded-full object-cover border-2 border-[var(--border-main)] transition-opacity',
                  isUploadingPhoto && 'opacity-50'
                )}
              />
              {isUploadingPhoto && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="animate-spin text-emerald-500" size={20} />
                </div>
              )}
            </div>
            <label
              htmlFor="profile-photo"
              title="Ubah foto profil"
              className={cn(
                'absolute -bottom-0.5 -right-0.5 p-1.5 bg-emerald-600 rounded-full cursor-pointer hover:bg-emerald-500 transition-colors shadow-md',
                isUploadingPhoto && 'opacity-50 cursor-not-allowed'
              )}
            >
              <Camera size={13} className="text-white" />
            </label>
            <input
              id="profile-photo"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoUpload}
              disabled={isUploadingPhoto}
            />
          </div>

          <div className="min-w-0 space-y-1">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight truncate">
              {effectiveName}
            </h1>
            <p className="text-xs text-[var(--text-muted)] truncate">
              {toSafeText(formData.email, '-')} · {displayRole} · {displayPoinSkill} Poin
            </p>
            <p className="text-xs text-[var(--text-muted)] truncate">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {effectiveBanom || 'IPNU / IPPNU'}
              </span>
              {' · '}
              <span>{effectiveTingkatan ? getTingkatanLabel(effectiveTingkatan as TingkatanPimpinan) : 'Tingkatan belum diatur'}</span>
              {' · '}
              <span>{effectiveSekolah}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
          <NetworkSyncStatus />
          <PageHeaderToolbar label="Aksi Akun">
            <HeaderIconButton
              icon={<LogOut size={17} />}
              label="Keluar dari Akun"
              tone="rose"
              onClick={() => auth.signOut()}
            />
          </PageHeaderToolbar>
        </div>
      </div>

      {user && !resolvedOrigin.isComplete && (
        <div className="mb-6 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
          <p className="font-bold">Identitas PC / PAC / PK / PR belum lengkap</p>
          <p className="opacity-90 mt-0.5">
            Lengkapi pilihan Banom (IPNU/IPPNU), Tingkatan, dan Asal Wilayah pada formulir profil agar akun Anda terdata jelas.
          </p>
        </div>
      )}

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: KTA Digital, Database Anggota, Aktivitas */}
        {user && (
          <div className="lg:col-span-5 space-y-5">
            {/* KTA Digital & QR Code */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-main)]">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                    <QrCode size={17} className="text-emerald-500" />
                    <span>KTA Digital &amp; QR</span>
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Kartu presensi &amp; identitas anggota (Offline Ready)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQRModal(true)}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Maximize2 size={13} />
                  <span>Perbesar / Unduh</span>
                </button>
              </div>

              <div className="flex justify-center">
                <DigitalMemberCard
                  userId={effectiveNia}
                  userName={effectiveName}
                  userRole={effectivePimpinan}
                  photoURL={user.photoURL}
                  organization={effectiveSekolah}
                  organisasi={effectiveBanom || memberData?.organisasi || 'IPNU'}
                />
              </div>

              <div className="pt-3 border-t border-[var(--border-main)] flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-1">
                  {dualNia.niaCabang && dualNia.niaPusat && dualNia.niaCabang !== dualNia.niaPusat ? (
                    <>
                      <div>
                        <span className="text-[11px] text-[var(--text-muted)] block">
                          NIA Kab. Cirebon (Caruban Core)
                        </span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 truncate block">
                          {dualNia.niaCabang}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[var(--text-muted)] block">
                          NIA Pusat (PP)
                        </span>
                        <span className="font-mono font-bold text-sky-600 dark:text-sky-400 truncate block">
                          {dualNia.niaPusat}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-[11px] text-[var(--text-muted)] block">
                        {dualNia.niaPusat && !dualNia.niaCabang
                          ? 'NIA Pusat (PP)'
                          : 'NIA Kab. Cirebon (Caruban Core)'}
                      </span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 truncate block">
                        {effectiveNia}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(qrIdentityValue);
                    if (ok) {
                      setCopiedCode(true);
                      showToast('Kode presensi berhasil disalin!', 'success');
                      setTimeout(() => setCopiedCode(false), 2000);
                    } else {
                      showToast('Gagal menyalin kode presensi', 'error');
                    }
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  {copiedCode ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                  <span>{copiedCode ? 'Tersalin' : 'Salin Kode'}</span>
                </button>
              </div>
            </div>

            {/* Database Anggota Terintegrasi */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-3.5 shadow-sm">
              {linkedMemberId && memberData ? (
                <>
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-main)]">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                        <Database size={15} className="text-emerald-500 shrink-0" />
                        <span className="truncate">Database Anggota</span>
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Sinkron real-time · ID <span className="font-mono">{linkedMemberId.slice(0, 8)}</span>
                      </p>
                    </div>
                    <Link
                      to={`/anggota?search=${encodeURIComponent(memberData.nomorIndukAnggota || memberData.namaLengkap || '')}`}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <UserCheck size={13} />
                      <span>Lihat Data</span>
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Status Keanggotaan</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {toSafeText(memberData.statusKeanggotaan, 'Aktif')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Jenjang Kaderisasi</span>
                      <span className="font-bold text-amber-600 dark:text-amber-400">
                        {toSafeText(memberData.jenjangKaderisasi, 'Belum Kaderisasi')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Kelas / Tingkat</span>
                      <span className="font-semibold text-[var(--text-main)]">
                        {toSafeText(memberData.kelasTingkat, '-')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Tanggal Lahir</span>
                      <span className="font-semibold text-[var(--text-main)]">
                        {toSafeText(memberData.tanggalLahir, '-')}
                      </span>
                    </div>
                  </div>

                  {memberData.riwayatKaderisasi &&
                    typeof memberData.riwayatKaderisasi === 'object' &&
                    Object.values(memberData.riwayatKaderisasi).some((v: any) => v?.diikuti) && (
                      <div className="pt-3 border-t border-[var(--border-main)] space-y-1.5">
                        <span className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                          <Award size={13} className="text-amber-500" /> Riwayat Kaderisasi
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(memberData.riwayatKaderisasi)
                            .filter(([_, v]: any) => v?.diikuti)
                            .map(([jenjang, detail]: any) => {
                              const detailText = [toSafeText(detail?.waktu, ''), toSafeText(detail?.tempat, '')]
                                .filter(Boolean)
                                .join(', ');
                              return (
                                <span
                                  key={jenjang}
                                  className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] font-semibold"
                                >
                                  {jenjang.toUpperCase()}
                                  {detailText ? ` · ${detailText}` : ''}
                                </span>
                              );
                            })}
                        </div>
                      </div>
                    )}
                </>
              ) : (
                <div className="space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                      <Link2 size={15} className="text-amber-500 shrink-0" />
                      <span>Hubungkan Database Anggota</span>
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                      Hubungkan akun dengan data anggota menggunakan NIA atau email ({user.email}).
                    </p>
                  </div>

                  <div className="relative">
                    <Hash size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={niaToLink}
                      onChange={(e) => setNiaToLink(e.target.value)}
                      placeholder="Masukkan NIA Kab. Cirebon (Caruban Core) atau NIA Pusat"
                      className="w-full h-10 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 text-xs font-mono text-[var(--text-main)] focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isLinkingMember || !niaToLink.trim()}
                      onClick={() => handleLinkByNia(niaToLink)}
                      className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {isLinkingMember ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}
                      <span>Hubungkan NIA</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLinkingMember}
                      onClick={() => handleLinkByNia('')}
                      className="h-9 px-3 rounded-xl bg-[var(--bg-app)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RefreshCw size={13} className={isLinkingMember ? 'animate-spin' : ''} />
                      <span>Cari via Email</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Kalender Aktivitas */}
            <ContributionCalendar userId={user.uid} />
          </div>
        )}

        {/* Right Column: Edit Biodata, Pengaturan & Bantuan */}
        <div className={cn('space-y-5', user ? 'lg:col-span-7' : 'lg:col-span-12')}>
          <form
            onSubmit={handleUpdateProfile}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm"
          >
            <div className="pb-3 border-b border-[var(--border-main)]">
              <h2 className="text-base font-bold text-[var(--text-main)]">Informasi Pribadi &amp; Pengaturan</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Perbarui data diri, preferensi tampilan, dan keamanan akun Anda
              </p>
            </div>

            {/* Biodata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  value={formData.displayName}
                  onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                  className="w-full h-11 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1.5">
                  Nomor Telepon / WhatsApp
                </label>
                <input
                  type="tel"
                  value={formData.phoneNumber}
                  onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                  className="w-full h-11 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]"
                />
              </div>
            </div>

            {linkedMemberId && memberData?.userId === user?.uid && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5 mb-1.5">
                    <MapPin size={12} className="text-emerald-500" />
                    <span>Alamat Domisili</span>
                  </label>
                  <input
                    type="text"
                    value={formData.alamatLengkap}
                    onChange={(e) => setFormData({ ...formData, alamatLengkap: e.target.value })}
                    placeholder="Desa/Kelurahan, Kecamatan"
                    className="w-full h-11 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1.5">
                    Minat &amp; Bakat (pisahkan koma)
                  </label>
                  <input
                    type="text"
                    value={formData.minatBakatText}
                    onChange={(e) => setFormData({ ...formData, minatBakatText: e.target.value })}
                    placeholder="Jurnalistik, Desain Grafis, ..."
                    className="w-full h-11 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]"
                  />
                </div>
              </div>
            )}

            {/* Identitas Pimpinan */}
            <div className="pt-4 border-t border-[var(--border-main)]">
              {canEditOrgIdentity ? (
                <div className="space-y-3">
                  {!isAdminOrDeveloper(role || userData?.role) && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
                      <p className="font-bold">Pengisian Awal Identitas Pimpinan (1x)</p>
                      <p className="opacity-90 mt-0.5">
                        Setelah disimpan, identitas Banom dan Asal Pimpinan dikunci otomatis demi keamanan data.
                      </p>
                    </div>
                  )}
                  <UserOriginSelector
                    variant="profile"
                    banom={formData.banom}
                    onBanomChange={(nextBanom) =>
                      setFormData((prev) => ({ ...prev, banom: nextBanom }))
                    }
                    tingkatan={formData.tingkatanPimpinan}
                    onTingkatanChange={(nextTingkatan) =>
                      setFormData((prev) => ({
                        ...prev,
                        tingkatanPimpinan: nextTingkatan,
                        asalPimpinan: '',
                        wilayahKecamatan: nextTingkatan === 'PC' ? '' : prev.wilayahKecamatan,
                      }))
                    }
                    kecamatan={formData.wilayahKecamatan}
                    onKecamatanChange={(nextKec) =>
                      setFormData((prev) => ({
                        ...prev,
                        wilayahKecamatan: nextKec,
                      }))
                    }
                    detail={formData.asalPimpinan}
                    onDetailChange={(nextDetail) =>
                      setFormData((prev) => ({
                        ...prev,
                        asalPimpinan: nextDetail,
                      }))
                    }
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--text-muted)] inline-flex items-center gap-1.5">
                      <Lock size={13} className="text-emerald-500" />
                      Identitas Pimpinan (Terkunci)
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Terverifikasi
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-2 text-xs">
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Banom</span>
                      <span className="font-bold text-[var(--text-main)]">{effectiveBanom}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Tingkatan</span>
                      <span className="font-bold text-[var(--text-main)]">
                        {effectiveTingkatan ? getTingkatanLabel(effectiveTingkatan) : '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] block">Asal Wilayah</span>
                      <span className="font-bold text-[var(--text-main)] break-words">{effectiveSekolah}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Hubungi Admin bila terdapat mutasi atau perubahan data organisasi.
                  </p>
                </div>
              )}
            </div>

            {/* Clean Hairline Preferences Rows */}
            <div className="pt-4 border-t border-[var(--border-main)] divide-y divide-[var(--border-main)]">
              {/* Notifikasi */}
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[var(--text-main)]">Notifikasi</p>
                  <p className="text-[11px] text-[var(--text-muted)]">Pemberitahuan agenda &amp; sistem</p>
                </div>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-main)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.notificationSettings.email}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          notificationSettings: { ...formData.notificationSettings, email: e.target.checked },
                        })
                      }
                      className="accent-emerald-600 w-4 h-4"
                    />
                    Email
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-main)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.notificationSettings.push}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          notificationSettings: { ...formData.notificationSettings, push: e.target.checked },
                        })
                      }
                      className="accent-emerald-600 w-4 h-4"
                    />
                    Push
                  </label>
                </div>
              </div>

              {/* Tema Tampilan */}
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <p className="text-sm font-bold text-[var(--text-main)]">Tema Tampilan</p>
                  <p className="text-[11px] text-[var(--text-muted)]">Sesuaikan mode layar aplikasi</p>
                </div>
                <div className="inline-flex p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] self-start sm:self-auto">
                  {[
                    { id: 'light', label: 'Terang', icon: Sun },
                    { id: 'dark', label: 'Gelap', icon: Moon },
                    { id: 'system', label: 'Sistem', icon: Monitor },
                  ].map((t) => {
                    const IconComp = t.icon;
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id as any)}
                        className={cn(
                          'px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer',
                          active
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        <IconComp size={13} />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Login Biometrik & Pengenalan Wajah */}
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Fingerprint size={18} className="text-emerald-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text-main)]">Biometrik &amp; Pengenalan Wajah</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {(() => {
                        const prefs = loadLocalBiometricPrefs();
                        const passkeyOn = Boolean(
                          userData?.biometricPasskeyEnabled ||
                            (prefs?.email === (user?.email || '').toLowerCase() && prefs.passkeyEnabled)
                        );
                        const faceOn = Boolean(
                          userData?.biometricFaceEnabled ||
                            (prefs?.email === (user?.email || '').toLowerCase() && prefs.faceEnabled)
                        );
                        if (passkeyOn && faceOn) return 'Sidik Jari / Face ID & Pengenalan Wajah aktif';
                        if (passkeyOn) return 'Sidik Jari / Face ID perangkat aktif';
                        if (faceOn) return 'Pengenalan Wajah aktif';
                        return 'Aktifkan Sidik Jari, Face ID, atau Pengenalan Wajah di Pengaturan';
                      })()}
                    </p>
                  </div>
                </div>
                <Link
                  to="/pengaturan"
                  className={cn(
                    'px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0',
                    userData?.biometricPasskeyEnabled ||
                      userData?.biometricFaceEnabled ||
                      (loadLocalBiometricPrefs()?.email === (user?.email || '').toLowerCase() &&
                        (loadLocalBiometricPrefs()?.passkeyEnabled || loadLocalBiometricPrefs()?.faceEnabled))
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/15'
                      : 'bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[var(--text-main)]'
                  )}
                >
                  {userData?.biometricPasskeyEnabled ||
                  userData?.biometricFaceEnabled ||
                  (loadLocalBiometricPrefs()?.email === (user?.email || '').toLowerCase() &&
                    (loadLocalBiometricPrefs()?.passkeyEnabled || loadLocalBiometricPrefs()?.faceEnabled))
                    ? 'Kelola'
                    : 'Aktifkan'}
                </Link>
              </div>

              {/* Download APK / Pasang PWA */}
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Smartphone size={18} className="text-emerald-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text-main)]">Aplikasi Android / PWA</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Pasang Caruban CORE di perangkat Anda</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPWAInstallOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Download size={13} className="text-emerald-500" />
                  <span>Pasang</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}
              <span>Simpan Perubahan</span>
            </button>
          </form>

          {/* Pusat Bantuan & Informasi */}
          <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-main)] shadow-sm overflow-hidden divide-y divide-[var(--border-main)]">
            <Link
              to="/panduan"
              className="p-4 flex items-center justify-between hover:bg-[var(--bg-app)]/50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <ShieldCheck size={18} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-main)]">Panduan Penggunaan</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Tata cara penggunaan fitur CARUBAN CORE
                  </p>
                </div>
              </div>
              <ChevronRight size={16} className="text-[var(--text-muted)] shrink-0" />
            </Link>

            <Link
              to="/marketplace"
              className="p-4 flex items-center justify-between hover:bg-[var(--bg-app)]/50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <HeartHandshake size={18} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-main)]">Marketplace Pimpinan</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Etalase produk &amp; jasa unit usaha PC, PAC, PK, dan PR
                  </p>
                </div>
              </div>
              <ChevronRight size={16} className="text-[var(--text-muted)] shrink-0" />
            </Link>

            <a
              href="mailto:arsipdepartemenppk@gmail.com?subject=Bantuan%20Aplikasi%20Caruban%20Core"
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 flex items-center justify-between hover:bg-[var(--bg-app)]/50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <LifeBuoy size={18} className="text-blue-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-main)]">Pusat Bantuan &amp; Dukungan</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Layanan kendala teknis aplikasi
                  </p>
                </div>
              </div>
              <ChevronRight size={16} className="text-[var(--text-muted)] shrink-0" />
            </a>

            <div className="p-4">
              <button
                type="button"
                className="flex items-center justify-between w-full cursor-pointer"
                onClick={() => setShowAbout(!showAbout)}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Info size={18} className="text-[var(--text-muted)] shrink-0" />
                  <div className="text-left min-w-0">
                    <p className="text-sm font-bold text-[var(--text-main)]">Tentang Aplikasi</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Informasi rilis resmi Caruban Core</p>
                  </div>
                </div>
                <ChevronRight
                  size={16}
                  className={cn('text-[var(--text-muted)] transition-transform shrink-0', showAbout && 'rotate-90')}
                />
              </button>
              {showAbout && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="mt-4 pt-4 border-t border-[var(--border-main)] space-y-3"
                >
                  <div className="flex items-center gap-3.5">
                    <Logo size={46} variant="mark" className="shrink-0" />
                    <div>
                      <h4 className="font-bold text-base tracking-tight text-[var(--text-main)]">CARUBAN CORE</h4>
                      <p className="text-[11px] text-[var(--text-muted)]">PC IPNU &amp; IPPNU Kabupaten Cirebon</p>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Caruban Core adalah platform digital resmi terpadu untuk Pimpinan Cabang Ikatan Pelajar Nahdlatul Ulama (IPNU) dan Ikatan Pelajar Putri Nahdlatul Ulama (IPPNU) Kabupaten Cirebon masa khidmat 2024–2026.
                  </p>
                </motion.div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Member Fullscreen / High-Res QR Modal */}
      <MemberQRModal
        isOpen={showQRModal}
        onClose={() => setShowQRModal(false)}
        member={{
          namaLengkap: effectiveName,
          nomorIndukAnggota: effectiveNia,
          namaSekolah: effectiveSekolah,
          statusPimpinan: effectivePimpinan,
          organisasi: effectiveBanom || toSafeText(memberData?.organisasi, 'IPNU'),
          foto: user?.photoURL || undefined
        }}
      />

      {/* PWA / APK Install Modal */}
      <PWAInstallModal
        isOpen={isPWAInstallOpen}
        onClose={() => setIsPWAInstallOpen(false)}
      />
    </div>
  );
}
