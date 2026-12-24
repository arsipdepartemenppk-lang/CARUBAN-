import React, { useCallback, useEffect, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  Fingerprint,
  ScanFace,
  ShieldCheck,
  Loader2,
  Trash2,
  Plus,
  Lock,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { db } from '../../firebase';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { authFetch } from '../../utils/authFetch';
import {
  isInCrossOriginIframe,
  isPlatformBiometricAvailable,
  isWebAuthnSupported,
  loadLocalBiometricPrefs,
  markBiometricSessionUnlocked,
  registerBiometricPasskey,
  saveLocalBiometricPrefs,
} from '../../utils/biometricAuth';
import { BiometricFaceModal } from './BiometricFaceModal';
import { cn } from '../../lib/utils';

interface EnrolledPasskey {
  credentialId: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Perangkat Web';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Perangkat Web';
}

export const BiometricSecurityCard: React.FC = () => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [passkeys, setPasskeys] = useState<EnrolledPasskey[]>([]);
  const [faceEnabled, setFaceEnabled] = useState(false);
  const [faceUpdatedAt, setFaceUpdatedAt] = useState<string | null>(null);
  const [autoLockOnReturn, setAutoLockOnReturn] = useState(true);
  const [platformAvailable, setPlatformAvailable] = useState<boolean | null>(null);

  const [busyPasskey, setBusyPasskey] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingFace, setDeletingFace] = useState(false);
  const [savingAutoLock, setSavingAutoLock] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [inlineSuccess, setInlineSuccess] = useState('');
  const [showFaceEnrollModal, setShowFaceEnrollModal] = useState(false);

  const emailLower = (user?.email || '').trim().toLowerCase();

  const syncPrefsToStorageAndFirestore = useCallback(
    async (next: { passkeyEnabled: boolean; faceEnabled: boolean; autoLockOnReturn: boolean }) => {
      if (!user || !emailLower) return;
      const nowIso = new Date().toISOString();
      saveLocalBiometricPrefs({
        email: emailLower,
        passkeyEnabled: next.passkeyEnabled,
        faceEnabled: next.faceEnabled,
        autoLockOnReturn: next.autoLockOnReturn,
        updatedAt: nowIso,
      });
      if (next.passkeyEnabled || next.faceEnabled) {
        markBiometricSessionUnlocked(true);
      }
      try {
        await setDoc(
          doc(db, 'users', user.uid),
          {
            biometricPasskeyEnabled: next.passkeyEnabled,
            biometricFaceEnabled: next.faceEnabled,
            biometricAutoLock: next.autoLockOnReturn,
            biometricUpdatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // Non-fatal; backend SQLite holds the authoritative biometric credentials
      }
    },
    [user, emailLower]
  );

  const fetchBiometricSummary = useCallback(async (): Promise<{ passkeyCount: number; faceEnabled: boolean } | null> => {
    if (!user) return null;
    setLoading(true);
    setLoadError('');
    try {
      const res = await authFetch('/api/auth/biometric/me');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        const list: EnrolledPasskey[] = Array.isArray(data.passkeys) ? data.passkeys : [];
        const face = Boolean(data.faceEnabled);
        setPasskeys(list);
        setFaceEnabled(face);
        setFaceUpdatedAt(data.faceUpdatedAt || data.faceEnrolledAt || null);

        const localPrefs = loadLocalBiometricPrefs();
        const matchesUser = localPrefs && localPrefs.email === emailLower;
        const resolvedAutoLock = matchesUser
          ? localPrefs!.autoLockOnReturn
          : userData?.biometricAutoLock !== undefined
            ? Boolean(userData.biometricAutoLock)
            : true;
        setAutoLockOnReturn(resolvedAutoLock);

        if (emailLower) {
          saveLocalBiometricPrefs({
            email: emailLower,
            passkeyEnabled: list.length > 0,
            faceEnabled: face,
            autoLockOnReturn: resolvedAutoLock,
            updatedAt: new Date().toISOString(),
          });
        }
        return { passkeyCount: list.length, faceEnabled: face };
      }
      setLoadError(data?.error || 'Gagal memuat status biometrik dari server.');
      return null;
    } catch {
      setLoadError('Tidak dapat terhubung ke server biometrik.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [user, emailLower, userData?.biometricAutoLock]);

  useEffect(() => {
    fetchBiometricSummary();
    isPlatformBiometricAvailable().then(setPlatformAvailable).catch(() => setPlatformAvailable(false));
  }, [fetchBiometricSummary]);

  const handleAddPasskey = async () => {
    if (busyPasskey) return;
    setInlineError('');
    setInlineSuccess('');
    setBusyPasskey(true);
    try {
      const label = `${detectDeviceLabel()} · Caruban Core`;
      const result = await registerBiometricPasskey(label);
      if (!result.ok) {
        setInlineError(result.error || 'Gagal mengaktifkan sidik jari / Face ID.');
        return;
      }
      setInlineSuccess('Sidik Jari / Face ID berhasil ditambahkan.');
      showToast('Login biometrik perangkat aktif', 'success');
      const fresh = await fetchBiometricSummary();
      await syncPrefsToStorageAndFirestore({
        passkeyEnabled: fresh ? fresh.passkeyCount > 0 : true,
        faceEnabled: fresh ? fresh.faceEnabled : faceEnabled,
        autoLockOnReturn,
      });
    } finally {
      setBusyPasskey(false);
    }
  };

  const handleDeletePasskey = async (credentialId: string) => {
    setInlineError('');
    setInlineSuccess('');
    setDeletingId(credentialId);
    try {
      const res = await authFetch(`/api/auth/biometric/passkey/${encodeURIComponent(credentialId)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setInlineError(data.error || 'Gagal menghapus kredensial biometrik.');
        return;
      }
      const nextList = passkeys.filter((p) => p.credentialId !== credentialId);
      setPasskeys(nextList);
      await syncPrefsToStorageAndFirestore({
        passkeyEnabled: nextList.length > 0,
        faceEnabled,
        autoLockOnReturn,
      });
      showToast('Kredensial biometrik dihapus', 'success');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteFace = async () => {
    setInlineError('');
    setInlineSuccess('');
    setDeletingFace(true);
    try {
      const res = await authFetch('/api/auth/biometric/face', {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setInlineError(data.error || 'Gagal menonaktifkan pengenalan wajah.');
        return;
      }
      setFaceEnabled(false);
      setFaceUpdatedAt(null);
      await syncPrefsToStorageAndFirestore({
        passkeyEnabled: passkeys.length > 0,
        faceEnabled: false,
        autoLockOnReturn,
      });
      showToast('Pengenalan wajah dinonaktifkan', 'success');
    } finally {
      setDeletingFace(false);
    }
  };

  const handleToggleAutoLock = async () => {
    if (savingAutoLock) return;
    const nextValue = !autoLockOnReturn;
    setAutoLockOnReturn(nextValue);
    setSavingAutoLock(true);
    try {
      await syncPrefsToStorageAndFirestore({
        passkeyEnabled: passkeys.length > 0,
        faceEnabled,
        autoLockOnReturn: nextValue,
      });
      showToast(
        nextValue
          ? 'Kunci otomatis saat kembali diaktifkan'
          : 'Kunci otomatis saat kembali dinonaktifkan',
        'success'
      );
    } finally {
      setSavingAutoLock(false);
    }
  };

  const hasAnyMethod = passkeys.length > 0 || faceEnabled;
  const webAuthnOk = isWebAuthnSupported();

  return (
    <div className="space-y-3">
      <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] ml-3">
        Keamanan, Biometrik & Pengenalan Wajah
      </h3>

      <div className="bg-[var(--bg-card)] rounded-[32px] border border-[var(--border-main)] shadow-sm overflow-hidden divide-y divide-[var(--border-main)]">
        {/* Status Summary Header */}
        <div className="p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
              <ShieldCheck size={20} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">Login Cepat Biometrik</p>
              <p className="text-xs text-[var(--text-muted)]">
                {loading
                  ? 'Memeriksa status keamanan...'
                  : loadError
                    ? loadError
                    : hasAnyMethod
                      ? `${passkeys.length} perangkat biometrik · Wajah ${faceEnabled ? 'aktif' : 'belum aktif'}`
                      : 'Belum diaktifkan pada akun ini.'}
              </p>
            </div>
          </div>
          {loading ? (
            <Loader2 size={16} className="animate-spin text-[var(--text-muted)] shrink-0" />
          ) : loadError ? (
            <button
              type="button"
              onClick={() => void fetchBiometricSummary()}
              className="px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold hover:bg-rose-500/20 cursor-pointer shrink-0"
            >
              Coba Lagi
            </button>
          ) : null}
        </div>

        {(inlineError || inlineSuccess) && (
          <div className="px-5 py-3">
            {inlineError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{inlineError}</span>
              </div>
            )}
            {inlineSuccess && (
              <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                <span>{inlineSuccess}</span>
              </div>
            )}
          </div>
        )}

        {isInCrossOriginIframe() && (
          <div className="px-5 py-3">
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 space-y-1.5">
              <p className="leading-relaxed">
                Sidik Jari / Face ID dibatasi di jendela pratinjau. Anda tetap bisa memakai <strong>Pengenalan Wajah (Kamera)</strong> atau membuka aplikasi di tab penuh.
              </p>
              <a
                href={typeof window !== 'undefined' ? window.location.href : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold underline hover:opacity-80"
              >
                <ExternalLink size={12} />
                <span>Buka Aplikasi di Tab Baru</span>
              </a>
            </div>
          </div>
        )}

        {/* WebAuthn Passkey Section */}
        <div className="p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-emerald-600 dark:text-emerald-400 shrink-0">
                <Fingerprint size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold">Sidik Jari / Face ID (WebAuthn)</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {webAuthnOk
                    ? platformAvailable === false
                      ? 'Sensor biometrik bawaan tidak terdeteksi, namun kunci keamanan tetap bisa dicoba.'
                      : 'Gunakan sidik jari, Face ID, atau PIN perangkat untuk membuka akun.'
                    : 'Browser ini belum mendukung WebAuthn.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busyPasskey || !webAuthnOk}
              onClick={handleAddPasskey}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold disabled:opacity-50 transition-colors cursor-pointer"
            >
              {busyPasskey ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              <span>Aktifkan</span>
            </button>
          </div>

          {passkeys.length > 0 && (
            <div className="space-y-2 pt-1">
              {passkeys.map((pk) => (
                <div
                  key={pk.credentialId}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{pk.label}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Terdaftar {new Date(pk.createdAt).toLocaleDateString('id-ID', { dateStyle: 'medium' })}
                      {pk.lastUsedAt
                        ? ` · Terakhir dipakai ${new Date(pk.lastUsedAt).toLocaleDateString('id-ID', { dateStyle: 'short' })}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={deletingId === pk.credentialId}
                    onClick={() => handleDeletePasskey(pk.credentialId)}
                    aria-label="Hapus kredensial biometrik"
                    className="p-2 rounded-xl text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {deletingId === pk.credentialId ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Face Recognition Section */}
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-teal-600 dark:text-teal-400 shrink-0">
              <ScanFace size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Pengenalan Wajah</p>
              <p className="text-xs text-[var(--text-muted)]">
                {faceEnabled
                  ? `Aktif${faceUpdatedAt ? ` · Diperbarui ${new Date(faceUpdatedAt).toLocaleDateString('id-ID', { dateStyle: 'medium' })}` : ''}`
                  : 'Pindai wajah 3 kali lewat kamera depan dengan cek keaktifan.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {faceEnabled && (
              <button
                type="button"
                disabled={deletingFace}
                onClick={handleDeleteFace}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold disabled:opacity-50 transition-colors cursor-pointer"
              >
                {deletingFace ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                <span>Hapus</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setInlineError('');
                setInlineSuccess('');
                setShowFaceEnrollModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
            >
              <ScanFace size={13} />
              <span>{faceEnabled ? 'Daftarkan Ulang' : 'Aktifkan'}</span>
            </button>
          </div>
        </div>

        {/* Auto-lock on return toggle */}
        <div className="p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-[var(--text-muted)] shrink-0">
              <Lock size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">Kunci Sesi Saat Kembali</p>
              <p className="text-xs text-[var(--text-muted)]">
                Minta verifikasi biometrik/wajah saat membuka tab baru selama biometrik aktif.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!hasAnyMethod || savingAutoLock}
            onClick={handleToggleAutoLock}
            role="switch"
            aria-checked={hasAnyMethod && autoLockOnReturn}
            className={cn(
              'relative w-12 h-6 rounded-full transition-colors shrink-0 disabled:opacity-40 cursor-pointer',
              hasAnyMethod && autoLockOnReturn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-zinc-700'
            )}
          >
            <span
              className={cn(
                'block w-5 h-5 rounded-full bg-white shadow transform transition-transform',
                hasAnyMethod && autoLockOnReturn ? 'translate-x-6' : 'translate-x-0.5'
              )}
            />
          </button>
        </div>
      </div>

      <BiometricFaceModal
        isOpen={showFaceEnrollModal}
        mode="enroll-face"
        email={user?.email || ''}
        userUid={user?.uid}
        onClose={() => setShowFaceEnrollModal(false)}
        onEnrolled={async () => {
          setShowFaceEnrollModal(false);
          setInlineSuccess('Pengenalan wajah berhasil disimpan.');
          showToast('Pengenalan wajah berhasil diaktifkan', 'success');
          const fresh = await fetchBiometricSummary();
          await syncPrefsToStorageAndFirestore({
            passkeyEnabled: fresh ? fresh.passkeyCount > 0 : passkeys.length > 0,
            faceEnabled: true,
            autoLockOnReturn,
          });
        }}
      />
    </div>
  );
};
