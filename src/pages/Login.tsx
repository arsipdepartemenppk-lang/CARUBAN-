import React, { useEffect, useRef, useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithCustomToken,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, db } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { collection, doc, getDoc, getDocs, limit, query, setDoc, where } from 'firebase/firestore';
import { useLocation, useNavigate } from 'react-router-dom';
import { Role } from '../types';
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  X,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
  BadgeCheck,
  Hash,
  Phone,
  Loader2,
  BookOpenText,
  LogIn,
  ChevronUp,
  Share2,
  Fingerprint,
  ScanFace,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from '../components/ThemeProvider';
import { useFirebase } from '../components/FirebaseProvider';
import { cn } from '../lib/utils';
import { Logo } from '../components/Logo';
import { LoginFoundersBackdrop } from '../components/LoginFoundersBackdrop';
import { logActivity } from '../utils/activityLogger';
import { decryptData, logSecurityAudit } from '../utils/securityEncryption';
import {
  BanomType,
  TingkatanPimpinan,
  formatAsalPimpinan,
} from '../utils/userOrigin';
import { UserOriginSelector } from '../components/UserOriginSelector';
import { LOGIN_REGISTER_STEPS, MENU_GUIDES, ROLE_GUIDES } from '../data/panduanData';
import { FULL_ADMIN_PERMISSIONS, isPermanentAdminDeveloperEmail } from '../utils/rbac';
import { findMatchingMemberForUser, linkUserAndMember } from '../utils/memberUserSync';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  sendAccountRegistrationNotification,
} from '../utils/adminNotificationService';
import { normalizeWhatsAppNumber } from '../utils/whatsappUtils';
import { safeLocalStorage, safeSessionStorage } from '../utils/safeStorage';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  BIOMETRIC_SETUP_PROMPT_KEY,
  BiometricVerifyResult,
  authenticateBiometricPasskey,
  fetchBiometricStatusForEmail,
  isWebAuthnSupported,
  loadLocalBiometricPrefs,
  markBiometricSessionUnlocked,
} from '../utils/biometricAuth';
import { BiometricFaceModal } from '../components/auth/BiometricFaceModal';

const isOfficialAdmin = (email?: string | null) =>
  isPermanentAdminDeveloperEmail(email);

interface RegisteredMemberMatch {
  memberId: string;
  nomorIndukAnggota: string;
  namaSekolah?: string;
  statusPimpinan?: string;
  matchedName?: string;
  rawData?: Record<string, any>;
}

