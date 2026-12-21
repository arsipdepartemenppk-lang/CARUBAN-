import React, { useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { Fingerprint, Loader2, LogOut, ScanFace, AlertCircle } from 'lucide-react';
import { auth, db } from '../../firebase';
import { useFirebase } from '../FirebaseProvider';
import { Logo } from '../Logo';
import { safeSessionStorage } from '../../utils/safeStorage';
import {
  BIOMETRIC_SETUP_PROMPT_KEY,
  authenticateBiometricPasskey,
  isBiometricSessionUnlocked,
  isWebAuthnSupported,
  loadLocalBiometricPrefs,
  markBiometricSessionUnlocked,
  registerBiometricPasskey,
  saveLocalBiometricPrefs,
} from '../../utils/biometricAuth';
import { BiometricFaceModal, BiometricModalMode } from './BiometricFaceModal';

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Perangkat Web';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Perangkat Web';
}

export const BiometricLockOverlay: React.FC = () => {
  const { user, userData } = useFirebase();
  const [locked, setLocked] = useState(false);
  const [prefsEmail, setPrefsEmail] = useState('');
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [faceEnabled, setFaceEnabled] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [busyMethod, setBusyMethod] = useState<'passkey' | 'logout' | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<BiometricModalMode>('setup-prompt');
  const [setupPasskeyBusy, setSetupPasskeyBusy] = useState(false);
  const [setupPasskeyMsg, setSetupPasskeyMsg] = useState('');
  const [setupPasskeyErr, setSetupPasskeyErr] = useState('');

  // Determine whether this returning session should display the biometric lock overlay
  // or the post-registration setup prompt.
  useEffect(() => {
    if (!user?.email) {
      setLocked(false);
      setModalOpen(false);
      return;
    }

    const emailLower = user.email.trim().toLowerCase();
    const shouldPromptSetup = safeSessionStorage.getItem(BIOMETRIC_SETUP_PROMPT_KEY) === '1';

    if (shouldPromptSetup) {
      safeSessionStorage.removeItem(BIOMETRIC_SETUP_PROMPT_KEY);
      markBiometricSessionUnlocked(true);
      setLocked(false);
      setModalMode('setup-prompt');
      setSetupPasskeyMsg('');
      setSetupPasskeyErr('');
      setModalOpen(true);
      return;
    }

    const localPrefs = loadLocalBiometricPrefs();
    const matchesUser = localPrefs && localPrefs.email === emailLower;
    const effectivePasskey = Boolean(
      (matchesUser && localPrefs?.passkeyEnabled) || userData?.biometricPasskeyEnabled
    );
    const effectiveFace = Boolean(
      (matchesUser && localPrefs?.faceEnabled) || userData?.biometricFaceEnabled
    );
    const effectiveAutoLock = matchesUser
      ? localPrefs!.autoLockOnReturn
      : Boolean(userData?.biometricAutoLock);

    setPrefsEmail(emailLower);
    setPasskeyEnabled(effectivePasskey);
    setFaceEnabled(effectiveFace);

    if (
      (effectivePasskey || effectiveFace) &&
      effectiveAutoLock &&
      !isBiometricSessionUnlocked()
    ) {
      let active = true;
      fetch(`/api/auth/biometric/status?email=${encodeURIComponent(emailLower)}&rpId=${encodeURIComponent(window.location.hostname)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active) return;
          if (!data?.ok) {
            // Do not trap user if biometric backend is temporarily unreachable
            setLocked(false);
            return;
          }
          const serverHasPasskey = Boolean(data.hasPasskeyForHost);
          const serverHasFace = Boolean(data.hasFace);
          setPasskeyEnabled(serverHasPasskey);
          setFaceEnabled(serverHasFace);
          if (serverHasPasskey || serverHasFace) {
            setLocked(true);
          } else {
            // Stale local/Firestore flags (e.g. different domain or server reset) — unlock gracefully
            markBiometricSessionUnlocked(true);
            setLocked(false);
          }
        })
        .catch(() => {
          if (active) setLocked(false);
        });
      return () => {
        active = false;
      };
    } else {
      setLocked(false);
    }
  }, [user, userData]);

  const handleUnlockPasskey = async () => {
    if (!user?.email || busyMethod) return;
    setUnlockError('');
    setBusyMethod('passkey');
    try {
      const result = await authenticateBiometricPasskey(user.email);
      if (!result.ok || !result.verified) {
        setUnlockError(result.error || 'Verifikasi biometrik belum berhasil.');
        return;
      }
      markBiometricSessionUnlocked(true);
      setLocked(false);
    } finally {
      setBusyMethod(null);
    }
  };

  const handleLogoutFallback = async () => {
    setBusyMethod('logout');
    try {
      markBiometricSessionUnlocked(false);
      await signOut(auth);
    } finally {
      setBusyMethod(null);
      setLocked(false);
    }
  };

  const handleSetupPasskey = async () => {
    if (!user?.email || setupPasskeyBusy) return;
    setSetupPasskeyBusy(true);
    setSetupPasskeyErr('');
    setSetupPasskeyMsg('');
    try {
      const res = await registerBiometricPasskey(`${getDeviceLabel()} · Caruban Core`);
      if (!res.ok) {
        setSetupPasskeyErr(res.error || 'Gagal mengaktifkan sidik jari/Face ID.');
        return;
      }
      const nowIso = new Date().toISOString();
      const emailLower = user.email.trim().toLowerCase();
      try {
        await setDoc(
          doc(db, 'users', user.uid),
          {
            biometricPasskeyEnabled: true,
            biometricAutoLock: true,
            biometricUpdatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // non-fatal
      }
      const prev = loadLocalBiometricPrefs();
      saveLocalBiometricPrefs({
        email: emailLower,
        passkeyEnabled: true,
        faceEnabled: prev && prev.email === emailLower ? prev.faceEnabled : false,
        autoLockOnReturn: true,
        updatedAt: nowIso,
      });
      setSetupPasskeyMsg('Sidik Jari / Face ID berhasil diaktifkan untuk akun ini.');
      window.setTimeout(() => {
        setModalOpen(false);
      }, 900);
    } finally {
      setSetupPasskeyBusy(false);
    }
  };

  return (
    <>
      {locked && user?.email && (
        <div className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-[var(--bg-app)]/95 backdrop-blur-xl">
          <div className="w-full max-w-sm rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl p-6 text-center space-y-5">
            <div className="flex flex-col items-center gap-3">
              <Logo size={54} variant="mark" />
              <div>
                <h2 className="text-base font-black tracking-tight text-[var(--text-main)]">
                  Buka Kunci Caruban Core
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate max-w-[260px]">
                  {prefsEmail || user.email}
                </p>
              </div>
            </div>

            {unlockError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-left text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{unlockError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              {passkeyEnabled && (
                <button
                  type="button"
                  disabled={busyMethod !== null}
                  onClick={handleUnlockPasskey}
                  className="w-full py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/20 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busyMethod === 'passkey' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Fingerprint size={16} />
                  )}
                  <span>Buka dengan Sidik Jari / Face ID</span>
                </button>
              )}

              {faceEnabled && (
                <button
                  type="button"
                  disabled={busyMethod !== null}
                  onClick={() => {
                    setUnlockError('');
                    setModalMode('verify-face');
                    setModalOpen(true);
                  }}
                  className="w-full py-3 px-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <ScanFace size={16} />
                  <span>Buka dengan Pengenalan Wajah</span>
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                disabled={busyMethod !== null}
                onClick={handleLogoutFallback}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
              >
                {busyMethod === 'logout' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <LogOut size={13} />
                )}
                <span>Keluar / Pakai Kata Sandi</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <BiometricFaceModal
        isOpen={modalOpen}
        mode={modalMode}
        email={user?.email || prefsEmail}
        userUid={user?.uid}
        onClose={() => setModalOpen(false)}
        onEnrolled={() => {
          setFaceEnabled(true);
          setModalOpen(false);
        }}
        onVerified={() => {
          markBiometricSessionUnlocked(true);
          setModalOpen(false);
          setLocked(false);
        }}
        onActivatePasskey={handleSetupPasskey}
        onStartFaceEnroll={() => {
          setModalMode('enroll-face');
        }}
        passkeyBusy={setupPasskeyBusy}
        passkeyMessage={setupPasskeyMsg}
        passkeyError={setupPasskeyErr}
        passkeySupported={isWebAuthnSupported()}
      />
    </>
  );
};