export default function Login() {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [isAuthBoxOpen, setIsAuthBoxOpen] = useState(false);
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [hasDatabaseRecord, setHasDatabaseRecord] = useState(false);
  const [nia, setNia] = useState('');
  const [banom, setBanom] = useState<BanomType>('IPNU');
  const [tingkatanPimpinan, setTingkatanPimpinan] = useState<TingkatanPimpinan>('PK');
  const [wilayahKecamatan, setWilayahKecamatan] = useState<string>('');
  const [asalPimpinanDetail, setAsalPimpinanDetail] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<React.ReactNode>('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const isExemptAdminOrDev = isOfficialAdmin(email);

  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState<React.ReactNode>('');
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [shareNotice, setShareNotice] = useState<string>('');
  const [biometricLoading, setBiometricLoading] = useState<'passkey' | 'face' | null>(null);
  const [biometricNotice, setBiometricNotice] = useState<string>('');
  const [showFaceVerifyModal, setShowFaceVerifyModal] = useState(false);

  const suppressAutoRedirectRef = useRef(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user: currentUser, loading: authLoading } = useFirebase();
  const redirectTarget =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';

  // Anti-Brute Force Lockout
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    return Number(safeSessionStorage.getItem('caruban_failed_logins') || '0');
  });
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(() => {
    const lockUntil = Number(safeSessionStorage.getItem('caruban_lockout_until') || '0');
    const remaining = Math.ceil((lockUntil - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  });

  useEffect(() => {
    if (!authLoading && currentUser && !suppressAutoRedirectRef.current) {
      navigate(redirectTarget, { replace: true });
    }
  }, [authLoading, currentUser, navigate, redirectTarget]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          safeSessionStorage.removeItem('caruban_lockout_until');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  useEffect(() => {
    const savedEmail = safeLocalStorage.getItem('rememberedEmail');
    if (savedEmail) {
      setEmail(savedEmail);
      setRememberMe(true);
    }
  }, []);

  const validateEmail = (value: string) => {
    return /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/.test(
      value.toLowerCase()
    );
  };

  const getFriendlyErrorMessage = (err: any): React.ReactNode => {
    const code = err?.code || (typeof err === 'string' ? err : '');
    const message = err?.message || '';
    const projectId = firebaseConfig.projectId || 'gen-lang-client-0210904855';
    const currentHost =
      typeof window !== 'undefined' ? window.location.hostname : 'localhost';

    const effectiveCode =
      code ||
      (message.includes('auth/email-already-in-use')
        ? 'auth/email-already-in-use'
        : message.includes('PASSWORD_LOGIN_DISABLED') || message.includes('OPERATION_NOT_ALLOWED')
          ? 'auth/operation-not-allowed'
          : '');

    switch (effectiveCode) {
      case 'auth/invalid-email':
        return 'Format email tidak valid.';
      case 'auth/user-disabled':
        return 'Akun ini telah dinonaktifkan oleh administrator.';
      case 'auth/user-not-found':
        return 'Pengguna dengan email tersebut tidak ditemukan.';
      case 'auth/wrong-password':
        return 'Kata sandi yang dimasukkan salah.';
      case 'auth/invalid-credential':
        return (
          <div className="space-y-2 text-left">
            <p className="leading-relaxed">
              Email atau kata sandi tidak cocok. Jika Anda belum memiliki akun, silakan daftar akun baru atau gunakan fitur lupa kata sandi.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsLogin(false);
                  setError('');
                  if (!fullName && email.toLowerCase().includes('syifaudin')) {
                    setFullName('Ahmad Syifaudin');
                  }
                }}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold text-[11px] transition-colors cursor-pointer whitespace-nowrap"
              >
                Daftar Akun Baru
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(email.trim());
                  setForgotMessage('');
                  setForgotSuccess(false);
                  setShowForgotModal(true);
                }}
                className="px-3 py-1.5 bg-white dark:bg-zinc-800 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:opacity-80 rounded-lg font-semibold text-[11px] transition-colors cursor-pointer whitespace-nowrap"
              >
                Lupa Sandi?
              </button>
            </div>
          </div>
        );
      case 'auth/email-already-in-use':
        return 'Email sudah terdaftar. Silakan masuk menggunakan alamat email dan kata sandi Anda.';
      case 'auth/weak-password':
        return 'Kata sandi terlalu lemah (minimal 6 karakter).';
      case 'auth/unauthorized-domain':
        return (
          <span>
            Domain saat ini belum diizinkan pada Firebase Authentication. Tambahkan{' '}
            <code className="bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 break-all text-[11px] font-mono">
              {currentHost}
            </code>{' '}
            ke daftar Authorized Domains proyek <strong>{projectId}</strong>.
          </span>
        );
      case 'auth/network-request-failed':
        return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.';
      case 'auth/too-many-requests':
        return 'Terlalu banyak percobaan masuk yang gagal. Silakan coba lagi beberapa saat lagi.';
      case 'auth/operation-not-allowed':
        return (
          <span className="block space-y-1.5">
            <span className="block">
              Login <strong>Email/Kata Sandi</strong> belum diaktifkan pada Firebase Console untuk proyek{' '}
              <strong className="font-mono">{projectId}</strong>.
            </span>
            <span className="block text-[11px]">
              Silakan aktifkan penyedia <strong>Email/Password</strong> di{' '}
              <a
                href={`https://console.firebase.google.com/project/${projectId}/authentication/providers`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold"
              >
                Firebase Console &gt; Authentication &gt; Sign-in method
              </a>
              .
            </span>
          </span>
        );
      case 'auth/configuration-not-found':
      case 'auth/invalid-api-key':
      case 'auth/app-not-authorized':
        return (
          <span>
            Konfigurasi Firebase Authentication untuk proyek <strong>{projectId}</strong> belum lengkap atau API Key belum terotorisasi. Periksa pengaturan di Firebase Console.
          </span>
        );
      case 'auth/web-storage-unsupported':
        return 'Browser memblokir penyimpanan sesi (cookie/storage pihak ketiga). Izinkan cookie atau buka aplikasi di tab baru untuk masuk.';
      case 'auth/admin-restricted-operation':
        return 'Operasi ini dibatasi oleh pengaturan administrator di Firebase Console.';
      case 'auth/account-exists-with-different-credential':
        return 'Email ini sudah terdaftar menggunakan metode masuk lain. Gunakan metode masuk awal Anda.';
      case 'auth/internal-error':
        return 'Terjadi kendala koneksi ke layanan autentikasi Firebase. Silakan coba lagi beberapa saat lagi.';
      default:
        if (message.includes('auth/invalid-credential')) {
          return 'Email atau kata sandi salah. Periksa kembali data masuk Anda.';
        }
        if (message.includes('CONFIGURATION_NOT_FOUND') || message.includes('PASSWORD_LOGIN_DISABLED')) {
          return 'Metode login Email/Password belum diaktifkan di Firebase Console.';
        }
        return 'Terjadi kesalahan saat masuk. Silakan periksa koneksi dan coba kembali.';
    }
  };

  const syncUserProfile = async (
    user: FirebaseUser,
    fallbackName?: string,
    memberMatch?: RegisteredMemberMatch | null,
    cleanPhone?: string,
    orgProfile?: {
      banom: BanomType;
      tingkatanPimpinan: TingkatanPimpinan;
      asalPimpinan: string;
    }
  ): Promise<{ banom?: string; tingkatanPimpinan?: string; asalPimpinan?: string; memberId?: string }> => {
    const adminMatch = isOfficialAdmin(user.email);
    const safeAsal = orgProfile?.asalPimpinan ? orgProfile.asalPimpinan.slice(0, 160) : '';
    try {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        const assignedRole: Role = adminMatch ? 'admin' : memberMatch ? 'Anggota' : 'user';
        await setDoc(userRef, {
          uid: user.uid,
          email: user.email,
          displayName:
            fallbackName ||
            memberMatch?.matchedName ||
            user.displayName ||
            (adminMatch ? 'Admin & Developer Tetap' : 'Pengguna'),
          photoURL: user.photoURL || null,
          role: assignedRole,
          ...(adminMatch
            ? {
                isPermanentAdminDeveloper: true,
                isAdminSpecial: true,
                permissions: FULL_ADMIN_PERMISSIONS,
              }
            : {}),
          poinSkill: adminMatch ? 100 : 0,
          createdAt: new Date().toISOString(),
          lastLogin: new Date().toISOString(),
          notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
          ...(cleanPhone ? { phoneNumber: normalizeWhatsAppNumber(cleanPhone) || cleanPhone } : {}),
          ...(orgProfile
            ? {
                banom: orgProfile.banom,
                tingkatanPimpinan: orgProfile.tingkatanPimpinan,
                asalPimpinan: safeAsal,
                statusPimpinan: memberMatch?.statusPimpinan || orgProfile.tingkatanPimpinan,
                namaSekolah: memberMatch?.namaSekolah || safeAsal,
              }
            : {}),
          ...(memberMatch
            ? {
                nomorIndukAnggota: memberMatch.nomorIndukAnggota,
                memberId: memberMatch.memberId,
                linkedAt: new Date().toISOString(),
                ...(memberMatch.namaSekolah ? { namaSekolah: memberMatch.namaSekolah } : {}),
                ...(memberMatch.statusPimpinan
                  ? { statusPimpinan: memberMatch.statusPimpinan }
                  : {}),
              }
            : {}),
        });
        return orgProfile
          ? {
              banom: orgProfile.banom,
              tingkatanPimpinan: orgProfile.tingkatanPimpinan,
              asalPimpinan: safeAsal,
              ...(memberMatch ? { memberId: memberMatch.memberId } : {}),
            }
          : { ...(memberMatch ? { memberId: memberMatch.memberId } : {}) };
      } else {
        const existing = snap.data() || {};
        await setDoc(
          userRef,
          {
            email: user.email,
            displayName:
              user.displayName || fallbackName || existing.displayName || 'Pengguna',
            photoURL: user.photoURL || existing.photoURL || null,
            lastLogin: new Date().toISOString(),
            ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
            ...(adminMatch
              ? {
                  role: existing.role === 'developer' ? 'developer' : 'admin',
                  isPermanentAdminDeveloper: true,
                  isAdminSpecial: true,
                  permissions: FULL_ADMIN_PERMISSIONS,
                }
              : {}),
            ...(orgProfile && (!existing.banom || !existing.tingkatanPimpinan)
              ? {
                  banom: existing.banom || orgProfile.banom,
                  tingkatanPimpinan: existing.tingkatanPimpinan || orgProfile.tingkatanPimpinan,
                  asalPimpinan: existing.asalPimpinan || safeAsal,
                  statusPimpinan:
                    existing.statusPimpinan || memberMatch?.statusPimpinan || orgProfile.tingkatanPimpinan,
                  namaSekolah:
                    existing.namaSekolah || memberMatch?.namaSekolah || safeAsal,
                }
              : {}),
            ...(memberMatch && !adminMatch
              ? {
                  nomorIndukAnggota: memberMatch.nomorIndukAnggota,
                  memberId: memberMatch.memberId,
                  linkedAt: existing.linkedAt || new Date().toISOString(),
                  ...(memberMatch.namaSekolah ? { namaSekolah: memberMatch.namaSekolah } : {}),
                  ...(memberMatch.statusPimpinan
                    ? { statusPimpinan: memberMatch.statusPimpinan }
                    : {}),
                }
              : {}),
          },
          { merge: true }
        );
        return {
          banom: existing.banom || orgProfile?.banom,
          tingkatanPimpinan: existing.tingkatanPimpinan || existing.statusPimpinan || orgProfile?.tingkatanPimpinan,
          asalPimpinan: existing.asalPimpinan || existing.namaSekolah || safeAsal,
          memberId: existing.memberId || memberMatch?.memberId,
        };
      }
    } catch (syncErr) {
      console.warn('Non-blocking user profile sync error:', syncErr);
      return {};
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (lockoutSeconds > 0) {
      setError(`Akses dibatasi sementara demi keamanan. Silakan tunggu ${lockoutSeconds} detik.`);
      return;
    }

    const cleanEmail = email.trim();
    const cleanName = fullName.trim();
    const cleanPhone = phoneNumber.replace(/[\s\-()]/g, '').trim();
    const cleanNia = nia.trim();
    const requiresNiaVerification = !isLogin && !isOfficialAdmin(cleanEmail) && hasDatabaseRecord;

    if (!cleanEmail || !password) {
      setError('Email dan kata sandi wajib diisi.');
      return;
    }
    if (!validateEmail(cleanEmail)) {
      setError('Format email tidak valid.');
      return;
    }
    if (!isLogin && !cleanName) {
      setError('Nama lengkap harus diisi.');
      return;
    }
    if (!isLogin) {
      if (!cleanPhone) {
        setError('Nomor telepon atau WhatsApp wajib diisi.');
        return;
      }
      if (!/^\+?[0-9]{9,15}$/.test(cleanPhone)) {
        setError('Format nomor telepon / WhatsApp tidak valid (9-15 digit angka).');
        return;
      }
      if (tingkatanPimpinan === 'PAC' && (!wilayahKecamatan.trim() || wilayahKecamatan === 'SEMUA')) {
        setError('Pilih kecamatan asal PAC Anda.');
        return;
      }
      if (tingkatanPimpinan === 'PK' && !asalPimpinanDetail.trim()) {
        setError('Pilih atau isi nama sekolah / madrasah / pesantren asal PK Anda.');
        return;
      }
      if (
        tingkatanPimpinan === 'PR' &&
        (!wilayahKecamatan.trim() || wilayahKecamatan === 'SEMUA' || !asalPimpinanDetail.trim())
      ) {
        setError('Pilih kecamatan dan desa / kelurahan asal PR Anda.');
        return;
      }
    }
    if (requiresNiaVerification) {
      if (!cleanNia) {
        setError('Nomor Induk Anggota (NIA) wajib diisi.');
        return;
      }
      if (!/^[0-9.]+$/.test(cleanNia) || cleanNia.length < 6) {
        setError('Format NIA tidak valid.');
        return;
      }
    }
    if (isLogin && password.length < 6) {
      setError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (!isLogin) {
      if (password.length < 8) {
        setError('Kata sandi minimal 8 karakter.');
        return;
      }
      const hasUpperCase = /[A-Z]/.test(password);
      const hasNumber = /[0-9]/.test(password);
      const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
      if (!hasUpperCase || !hasNumber || !hasSpecialChar) {
        setError('Kata sandi harus mengandung minimal 1 huruf besar, 1 angka, dan 1 karakter khusus.');
        return;
      }
    }

    setLoading(true);
    suppressAutoRedirectRef.current = true;
    try {
      if (isLogin) {
        const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, password);

        setFailedAttempts(0);
        safeSessionStorage.removeItem('caruban_failed_logins');
        safeSessionStorage.removeItem('caruban_lockout_until');

        const syncedOrigin = await syncUserProfile(userCredential.user);

        if (!syncedOrigin.memberId) {
          findMatchingMemberForUser({
            uid: userCredential.user.uid,
            email: userCredential.user.email,
          })
            .then((matched) => {
              if (matched?.id && (!matched.userId || matched.userId === userCredential.user.uid)) {
                return linkUserAndMember({
                  uid: userCredential.user.uid,
                  userEmail: userCredential.user.email,
                  memberDocId: matched.id,
                  memberData: matched,
                  isAdminActor: isOfficialAdmin(userCredential.user.email),
                });
              }
            })
            .catch(() => {});
        }

        logActivity(userCredential.user.uid, userCredential.user.email, 'LOGIN', 'Auth').catch(() => {});
        logSecurityAudit({
          action: 'LOGIN_SUCCESS',
          module: 'AUTH_SECURITY',
          status: 'SUCCESS',
          userEmail: userCredential.user.email,
          userId: userCredential.user.uid,
          reason: syncedOrigin.banom || syncedOrigin.tingkatanPimpinan
            ? `Pengguna (${[syncedOrigin.banom, syncedOrigin.tingkatanPimpinan, syncedOrigin.asalPimpinan].filter(Boolean).join(' · ')}) berhasil login.`
            : 'Pengguna berhasil login melalui otentikasi email & kata sandi.',
          metadata: {
            severity: 'LOW',
            ...(syncedOrigin.banom ? { banom: syncedOrigin.banom } : {}),
            ...(syncedOrigin.tingkatanPimpinan ? { tingkatanPimpinan: syncedOrigin.tingkatanPimpinan } : {}),
            ...(syncedOrigin.asalPimpinan ? { asalPimpinan: syncedOrigin.asalPimpinan } : {}),
          },
        }).catch(() => {});
      } else {
        const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const user = userCredential.user;
        let memberMatch: RegisteredMemberMatch | null = null;

        if (requiresNiaVerification) {
          try {
            let matchedDoc: any = null;
            for (const niaField of ['nomorIndukAnggota', 'niaCabang', 'niaPusat'] as const) {
              const memberQuery = query(
                collection(db, 'members'),
                where(niaField, '==', cleanNia),
                limit(1)
              );
              const memberSnap = await getDocs(memberQuery);
              if (!memberSnap.empty) {
                matchedDoc = memberSnap.docs[0];
                break;
              }
            }

            if (!matchedDoc) {
              await user.delete().catch(async () => {
                await signOut(auth).catch(() => {});
              });
              suppressAutoRedirectRef.current = false;
              setError(
                'NIA tidak ditemukan di database anggota. Periksa kembali NIA Kab. Cirebon (Caruban Core) atau NIA Pusat Anda, atau hapus centang jika Anda belum mengisi database.'
              );
              return;
            }

            const rawMember = matchedDoc.data();
            if (rawMember.userId && rawMember.userId !== user.uid) {
              await user.delete().catch(async () => {
                await signOut(auth).catch(() => {});
              });
              suppressAutoRedirectRef.current = false;
              setError(
                'NIA ini sudah terhubung dengan akun pengguna lain. Silakan masuk dengan akun tersebut atau hubungi Admin.'
              );
              return;
            }
            const decryptedName =
              rawMember._isEncrypted && rawMember.namaLengkap
                ? String(decryptData(rawMember.namaLengkap) || '')
                : String(rawMember.namaLengkap || '');

            memberMatch = {
              memberId: matchedDoc.id,
              nomorIndukAnggota: String(
                rawMember.nomorIndukAnggota || rawMember.niaCabang || rawMember.niaPusat || cleanNia
              ).trim(),
              namaSekolah: rawMember.namaSekolah ? String(rawMember.namaSekolah) : undefined,
              statusPimpinan: rawMember.statusPimpinan
                ? String(rawMember.statusPimpinan)
                : 'Anggota',
              matchedName: decryptedName || undefined,
              rawData: rawMember,
            };
          } catch (lookupErr) {
            await user.delete().catch(async () => {
              await signOut(auth).catch(() => {});
            });
            throw lookupErr;
          }
        }

        const computedAsalPimpinan = formatAsalPimpinan(
          banom,
          tingkatanPimpinan,
          tingkatanPimpinan === 'PAC' ? wilayahKecamatan : asalPimpinanDetail,
          wilayahKecamatan
        );

        await updateProfile(user, { displayName: cleanName });
        await syncUserProfile(user, cleanName, memberMatch, cleanPhone, {
          banom,
          tingkatanPimpinan,
          asalPimpinan: computedAsalPimpinan,
        });

        if (memberMatch) {
          await linkUserAndMember({
            uid: user.uid,
            userEmail: user.email,
            userData: {
              memberId: memberMatch.memberId,
              nomorIndukAnggota: memberMatch.nomorIndukAnggota,
              banom,
              tingkatanPimpinan,
              asalPimpinan: computedAsalPimpinan,
              email: user.email,
            },
            memberDocId: memberMatch.memberId,
            memberData: memberMatch.rawData || { nomorIndukAnggota: memberMatch.nomorIndukAnggota },
            isAdminActor: isOfficialAdmin(cleanEmail),
          }).catch(() => {});
        } else {
          findMatchingMemberForUser({ uid: user.uid, email: user.email })
            .then((matched) => {
              if (matched?.id && !matched.userId) {
                return linkUserAndMember({
                  uid: user.uid,
                  userEmail: user.email,
                  memberDocId: matched.id,
                  memberData: matched,
                  isAdminActor: isOfficialAdmin(cleanEmail),
                });
              }
            })
            .catch(() => {});
        }

        const assignedRole: Role = isOfficialAdmin(cleanEmail)
          ? 'admin'
          : memberMatch
            ? 'Anggota'
            : 'user';
        logActivity(user.uid, user.email, 'REGISTER', 'Auth').catch(() => {});
        logSecurityAudit({
          action: 'ACCOUNT_REGISTER',
          module: 'AUTH_SECURITY',
          status: 'SUCCESS',
          userEmail: user.email,
          userId: user.uid,
          reason: memberMatch
            ? `Akun baru (${banom} · ${computedAsalPimpinan}) terdaftar dengan peran '${assignedRole}' dan tertaut ke NIA ${memberMatch.nomorIndukAnggota}.`
            : `Akun baru (${banom} · ${computedAsalPimpinan}) terdaftar dengan peran '${assignedRole}'.`,
          metadata: {
            severity: 'LOW',
            banom,
            tingkatanPimpinan,
            asalPimpinan: computedAsalPimpinan,
            ...(memberMatch ? { nomorIndukAnggota: memberMatch.nomorIndukAnggota } : {}),
          },
        }).catch(() => {});

        sendAccountRegistrationNotification({
          uid: user.uid,
          displayName: cleanName,
          email: cleanEmail,
          phoneNumber: normalizeWhatsAppNumber(cleanPhone) || cleanPhone,
          banom,
          tingkatanPimpinan,
          asalPimpinan: computedAsalPimpinan,
          assignedRole,
          matchedNia: memberMatch?.nomorIndukAnggota,
        }).catch(() => {});
      }

      if (!isLogin) {
        safeSessionStorage.setItem(BIOMETRIC_SETUP_PROMPT_KEY, '1');
      }
      markBiometricSessionUnlocked(true);

      if (rememberMe) {
        safeLocalStorage.setItem('rememberedEmail', cleanEmail);
      } else {
        safeLocalStorage.removeItem('rememberedEmail');
      }
      safeLocalStorage.removeItem(`_secret_p_${btoa(cleanEmail)}`);

      suppressAutoRedirectRef.current = false;
      navigate(redirectTarget, { replace: true });
    } catch (err: any) {
      suppressAutoRedirectRef.current = false;

      if (
        err?.code !== 'auth/invalid-credential' &&
        err?.code !== 'auth/user-not-found' &&
        err?.code !== 'auth/wrong-password'
      ) {
        console.warn('Auth notice:', err?.code || err);
      }

      if (
        isLogin &&
        (err?.code === 'auth/invalid-credential' ||
          err?.code === 'auth/wrong-password' ||
          err?.code === 'auth/user-not-found')
      ) {
        const newCount = failedAttempts + 1;
        setFailedAttempts(newCount);
        safeSessionStorage.setItem('caruban_failed_logins', String(newCount));

        if (newCount >= 5) {
          const duration = newCount >= 10 ? 300 : 60;
          setLockoutSeconds(duration);
          safeSessionStorage.setItem('caruban_lockout_until', String(Date.now() + duration * 1000));

          logSecurityAudit({
            action: 'BRUTE_FORCE_ATTACK_DETECTED',
            module: 'AUTH_SECURITY',
            status: 'BLOCKED',
            userEmail: cleanEmail || 'unknown',
            reason: `Terdeteksi ${newCount}x percobaan login gagal berturut-turut. Akses ditahan ${duration} detik.`,
            metadata: { severity: 'CRITICAL', duration, failedCount: newCount },
          }).catch(() => {});
        } else {
          logSecurityAudit({
            action: 'FAILED_LOGIN_ATTEMPT',
            module: 'AUTH_SECURITY',
            status: 'FAILED',
            userEmail: cleanEmail || 'unknown',
            reason: `Gagal otentikasi login (percobaan ke-${newCount}).`,
            metadata: { severity: 'MEDIUM', failedCount: newCount },
          }).catch(() => {});
        }
      }

      setError(getFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = forgotEmail.trim();
    if (!target || !validateEmail(target)) {
      setForgotMessage('Masukkan email yang valid.');
      setForgotSuccess(false);
      return;
    }
    setForgotLoading(true);
    setForgotMessage('');
    setForgotSuccess(false);
    try {
      await sendPasswordResetEmail(auth, target);
      setForgotMessage('Email reset kata sandi telah dikirim! Periksa kotak masuk atau folder spam Anda.');
      setForgotSuccess(true);
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotMessage('');
        setForgotSuccess(false);
      }, 3000);
    } catch (err: any) {
      setForgotMessage(getFriendlyErrorMessage(err));
      setForgotSuccess(false);
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen supports-[min-height:100dvh]:min-h-dvh flex flex-col items-center justify-center px-4 py-12 sm:p-6 overflow-x-hidden transition-colors duration-300 bg-[var(--bg-app)] text-slate-900 dark:text-[var(--text-main)]">
      <LoginFoundersBackdrop isDark={isDark} />

      <div className="fixed top-4 right-4 sm:top-6 sm:right-6 z-40">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          className="p-2.5 rounded-xl border transition-all active:scale-95 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-200 hover:text-emerald-700 dark:hover:text-[var(--accent-primary)] shadow-lg shadow-slate-900/15 dark:shadow-black/40 cursor-pointer"
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <div className="w-full max-w-md relative z-10 py-4 sm:py-6">
        <div className="text-center mb-4">
          <div className="flex flex-col items-center justify-center">
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.25 }}
              className="relative flex items-center justify-center px-4 py-1"
            >
              <Logo
                size={210}
                variant="full"
                className="relative z-10"
              />
            </motion.div>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {!isAuthBoxOpen ? (
            <motion.div
              key="collapsed-auth-box"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-2.5"
            >
              <button
                type="button"
                onClick={() => setIsAuthBoxOpen(true)}
                className="w-full max-w-[260px] py-3.5 px-6 rounded-2xl border backdrop-blur-md transition-all bg-white/80 hover:bg-white/95 dark:bg-zinc-950/70 dark:hover:bg-zinc-900/85 border-white/60 dark:border-white/15 text-slate-900 dark:text-zinc-50 font-bold text-sm tracking-wide shadow-[0_16px_40px_-10px_rgba(15,23,42,0.28)] dark:shadow-2xl flex items-center justify-center gap-2 active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <LogIn size={17} className="text-emerald-600 dark:text-[var(--accent-primary)]" />
                <span>Masuk ke Portal</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const shareUrl = `${window.location.origin}/login`;
                  const shareTitle = 'Caruban Core — PC IPNU IPPNU Kabupaten Cirebon';
                  const shareText =
                    'Portal manajemen organisasi digital PC IPNU–IPPNU Kabupaten Cirebon (Data Kader & NIA, Ruang Kerja SP, Persuratan & TOR/RAB, Agenda QR, dan Akreditasi CORE PK).';
                  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                    try {
                      await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
                      return;
                    } catch {
                      // Fall through to clipboard copy if share sheet dismissed/unsupported
                    }
                  }
                  const copied = await copyToClipboard(`${shareTitle}\n${shareText}\n${shareUrl}`);
                  setShareNotice(
                    copied
                      ? 'Tautan dan keterangan aplikasi disalin ke clipboard.'
                      : 'Salin tautan dari bilah alamat browser untuk membagikan aplikasi.'
                  );
                  setTimeout(() => setShareNotice(''), 3500);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-white/55 dark:border-white/15 bg-white/60 hover:bg-white/85 dark:bg-zinc-950/55 dark:hover:bg-zinc-900/75 backdrop-blur-md text-[11px] font-semibold text-slate-700 dark:text-zinc-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Share2 size={13} className="text-emerald-600 dark:text-[var(--accent-primary)]" />
                <span>Bagikan Tautan Aplikasi</span>
              </button>
              {shareNotice && (
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-white/80 dark:bg-zinc-950/70 px-3 py-1 rounded-lg border border-emerald-500/25">
                  {shareNotice}
                </p>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="expanded-auth-box"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.22 }}
              className="border p-6 sm:p-8 rounded-3xl backdrop-blur-md transition-colors bg-white/25 dark:bg-zinc-950/30 border-white/45 dark:border-white/15 text-slate-900 dark:text-zinc-50 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.32),0_8px_24px_-6px_rgba(15,23,42,0.18)] dark:shadow-2xl"
            >
              <div className="flex items-center gap-2 mb-5">
                <div className="flex-1 flex p-1 rounded-xl transition-colors bg-white/40 dark:bg-zinc-950/45 border border-white/50 dark:border-zinc-700/50 shadow-inner">
                  <button
                    type="button"
                    onClick={() => {
                      setIsLogin(true);
                      setError('');
                    }}
                    className={cn(
                      'flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer whitespace-nowrap',
                      isLogin
                        ? 'bg-white/90 dark:bg-zinc-800/90 text-slate-900 dark:text-zinc-50 shadow-md shadow-slate-900/12'
                        : 'text-slate-800 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-zinc-100'
                    )}
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsLogin(false);
                      setError('');
                    }}
                    className={cn(
                      'flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer whitespace-nowrap',
                      !isLogin
                        ? 'bg-white/90 dark:bg-zinc-800/90 text-slate-900 dark:text-zinc-50 shadow-md shadow-slate-900/12'
                        : 'text-slate-800 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-zinc-100'
                    )}
                  >
                    Daftar
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAuthBoxOpen(false)}
                  aria-label="Lipat kotak masuk"
                  title="Lipat kotak masuk"
                  className="p-2.5 rounded-xl border transition-colors bg-white/45 hover:bg-white/75 dark:bg-zinc-950/45 dark:hover:bg-zinc-800/75 border-white/50 dark:border-zinc-700/50 text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white cursor-pointer shrink-0"
                >
                  <ChevronUp size={16} />
                </button>
              </div>

          {lockoutSeconds > 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-900 dark:text-rose-300 flex items-start gap-3 text-xs mb-4"
            >
              <ShieldAlert size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="text-left space-y-1">
                <p className="font-bold">Akses Masuk Dikunci Sementara</p>
                <p className="text-[11px] leading-relaxed">
                  Terdeteksi percobaan masuk berulang. Tunggu{' '}
                  <strong className="tabular-nums">{lockoutSeconds} detik</strong> sebelum mencoba lagi.
                </p>
              </div>
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <AnimatePresence initial={false}>
              {!isLogin && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden space-y-3.5"
                >
                  <div className="relative">
                    <User
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-zinc-400 pointer-events-none"
                      size={18}
                    />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nama Lengkap"
                      autoComplete="name"
                      className="w-full border rounded-xl py-3.5 pl-11 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-white/75 dark:bg-zinc-950/55 border-white/60 dark:border-zinc-700/70 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400 shadow-sm shadow-slate-900/5"
                    />
                  </div>

                  <div className="relative">
                    <Phone
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-zinc-400 pointer-events-none"
                      size={18}
                    />
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="No. Telepon / WhatsApp (cth: 081234567890)"
                      autoComplete="tel"
                      className="w-full border rounded-xl py-3.5 pl-11 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-white/75 dark:bg-zinc-950/55 border-white/60 dark:border-zinc-700/70 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400 shadow-sm shadow-slate-900/5"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="relative">
              <Mail
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-zinc-400 pointer-events-none"
                size={18}
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Alamat Email"
                autoComplete="email"
                className="w-full border rounded-xl py-3.5 pl-11 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-white/75 dark:bg-zinc-950/55 border-white/60 dark:border-zinc-700/70 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400 shadow-sm shadow-slate-900/5"
              />
            </div>

            <div className="relative">
              <Lock
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-zinc-400 pointer-events-none"
                size={18}
              />
              <input
                ref={passwordInputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kata Sandi"
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                className="w-full border rounded-xl py-3.5 pl-11 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-white/75 dark:bg-zinc-950/55 border-white/60 dark:border-zinc-700/70 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400 shadow-sm shadow-slate-900/5"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-[var(--accent-primary)] p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {!isLogin && (
              <div className="space-y-3">
                <UserOriginSelector
                  variant="login"
                  banom={banom}
                  onBanomChange={(nextBanom) => {
                    setBanom(nextBanom);
                    setError('');
                  }}
                  tingkatan={tingkatanPimpinan}
                  onTingkatanChange={(nextTingkatan) => {
                    setTingkatanPimpinan(nextTingkatan);
                    setError('');
                  }}
                  kecamatan={wilayahKecamatan}
                  onKecamatanChange={(nextKec) => {
                    setWilayahKecamatan(nextKec);
                    setError('');
                  }}
                  detail={asalPimpinanDetail}
                  onDetailChange={(nextDetail) => {
                    setAsalPimpinanDetail(nextDetail);
                    setError('');
                  }}
                />

                <div className="px-3.5 py-2.5 bg-white/60 dark:bg-zinc-950/45 rounded-xl border border-white/55 dark:border-zinc-700/50 shadow-sm shadow-slate-900/5">
                  <p className="text-[11px] text-slate-800 dark:text-zinc-300 leading-relaxed">
                    <span className="font-semibold text-emerald-700 dark:text-[var(--accent-primary)] mr-1">Syarat sandi:</span>
                    Minimal 8 karakter, 1 huruf besar, 1 angka, dan 1 karakter khusus.
                  </p>
                </div>

                {!isExemptAdminOrDev && (
                  <div className="p-3.5 rounded-xl bg-white/60 dark:bg-zinc-950/45 border border-white/55 dark:border-zinc-700/50 space-y-2.5 shadow-sm shadow-slate-900/5">
                    <label className="flex items-center gap-2.5 cursor-pointer group select-none">
                      <div className="relative shrink-0">
                        <input
                          type="checkbox"
                          checked={hasDatabaseRecord}
                          onChange={(e) => {
                            setHasDatabaseRecord(e.target.checked);
                            setError('');
                          }}
                          className="sr-only"
                        />
                        <div
                          className={cn(
                            'w-4 h-4 rounded border transition-all flex items-center justify-center',
                            hasDatabaseRecord
                              ? 'bg-emerald-600 dark:bg-[var(--accent-primary)] border-emerald-600 dark:border-[var(--accent-primary)]'
                              : 'bg-white dark:bg-zinc-900/70 border-slate-400 dark:border-zinc-600/70 group-hover:border-emerald-600 dark:group-hover:border-[var(--accent-primary)]'
                          )}
                        >
                          {hasDatabaseRecord && <CheckCircle2 size={12} className="text-white" />}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <BadgeCheck size={14} className="text-emerald-700 dark:text-[var(--accent-primary)] shrink-0" />
                        Sudah mengisi database anggota
                      </span>
                    </label>

                    <AnimatePresence initial={false}>
                      {hasDatabaseRecord && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden"
                        >
                          <div className="relative pt-1">
                            <Hash
                              className="absolute left-3.5 top-1/2 -translate-y-1/2 mt-0.5 text-slate-700 dark:text-zinc-400 pointer-events-none"
                              size={17}
                            />
                            <input
                              type="text"
                              value={nia}
                              onChange={(e) => setNia(e.target.value)}
                              placeholder="NIA Kab. Cirebon (Caruban Core) / NIA Pusat"
                              inputMode="decimal"
                              className="w-full border rounded-xl py-3 pl-10 pr-4 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-white/85 dark:bg-zinc-950/60 border-white/70 dark:border-zinc-700/80 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400 shadow-sm shadow-slate-900/5"
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between px-1 pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer group">
                <div className="relative">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="sr-only"
                  />
                  <div
                    className={cn(
                      'w-4 h-4 rounded border transition-all flex items-center justify-center',
                      rememberMe
                        ? 'bg-emerald-600 dark:bg-[var(--accent-primary)] border-emerald-600 dark:border-[var(--accent-primary)]'
                        : 'bg-white dark:bg-[var(--bg-card)] border-slate-400 dark:border-[var(--border-main)] group-hover:border-emerald-600 dark:group-hover:border-[var(--accent-primary)]'
                    )}
                  >
                    {rememberMe && <CheckCircle2 size={12} className="text-white" />}
                  </div>
                </div>
                <span className="text-xs text-slate-900 dark:text-zinc-300 font-medium">Ingat Saya</span>
              </label>

              {isLogin && (
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email.trim());
                    setForgotMessage('');
                    setForgotSuccess(false);
                    setShowForgotModal(true);
                  }}
                  className="text-xs text-emerald-700 dark:text-[var(--accent-primary)] hover:underline font-semibold cursor-pointer"
                >
                  Lupa Kata Sandi?
                </button>
              )}
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5 text-rose-800 dark:text-rose-300 text-xs font-medium text-left bg-rose-50/95 dark:bg-rose-950/40 p-3.5 rounded-xl border border-rose-300 dark:border-rose-900/50 shadow-sm"
              >
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div className="flex-1 leading-relaxed">{error}</div>
              </motion.div>
            )}

            {biometricNotice && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5 text-emerald-800 dark:text-emerald-300 text-xs font-medium text-left bg-emerald-50/95 dark:bg-emerald-950/40 p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900/50 shadow-sm"
              >
                <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="flex-1 leading-relaxed">{biometricNotice}</div>
              </motion.div>
            )}

            <button
              type="submit"
              disabled={loading || lockoutSeconds > 0 || biometricLoading !== null}
              className="w-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[var(--accent-primary)] dark:hover:opacity-90 text-white py-3.5 rounded-2xl font-bold text-sm tracking-wide shadow-lg shadow-emerald-950/25 active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              <span>{loading ? 'Memproses...' : isLogin ? 'Masuk Sekarang' : 'Daftar Akun'}</span>
            </button>

            {isLogin && (
              <div className="pt-1 space-y-2">
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-400">
                  <span className="h-px flex-1 bg-slate-900/10 dark:bg-white/10" />
                  <span>Atau Masuk Cepat</span>
                  <span className="h-px flex-1 bg-slate-900/10 dark:bg-white/10" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={loading || lockoutSeconds > 0 || biometricLoading !== null}
                    onClick={async () => {
                      const targetEmail = (email.trim() || loadLocalBiometricPrefs()?.email || '').toLowerCase();
                      setError('');
                      setBiometricNotice('');
                      if (!targetEmail || !targetEmail.includes('@')) {
                        setError('Masukkan alamat email akun yang sudah terdaftar terlebih dahulu untuk login Sidik Jari / Face ID.');
                        return;
                      }
                      if (!isWebAuthnSupported()) {
                        setError('Perangkat/browser ini belum mendukung WebAuthn. Gunakan Pengenalan Wajah atau kata sandi.');
                        return;
                      }
                      setEmail(targetEmail);
                      setBiometricLoading('passkey');
                      try {
                        const status = await fetchBiometricStatusForEmail(targetEmail);
                        if (!status.hasPasskey) {
                          setError('Login Sidik Jari / Face ID belum diaktifkan untuk akun ini. Masuk dengan kata sandi lalu aktifkan di Pengaturan.');
                          return;
                        }
                        if (!status.hasPasskeyForHost) {
                          setError(`Sidik Jari / Face ID akun ini terdaftar di domain lain. Masuk dengan kata sandi lalu aktifkan ulang di domain ${window.location.hostname}.`);
                          return;
                        }
                        const res = await authenticateBiometricPasskey(targetEmail);
                        if (!res.ok || !res.verified) {
                          setError(res.error || 'Verifikasi Sidik Jari / Face ID belum berhasil.');
                          return;
                        }
                        if (res.customToken) {
                          suppressAutoRedirectRef.current = true;
                          await signInWithCustomToken(auth, res.customToken);
                          markBiometricSessionUnlocked(true);
                          suppressAutoRedirectRef.current = false;
                          navigate(redirectTarget, { replace: true });
                        } else {
                          setBiometricNotice('Identitas Biometrik terverifikasi. Demi keamanan sesi, konfirmasi kata sandi sekali untuk masuk.');
                          passwordInputRef.current?.focus();
                        }
                      } catch (err: any) {
                        suppressAutoRedirectRef.current = false;
                        setError(err?.message || 'Gagal memverifikasi login biometrik.');
                      } finally {
                        setBiometricLoading(null);
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-emerald-600/35 dark:border-emerald-500/35 bg-white/80 dark:bg-zinc-900/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {biometricLoading === 'passkey' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Fingerprint size={15} />
                    )}
                    <span className="truncate">Sidik Jari / Face ID</span>
                  </button>

                  <button
                    type="button"
                    disabled={loading || lockoutSeconds > 0 || biometricLoading !== null}
                    onClick={async () => {
                      const targetEmail = (email.trim() || loadLocalBiometricPrefs()?.email || '').toLowerCase();
                      setError('');
                      setBiometricNotice('');
                      if (!targetEmail || !targetEmail.includes('@')) {
                        setError('Masukkan alamat email akun yang sudah terdaftar terlebih dahulu untuk login Pengenalan Wajah.');
                        return;
                      }
                      setEmail(targetEmail);
                      setBiometricLoading('face');
                      try {
                        const status = await fetchBiometricStatusForEmail(targetEmail);
                        if (!status.hasFace) {
                          setError('Pengenalan Wajah belum diaktifkan untuk akun ini. Masuk dengan kata sandi lalu aktifkan di Pengaturan.');
                          return;
                        }
                        setShowFaceVerifyModal(true);
                      } finally {
                        setBiometricLoading(null);
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-teal-600/35 dark:border-teal-500/35 bg-white/80 dark:bg-zinc-900/70 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {biometricLoading === 'face' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <ScanFace size={15} />
                    )}
                    <span className="truncate">Pengenalan Wajah</span>
                  </button>
                </div>
              </div>
            )}
          </form>

          <div className="mt-4 pt-3.5 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-zinc-200 hover:text-emerald-700 dark:hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
            >
              <BookOpenText size={14} />
              <span>Panduan Login, Daftar & Hak Akses Role</span>
            </button>
          </div>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="text-center mt-6 text-slate-950 dark:text-zinc-300 text-xs font-bold drop-shadow-[0_1px_8px_rgba(255,255,255,0.95)] dark:drop-shadow-none">
          &copy; 2026 Caruban Core. All rights reserved.
        </p>
      </div>

      {/* Login & Role Quick Guide Modal */}
      <AnimatePresence>
        {showGuideModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGuideModal(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative w-full max-w-2xl max-h-[85vh] overflow-y-auto border p-6 sm:p-7 rounded-3xl shadow-2xl bg-white/95 dark:bg-[var(--bg-card)] backdrop-blur-xl border-slate-300 dark:border-[var(--border-main)] text-slate-900 dark:text-[var(--text-main)] space-y-5"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-[var(--border-main)] pb-4">
                <div>
                  <h2 className="text-lg font-black uppercase tracking-tight">Panduan Login, Daftar & Role</h2>
                  <p className="text-xs text-slate-600 dark:text-[var(--text-muted)] mt-0.5">
                    Panduan ringkas sebelum masuk. Setelah masuk, buka menu Panduan Penggunaan untuk seluruh {MENU_GUIDES.length} modul aplikasi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  aria-label="Tutup panduan login"
                  className="text-slate-600 dark:text-[var(--text-muted)] hover:text-slate-950 dark:hover:text-[var(--text-main)] p-1 cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Langkah Masuk & Pendaftaran
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {LOGIN_REGISTER_STEPS.map((step) => (
                    <div
                      key={step.step}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[var(--bg-app)] border border-slate-200 dark:border-[var(--border-main)] space-y-1"
                    >
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        {step.step}. {step.title}
                      </p>
                      <p className="text-[11px] text-slate-700 dark:text-[var(--text-muted)] leading-relaxed">
                        {step.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Ringkasan Hak Akses Per Role
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-[var(--border-main)] rounded-2xl border border-slate-200 dark:border-[var(--border-main)] bg-slate-50 dark:bg-[var(--bg-app)]">
                  {ROLE_GUIDES.map((rg) => (
                    <div key={rg.id} className="p-3.5 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold">{rg.title}</span>
                        <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                          {rg.rolesIncluded}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-[var(--text-muted)] leading-relaxed">
                        {rg.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Forgot Password Modal */}
      <AnimatePresence>
        {showForgotModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowForgotModal(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative w-full max-w-sm border p-6 sm:p-8 rounded-3xl shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)] transition-colors bg-white/95 dark:bg-[var(--bg-card)] backdrop-blur-xl border-slate-300 dark:border-[var(--border-main)] text-slate-900 dark:text-[var(--text-main)]"
            >
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                aria-label="Tutup modal reset kata sandi"
                className="absolute right-5 top-5 text-slate-700 dark:text-[var(--text-muted)] hover:text-slate-900 dark:hover:text-[var(--text-main)] cursor-pointer"
              >
                <X size={20} />
              </button>
              <h2 className="text-lg font-bold mb-1.5 text-slate-900 dark:text-[var(--text-main)]">Reset Kata Sandi</h2>
              <p className="text-slate-700 dark:text-[var(--text-muted)] text-xs mb-5 leading-relaxed">
                Masukkan email Anda untuk menerima tautan pengaturan ulang kata sandi.
              </p>

              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="relative">
                  <Mail
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-700 dark:text-[var(--text-muted)] pointer-events-none"
                    size={18}
                  />
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="Email Anda"
                    className="w-full border rounded-xl py-3.5 pl-11 pr-4 text-sm focus:outline-none focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] transition-all bg-slate-50 dark:bg-[var(--bg-app)] border-slate-300 dark:border-[var(--border-main)] text-slate-900 dark:text-[var(--text-main)] placeholder:text-slate-500"
                  />
                </div>
                {forgotMessage && (
                  <p
                    className={cn(
                      'text-xs font-medium text-center py-2 px-3 rounded-xl border',
                      forgotSuccess
                        ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                        : 'text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-900/50'
                    )}
                  >
                    {forgotMessage}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[var(--accent-primary)] dark:hover:opacity-90 text-white py-3.5 rounded-xl font-bold text-sm shadow-md shadow-emerald-950/20 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {forgotLoading ? 'Mengirim...' : 'Kirim Tautan'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <BiometricFaceModal
        isOpen={showFaceVerifyModal}
        mode="verify-face"
        email={(email.trim() || loadLocalBiometricPrefs()?.email || '').toLowerCase()}
        onClose={() => setShowFaceVerifyModal(false)}
        onVerified={async (result: BiometricVerifyResult) => {
          setShowFaceVerifyModal(false);
          setError('');
          if (result.customToken) {
            try {
              suppressAutoRedirectRef.current = true;
              await signInWithCustomToken(auth, result.customToken);
              markBiometricSessionUnlocked(true);
              suppressAutoRedirectRef.current = false;
              navigate(redirectTarget, { replace: true });
            } catch (err: any) {
              suppressAutoRedirectRef.current = false;
              setError(err?.message || 'Gagal menyelesaikan sesi login setelah verifikasi wajah.');
            }
          } else {
            setBiometricNotice('Identitas Pengenalan Wajah terverifikasi. Demi keamanan sesi, konfirmasi kata sandi sekali untuk masuk.');
            passwordInputRef.current?.focus();
          }
        }}
      />
    </div>
  );
}
