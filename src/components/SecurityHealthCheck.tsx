import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShieldCheck, ShieldAlert, AlertTriangle, KeyRound, Lock, Unlock, 
  RefreshCw, CheckCircle2, XCircle, Search, Filter, Eye, EyeOff, 
  Send, Bell, HardDrive, FileLock2, Fingerprint, Clock, 
  Radio, Copy, Check, Database, AlertOctagon, Terminal, Server,
  ScanLine, Globe, Activity, Shield, Ban, Mail
} from 'lucide-react';
import { collection, getDocs, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, db } from '../firebase';
import { AppUser } from '../pages/AdminUserManagement';
import { useToast } from './Toast';
import { 
  decryptLogWithRoleMiddleware,
  logSecurityAudit, 
  EncryptedSecurityAuditDoc, 
  SensitiveLogPayload,
  AuthorizedDecryptionResult,
  runSecurityIntegrityCheck
} from '../utils/securityEncryption';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { authFetch } from '../utils/authFetch';
import { sendAdminNotification } from '../utils/adminNotificationService';
import { copyToClipboard } from '../utils/clipboardUtils';

interface SecurityHealthCheckProps {
  users: AppUser[];
  currentUser?: any;
  currentRole?: string | null;
  onRefreshUsers?: () => void;
}

const HIGH_ACCESS_ROLES = ['admin', 'developer', 'PC', 'PAC'];

export const SecurityHealthCheck: React.FC<SecurityHealthCheckProps> = ({ 
  users, 
  currentUser, 
  currentRole, 
  onRefreshUsers 
}) => {
  const { showToast } = useToast();
  const [auditLogs, setAuditLogs] = useState<EncryptedSecurityAuditDoc[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logFilter, setLogFilter] = useState<'ALL' | 'SUSPICIOUS' | 'FAILED' | 'BLOCKED'>('ALL');
  const [decryptedLogs, setDecryptedLogs] = useState<Record<string, AuthorizedDecryptionResult>>({});
  const [isSendingResetEmail, setIsSendingResetEmail] = useState<Record<string, boolean>>({});
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [searchLogTerm, setSearchLogTerm] = useState('');
  
  // Strong password generator state for PC/PAC
  const [generatedPassword, setGeneratedPassword] = useState('');
  const [copiedPassword, setCopiedPassword] = useState(false);

  // WAF & Cyber Defense State (live server telemetry)
  const [wafStats, setWafStats] = useState<any>(null);
  const [loadingWaf, setLoadingWaf] = useState(false);
  const [isResettingStats, setIsResettingStats] = useState(false);
  const [isBanningIp, setIsBanningIp] = useState(false);
  const [manualBanIp, setManualBanIp] = useState('');
  const [manualBanReason, setManualBanReason] = useState('');
  const [manualBanMinutes, setManualBanMinutes] = useState('60');

  // Active Security Integrity Scan State
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState<any>(null);
  const [showScanDetails, setShowScanResult] = useState(false);
  const [deepAudit, setDeepAudit] = useState<any>(null);
  const [loadingDeepAudit, setLoadingDeepAudit] = useState(false);
  const [integrationsStatus, setIntegrationsStatus] = useState<{
    geminiConfigured: boolean;
    smtpConfigured: boolean;
    smtpHost?: string | null;
    smtpPort?: number;
    smtpSecure?: boolean;
    smtpFrom?: string | null;
    smtpMissingFields?: string[];
    emailProvider?: 'smtp' | 'resend' | 'brevo' | 'smtp_node_only' | 'none';
    whatsappGatewayConfigured: boolean;
    whatsappProvider: string;
    cloudinaryConfigured: boolean;
    googleCalendarOAuthConfigured: boolean;
    googleMapsKeyConfigured: boolean;
    mediaStorageMode: string;
    publicVerifyRestReady: boolean;
  } | null>(null);
  const [loadingIntegrations, setLoadingIntegrations] = useState(false);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [smtpTestEmail, setSmtpTestEmail] = useState(currentUser?.email || '');
  const [smtpFeedback, setSmtpFeedback] = useState<{
    ok: boolean;
    title: string;
    message: string;
  } | null>(null);

  const fetchWafStats = async () => {
    try {
      const res = await authFetch('/api/security/waf-stats');
      if (res.ok) {
        const data = await res.json();
        setWafStats(data);
      }
    } catch (e) {
      console.warn('WAF stats fetch error:', e);
    }
  };

  const fetchIntegrationsStatus = async () => {
    setLoadingIntegrations(true);
    try {
      const res = await authFetch('/api/system/integrations-status');
      if (res.ok) {
        const data = await res.json();
        setIntegrationsStatus(data);
      }
    } catch (e) {
      console.warn('Integrations status fetch notice:', e);
    } finally {
      setLoadingIntegrations(false);
    }
  };

  useEffect(() => {
    if (!smtpTestEmail && currentUser?.email) {
      setSmtpTestEmail(currentUser.email);
    }
  }, [currentUser?.email, smtpTestEmail]);

  const handleVerifySmtp = async () => {
    setVerifyingSmtp(true);
    setSmtpFeedback(null);
    try {
      const res = await authFetch('/api/system/smtp-verify', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      const ok = Boolean(res.ok && data?.verified);
      setSmtpFeedback({
        ok,
        title: ok ? 'Koneksi Email Terverifikasi' : 'Konfigurasi / Koneksi Belum Aktif',
        message: String(data?.message || data?.error || 'Tidak ada respons dari server.'),
      });
      showToast(
        String(data?.message || data?.error || 'Verifikasi SMTP selesai.'),
        ok ? 'success' : 'error'
      );
      await fetchIntegrationsStatus();
    } catch {
      setSmtpFeedback({
        ok: false,
        title: 'Gagal Menghubungi Server',
        message: 'Tidak dapat memverifikasi koneksi email saat ini.',
      });
      showToast('Gagal memverifikasi koneksi SMTP.', 'error');
    } finally {
      setVerifyingSmtp(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = smtpTestEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showToast('Masukkan alamat email tujuan yang valid.', 'info');
      return;
    }
    setSendingTestEmail(true);
    setSmtpFeedback(null);
    try {
      const res = await authFetch('/api/system/smtp-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      const ok = Boolean(res.ok && data?.emailSent);
      setSmtpFeedback({
        ok,
        title: ok ? 'Email Uji Coba Terkirim' : 'Gagal Mengirim Email Uji Coba',
        message: String(data?.message || data?.error || 'Terjadi kendala pada transport email.'),
      });
      showToast(
        String(data?.message || data?.error || (ok ? 'Email uji coba terkirim.' : 'Gagal mengirim email uji coba.')),
        ok ? 'success' : 'error'
      );
    } catch {
      setSmtpFeedback({
        ok: false,
        title: 'Gagal Menghubungi Server',
        message: 'Tidak dapat mengirim email uji coba saat ini.',
      });
      showToast('Gagal mengirim email uji coba.', 'error');
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleRunIntegrityCheck = async () => {
    setIsScanning(true);
    try {
      const [result] = await Promise.all([
        runSecurityIntegrityCheck(users, auditLogs),
        fetchWafStats(),
        fetchIntegrationsStatus(),
      ]);
      setScanResult(result);
      setShowScanResult(true);
      showToast('Pemindaian integritas keamanan selesai. Skor telah diperbarui.', 'success');

      await logSecurityAudit({
        action: 'DEEP_SECURITY_SCAN_EXECUTED',
        module: 'SecurityHealth',
        status: 'SUCCESS',
        role: currentRole || 'admin',
        reason: `Administrator menjalankan pemindaian integritas sistem menyeluruh. Skor: ${result.score}/100.`
      });
    } catch {
      showToast('Gagal menjalankan pemindaian sistem.', 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const runClientDeepEncryptionAudit = async () => {
    const collections = ['members', 'pimpinan', 'security_audit_logs'];
    const auditResult: {
      timestamp: string;
      source: 'firestore_sdk';
      collections: Record<string, { totalScanned: number; encrypted: number; plain: number; health: string }>;
      overallStatus: 'SECURE' | 'WARNING';
      anomalies: string[];
    } = {
      timestamp: new Date().toISOString(),
      source: 'firestore_sdk',
      collections: {},
      overallStatus: 'SECURE',
      anomalies: [],
    };

    for (const colName of collections) {
      try {
        const snapshot = await getDocs(query(collection(db, colName), limit(100)));
        let encryptedCount = 0;
        let plainCount = 0;

        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, any>;
          const isEncrypted =
            data._isEncrypted === true ||
            data.isEncrypted === true ||
            (typeof data.namaLengkap === 'string' && data.namaLengkap.length > 50) ||
            Boolean(data.cipherPayload);

          if (isEncrypted) encryptedCount++;
          else plainCount++;
        });

        auditResult.collections[colName] = {
          totalScanned: snapshot.size,
          encrypted: encryptedCount,
          plain: plainCount,
          health: plainCount === 0 ? 'HEALTHY' : 'WARNING',
        };

        if (plainCount > 0 && colName !== 'security_audit_logs') {
          auditResult.overallStatus = 'WARNING';
          auditResult.anomalies.push(`Koleksi ${colName} memiliki ${plainCount} data tidak terenkripsi.`);
        }
      } catch (err: any) {
        auditResult.collections[colName] = {
          totalScanned: 0,
          encrypted: 0,
          plain: 0,
          health: 'WARNING',
        };
        auditResult.overallStatus = 'WARNING';
        const code = err?.code || 'unknown';
        auditResult.anomalies.push(`Gagal memindai koleksi ${colName} (${code}).`);
      }
    }

    return auditResult;
  };

  const handleDeepEncryptionAudit = async () => {
    setLoadingDeepAudit(true);
    try {
      const res = await authFetch('/api/security/deep-audit');
      if (res.ok) {
        const data = await res.json();
        const colEntries = Object.values(data?.collections || {}) as Array<{ errorCode?: number }>;
        const hasServerReadDenial =
          colEntries.some((c) => c?.errorCode === 403 || c?.errorCode === 401) ||
          (Array.isArray(data?.anomalies) &&
            data.anomalies.some((a: string) => /Gagal memindai koleksi .*\(HTTP 40[13]/i.test(a)));

        if (!hasServerReadDenial) {
          setDeepAudit(data);
          showToast('Audit enkripsi tingkat tinggi selesai.', 'success');
          return;
        }
      }

      // Run directly via authenticated Firestore SDK (uses the same security rules & live auth session)
      const fallbackAudit = await runClientDeepEncryptionAudit();
      setDeepAudit(fallbackAudit);
      showToast('Audit enkripsi tingkat tinggi selesai.', 'success');
    } catch {
      try {
        const fallbackAudit = await runClientDeepEncryptionAudit();
        setDeepAudit(fallbackAudit);
        showToast('Audit enkripsi tingkat tinggi selesai.', 'success');
      } catch {
        showToast('Gagal menjalankan audit enkripsi.', 'error');
      }
    } finally {
      setLoadingDeepAudit(false);
    }
  };

  useEffect(() => {
    fetchWafStats();
    fetchIntegrationsStatus();
    const interval = setInterval(fetchWafStats, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleToggleShield = async (mode: 'normal' | 'high_alert' | 'under_attack') => {
    setLoadingWaf(true);
    try {
      const res = await authFetch('/api/security/toggle-shield', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data?.stats) setWafStats(data.stats);
        else fetchWafStats();
        showToast(`Mode Pertahanan Siber dialihkan ke: ${mode.toUpperCase()}`, 'success');
      } else {
        showToast(data?.error || 'Gagal mengubah mode pertahanan WAF.', 'error');
      }
    } catch {
      showToast('Gagal mengubah mode pertahanan', 'error');
    } finally {
      setLoadingWaf(false);
    }
  };

  const handleResetWafStats = async () => {
    setIsResettingStats(true);
    try {
      const res = await authFetch('/api/security/reset-stats', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.stats) setWafStats(data.stats);
        else await fetchWafStats();
        showToast('Counter statistik WAF berhasil di-reset ke 0.', 'success');
      } else {
        showToast(data?.error || 'Gagal me-reset statistik WAF.', 'error');
      }
    } catch {
      showToast('Gagal me-reset statistik WAF.', 'error');
    } finally {
      setIsResettingStats(false);
    }
  };

  const handleManualBanIp = async (e: React.FormEvent) => {
    e.preventDefault();
    const ip = manualBanIp.trim();
    if (!ip) {
      showToast('Masukkan alamat IP yang ingin diblokir.', 'info');
      return;
    }
    setIsBanningIp(true);
    try {
      const res = await authFetch('/api/security/ban-ip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip,
          reason: manualBanReason.trim() || 'Pemblokiran manual oleh administrator',
          durationMinutes: Number(manualBanMinutes) || 60,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.stats) setWafStats(data.stats);
        else await fetchWafStats();
        setManualBanIp('');
        setManualBanReason('');
        showToast(`IP ${ip} berhasil diblokir selama ${data.durationMinutes || 60} menit.`, 'success');
      } else {
        showToast(data?.error || 'Gagal memblokir alamat IP.', 'error');
      }
    } catch {
      showToast('Gagal terhubung ke server WAF.', 'error');
    } finally {
      setIsBanningIp(false);
    }
  };

  const handleRefreshTelemetry = async () => {
    setLoadingWaf(true);
    try {
      await Promise.all([fetchWafStats(), fetchIntegrationsStatus()]);
      onRefreshUsers?.();
      showToast('Telemetri keamanan diperbarui dari server.', 'success');
    } finally {
      setLoadingWaf(false);
    }
  };

  const handleUnbanIp = async (ip: string) => {
    try {
      const res = await authFetch('/api/security/unban-ip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.stats) setWafStats(data.stats);
        else await fetchWafStats();
        showToast(`IP ${ip} berhasil dipulihkan dari daftar blokir`, 'success');
      } else {
        showToast(data?.error || 'Gagal memulihkan IP dari daftar blokir.', 'error');
      }
    } catch {
      showToast('Gagal memulihkan IP', 'error');
    }
  };

  // 1. Subscribe to real-time security_audit_logs
  useEffect(() => {
    const q = query(collection(db, 'security_audit_logs'), orderBy('timestamp', 'desc'), limit(60));
    const unsub = onSnapshot(q, (snapshot) => {
      const logs = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      } as EncryptedSecurityAuditDoc));
      setAuditLogs(logs);
      setLoadingLogs(false);
    }, (err) => {
      console.warn('Security audit logs fetch notice:', err);
      setLoadingLogs(false);
    });

    return () => unsub();
  }, []);

  // 2. PC & PAC Accounts Identification (User request specific focus)
  const pcPacUsers = useMemo(() => {
    return users.filter(u => u.role === 'PC' || u.role === 'PAC');
  }, [users]);

  const allHighAccessUsers = useMemo(() => {
    return users.filter(u => u.role && HIGH_ACCESS_ROLES.includes(u.role));
  }, [users]);

  const getPasswordAgeDays = (u: AppUser): { days: number; isOverdue: boolean; isWarning: boolean; dateStr: string | null } => {
    const dateStr = (u as any).passwordLastChanged || u.createdAt;
    if (!dateStr) {
      return { days: 120, isOverdue: true, isWarning: true, dateStr: null };
    }
    const lastDate = new Date(dateStr);
    const diff = Math.abs(Date.now() - lastDate.getTime());
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    return {
      days,
      isOverdue: days >= 90,
      isWarning: days >= 60 && days < 90,
      dateStr
    };
  };

  const overduePCPAC = pcPacUsers.filter(u => getPasswordAgeDays(u).isOverdue);
  const compliantPCPAC = pcPacUsers.filter(u => !getPasswordAgeDays(u).isOverdue);

  // 3. Real-time Suspicious Login & Access Scanner
  const suspiciousLoginLogs = useMemo(() => {
    return auditLogs.filter(log => {
      const action = (log.action || '').toUpperCase();
      const status = log.status;
      return (
        action.includes('LOGIN') || 
        action.includes('AUTH') || 
        action.includes('ROLE') || 
        action.includes('PASSWORD') ||
        status === 'FAILED' || 
        status === 'BLOCKED' || 
        status === 'WARNING'
      );
    });
  }, [auditLogs]);

  // 4. Calculate Comprehensive Security Health Score (0-100)
  const healthScore = useMemo(() => {
    // If a deep scan has been run, use that score as it's more accurate
    if (scanResult) return scanResult.score;

    let score = 100;

    // Penalty for overdue passwords on PC/PAC accounts
    if (pcPacUsers.length > 0) {
      const overdueRatio = overduePCPAC.length / pcPacUsers.length;
      score -= Math.round(overdueRatio * 30);
    }

    // Penalty for recent failed/blocked login attempts
    const failedLogins = suspiciousLoginLogs.filter(l => l.status === 'FAILED' || l.status === 'BLOCKED');
    if (failedLogins.length > 0) {
      score -= Math.min(failedLogins.length * 4, 25);
    }

    return Math.max(score, 25);
  }, [pcPacUsers, overduePCPAC, suspiciousLoginLogs, scanResult]);

  // 5. Decrypt using the Security Middleware
  const handleToggleDecrypt = (log: EncryptedSecurityAuditDoc) => {
    if (!log.id) return;
    if (decryptedLogs[log.id]) {
      // Toggle off
      setDecryptedLogs(prev => {
        const next = { ...prev };
        delete next[log.id!];
        return next;
      });
      return;
    }

    // Call the authorized decryption middleware
    const result = decryptLogWithRoleMiddleware(
      log.cipherPayload,
      {
        role: currentRole,
        email: currentUser?.email,
        uid: currentUser?.uid
      },
      log.integrityHash
    );

    setDecryptedLogs(prev => ({
      ...prev,
      [log.id!]: result
    }));

    // Log the decryption attempt for high-level audit trail
    logSecurityAudit({
      userId: currentUser?.uid,
      userEmail: currentUser?.email,
      action: 'SENSITIVE_LOG_DECRYPTION_ATTEMPT',
      module: 'SecurityAudit',
      status: result.authorized ? (result.payload ? 'SUCCESS' : 'WARNING') : 'BLOCKED',
      role: currentRole || 'unknown',
      reason: result.authorized 
        ? `Administrator mengakses konten terenkripsi pada log ID: ${log.id}.`
        : `Percobaan akses ilegal ke konten terenkripsi log ID: ${log.id}.`
    });

    if (!result.authorized) {
      showToast(result.error || 'Akses ditolak: Hanya admin atau developer yang dapat mendekripsi log.', 'error');
    }
  };

  // 6. Generate Strong Random Passphrase for PC/PAC
  const handleGenerateStrongPassword = () => {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnpqrstuvwxyz';
    const numbers = '23456789';
    const symbols = '!@#$%^&*()_+~|}{[]';
    const all = upper + lower + numbers + symbols;

    let pwd = '';
    // Ensure at least one of each
    pwd += upper[Math.floor(Math.random() * upper.length)];
    pwd += lower[Math.floor(Math.random() * lower.length)];
    pwd += numbers[Math.floor(Math.random() * numbers.length)];
    pwd += symbols[Math.floor(Math.random() * symbols.length)];

    for (let i = 0; i < 11; i++) {
      pwd += all[Math.floor(Math.random() * all.length)];
    }

    // Shuffle
    const shuffled = pwd.split('').sort(() => 0.5 - Math.random()).join('');
    setGeneratedPassword(shuffled);
    setCopiedPassword(false);
  };

  const handleCopyGeneratedPassword = async () => {
    if (!generatedPassword) return;
    const ok = await copyToClipboard(generatedPassword);
    if (ok) {
      setCopiedPassword(true);
      showToast('Saran password kuat disalin ke clipboard!', 'success');
      setTimeout(() => setCopiedPassword(false), 3000);
    } else {
      showToast('Gagal menyalin password ke clipboard', 'error');
    }
  };

  // 7. Send Password Reset Email from Admin panel
  const handleSendResetEmail = async (targetUser: AppUser) => {
    if (!targetUser.email) {
      showToast('Akun tidak memiliki email terdaftar.', 'error');
      return;
    }

    setIsSendingResetEmail(prev => ({ ...prev, [targetUser.id]: true }));
    try {
      await sendPasswordResetEmail(auth, targetUser.email);
      showToast(`Link reset kata sandi telah dikirim ke ${targetUser.email}.`, 'success');

      await logSecurityAudit({
        userId: targetUser.id,
        userEmail: targetUser.email,
        action: 'ADMIN_TRIGGERED_PASSWORD_RESET',
        module: 'SecurityHealth',
        status: 'SUCCESS',
        role: targetUser.role,
        reason: `Administrator mengirim link reset password untuk akun ${targetUser.role}`
      });
    } catch (err: any) {
      console.error('Failed to send reset email:', err);
      showToast('Gagal mengirim link: ' + (err.message || 'Error'), 'error');
    } finally {
      setIsSendingResetEmail(prev => ({ ...prev, [targetUser.id]: false }));
    }
  };

  // 8. Broadcast PC/PAC Specific Password Hardening Notification
  const handleBroadcastPCPACPolicy = async () => {
    setIsBroadcasting(true);
    try {
      const ok = await sendAdminNotification({
        title: 'Himbauan Penguatan Kata Sandi Akun Pimpinan (PC & PAC)',
        message: 'Berdasarkan protokol keamanan Caruban Core, seluruh akun Pimpinan Cabang (PC) dan Pimpinan Anak Cabang (PAC) diwajibkan melakukan rotasi password berkala dengan minimal 12 karakter alfanumerik & simbol unik.',
        category: 'KOORDINASI_ORGANISASI',
        statusTag: 'INFORMASI',
        targetRole: 'PC',
        targetRoles: ['admin', 'developer', 'PC', 'PAC'],
        type: 'security_alert',
        senderName: currentUser?.displayName || currentUser?.email || 'Keamanan Sistem',
        senderRole: currentRole || 'admin',
        createdBy: currentUser?.uid || 'system',
        link: '/admin/users',
      });
      if (!ok) {
        throw new Error('Gagal menyimpan siaran notifikasi');
      }
      await logSecurityAudit({
        action: 'BROADCAST_PCPAC_SECURITY_POLICY',
        module: 'SecurityHealth',
        status: 'SUCCESS',
        role: currentRole || 'admin',
        reason: 'Admin mempublikasikan notifikasi penguatan password khusus akun pimpinan PC/PAC'
      });

      showToast('Himbauan keamanan khusus akun PC & PAC berhasil disiarkan!', 'success');
    } catch (err: any) {
      console.error('Broadcast failed:', err);
      showToast('Gagal menyiarkan himbauan: ' + err.message, 'error');
    } finally {
      setIsBroadcasting(false);
    }
  };

  // Filtered Logs
  const filteredLogs = auditLogs.filter(l => {
    const matchesFilter = 
      logFilter === 'ALL' ? true :
      logFilter === 'SUSPICIOUS' ? (l.status === 'WARNING' || l.status === 'BLOCKED' || l.status === 'FAILED') :
      logFilter === 'FAILED' ? l.status === 'FAILED' :
      l.status === 'BLOCKED';

    const matchesSearch = 
      !searchLogTerm || 
      (l.action || '').toLowerCase().includes(searchLogTerm.toLowerCase()) ||
      (l.module || '').toLowerCase().includes(searchLogTerm.toLowerCase()) ||
      (l.userEmailMasked || '').toLowerCase().includes(searchLogTerm.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* 1. STATUS ENKRIPSI FIRESTORE (FEATURE HIGHLIGHT) */}
      <div className="bg-gradient-to-r from-slate-900 via-zinc-900 to-[var(--bg-card)] border-2 border-blue-500/30 rounded-3xl p-6 shadow-2xl relative overflow-hidden">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 relative z-10">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500 text-white flex items-center gap-1.5">
                <FileLock2 size={13} /> Status Enkripsi Firestore
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400" /> Aktif & Terlindungi
              </span>
            </div>

            <h2 className="text-xl md:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
              Skema Kriptografi AES-256 & HMAC-SHA256 At-Rest
            </h2>
            <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
              Seluruh muatan data sensitif (log otentikasi, eskalasi peran, perubahan hak akses, dan audit trail) dienkripsi sebelum disimpan ke koleksi Firestore <code className="px-1.5 py-0.5 rounded bg-black/50 text-blue-300 font-mono text-xs">/security_audit_logs</code>. Kunci dekripsi dilindungi oleh fungsi middleware yang hanya memberi hak buka bagi akun dengan peran <strong>'admin'</strong> atau <strong>'developer'</strong>.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 w-full lg:w-auto shrink-0 text-xs">
            <div className="p-3.5 rounded-2xl bg-black/40 border border-blue-500/20 space-y-1">
              <span className="text-[10px] uppercase font-black text-zinc-400 block">Algoritma Sandi</span>
              <span className="font-mono text-sm font-black text-blue-300">AES-256-CBC</span>
              <span className="text-[9px] text-zinc-500 block">PBKDF2 Salted Nonce</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/40 border border-blue-500/20 space-y-1">
              <span className="text-[10px] uppercase font-black text-zinc-400 block">Integritas Hash</span>
              <span className="font-mono text-sm font-black text-emerald-300">HMAC-SHA256</span>
              <span className="text-[9px] text-zinc-500 block">Anti-Tamper Verifier</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/40 border border-blue-500/20 space-y-1 col-span-2 sm:col-span-1">
              <span className="text-[10px] uppercase font-black text-zinc-400 block">Hak Dekripsi</span>
              <span className="font-mono text-sm font-black text-amber-300">Admin / Dev</span>
              <span className="text-[9px] text-zinc-500 block">Middleware Enforcement</span>
            </div>
          </div>
        </div>
      </div>

      {/* 1B. STATUS INTEGRASI EKSTERNAL & PENYIMPANAN MEDIA */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-6 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-4">
          <div>
            <h3 className="text-base md:text-lg font-black text-[var(--text-main)] flex items-center gap-2">
              <Server size={18} className="text-emerald-400" />
              Integrasi Eksternal &amp; Penyimpanan Media
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Status kesiapan layanan pihak ketiga dan persistensi unggahan berkas (tanpa mengekspos kredensial).
            </p>
          </div>
          <button
            type="button"
            onClick={fetchIntegrationsStatus}
            disabled={loadingIntegrations}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold text-[var(--text-main)] self-start sm:self-auto"
          >
            <RefreshCw size={13} className={loadingIntegrations ? 'animate-spin' : ''} />
            Muat Ulang Status
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              label: 'Verifikasi QR Publik',
              ready: Boolean(integrationsStatus?.publicVerifyRestReady),
              detail: integrationsStatus?.publicVerifyRestReady
                ? 'REST + Rules Single-Doc Aktif'
                : 'Belum Terkonfigurasi',
            },
            {
              label: 'Email SMTP / Relay',
              ready: Boolean(
                integrationsStatus?.smtpConfigured &&
                  integrationsStatus?.emailProvider !== 'smtp_node_only'
              ),
              detail:
                integrationsStatus?.emailProvider === 'resend'
                  ? 'Relay Resend HTTPS Aktif'
                  : integrationsStatus?.emailProvider === 'brevo'
                    ? 'Relay Brevo HTTPS Aktif'
                    : integrationsStatus?.emailProvider === 'smtp'
                      ? 'SMTP Transport Aktif'
                      : integrationsStatus?.emailProvider === 'smtp_node_only'
                        ? 'SMTP Lengkap (Butuh Relay di Worker)'
                        : 'Mode Fallback mailto: Aktif',
            },
            {
              label: 'WhatsApp Gateway',
              ready: Boolean(integrationsStatus?.whatsappGatewayConfigured),
              detail: integrationsStatus?.whatsappGatewayConfigured
                ? `Gateway Aktif (${integrationsStatus.whatsappProvider})`
                : 'Mode Fallback wa.me Aktif',
            },
            {
              label: 'Penyimpanan Media',
              ready: Boolean(
                integrationsStatus?.cloudinaryConfigured ||
                  integrationsStatus?.mediaStorageMode === 'persistent_disk'
              ),
              detail:
                integrationsStatus?.mediaStorageMode === 'cloudinary'
                  ? 'Cloudinary Cloud (Permanen)'
                  : integrationsStatus?.mediaStorageMode === 'persistent_disk'
                    ? 'Persistent Disk + SQLite'
                    : 'SQLite /tmp (Non-Permanen)',
            },
            {
              label: 'Google Calendar OAuth',
              ready: Boolean(integrationsStatus?.googleCalendarOAuthConfigured),
              detail: integrationsStatus?.googleCalendarOAuthConfigured
                ? 'OAuth 2.0 Siap'
                : 'Env OAuth Belum Diatur',
            },
            {
              label: 'Gemini AI Server Proxy',
              ready: Boolean(integrationsStatus?.geminiConfigured),
              detail: integrationsStatus?.geminiConfigured
                ? 'API Key Server Aktif'
                : 'GEMINI_API_KEY Belum Diatur',
            },
            {
              label: 'Google Maps Embed / Geocode',
              ready: Boolean(integrationsStatus?.googleMapsKeyConfigured),
              detail: integrationsStatus?.googleMapsKeyConfigured
                ? 'Maps Key Aktif (+ OSM Proxy)'
                : 'Menggunakan OSM Proxy Gratis',
            },
          ].map((item) => (
            <div
              key={item.label}
              className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--text-main)]">{item.label}</span>
                {item.ready ? (
                  <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle size={15} className="text-amber-400 shrink-0" />
                )}
              </div>
              <span
                className={cn(
                  'text-[11px] font-semibold',
                  item.ready ? 'text-emerald-400' : 'text-amber-400'
                )}
              >
                {item.detail}
              </span>
            </div>
          ))}
        </div>

        {/* Konfigurasi & Uji Kirim Email (SMTP) — tanpa input password/API key di browser */}
        <div className="mt-4 pt-4 border-t border-[var(--border-main)] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-black text-[var(--text-main)] flex items-center gap-1.5">
                  <Mail size={15} className="text-emerald-400" />
                  Konfigurasi &amp; Uji Kirim Email (SMTP)
                </h4>
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                    integrationsStatus?.emailProvider &&
                      integrationsStatus.emailProvider !== 'none' &&
                      integrationsStatus.emailProvider !== 'smtp_node_only'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : integrationsStatus?.emailProvider === 'smtp_node_only'
                        ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                        : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  )}
                >
                  {integrationsStatus?.emailProvider === 'resend'
                    ? 'Resend HTTPS'
                    : integrationsStatus?.emailProvider === 'brevo'
                      ? 'Brevo HTTPS'
                      : integrationsStatus?.emailProvider === 'smtp'
                        ? 'Nodemailer SMTP'
                        : integrationsStatus?.emailProvider === 'smtp_node_only'
                          ? 'SMTP Siap (Node)'
                          : 'Belum Lengkap'}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Kredensial SMTP dan API key hanya dibaca dari variabel lingkungan server agar aman.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleVerifySmtp()}
              disabled={verifyingSmtp}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck size={14} className={verifyingSmtp ? 'animate-pulse' : ''} />
              {verifyingSmtp ? 'Memverifikasi...' : 'Verifikasi Koneksi'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">Host &amp; Port</span>
              <span className="font-mono font-bold text-[var(--text-main)]">
                {integrationsStatus?.smtpHost
                  ? `${integrationsStatus.smtpHost}:${integrationsStatus.smtpPort || 465}`
                  : integrationsStatus?.emailProvider === 'resend'
                    ? 'api.resend.com:443'
                    : integrationsStatus?.emailProvider === 'brevo'
                      ? 'api.brevo.com:443'
                      : 'Belum diatur'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">Keamanan Transport</span>
              <span className="font-bold text-[var(--text-main)]">
                {integrationsStatus?.emailProvider === 'resend' || integrationsStatus?.emailProvider === 'brevo'
                  ? 'HTTPS / TLS 443'
                  : integrationsStatus?.smtpHost
                    ? integrationsStatus.smtpSecure
                      ? 'SSL/TLS (Implisit)'
                      : 'STARTTLS'
                    : 'Belum aktif'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] min-w-0">
              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">Pengirim (From)</span>
              <span className="font-mono text-[11px] font-bold text-[var(--text-main)] truncate block">
                {integrationsStatus?.smtpFrom || 'Belum diatur'}
              </span>
            </div>
          </div>

          {Array.isArray(integrationsStatus?.smtpMissingFields) &&
            integrationsStatus.smtpMissingFields.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-300 space-y-1">
                <p className="font-bold">
                  Variabel server belum lengkap: {integrationsStatus.smtpMissingFields.join(', ')}
                </p>
                <p className="text-amber-200/80">
                  Untuk Gmail, gunakan App Password 16 karakter pada server. Pada deployment Cloudflare Workers, gunakan <span className="font-mono">RESEND_API_KEY</span> atau <span className="font-mono">BREVO_API_KEY</span> sebagai relay HTTPS.
                </p>
              </div>
            )}

          {integrationsStatus?.emailProvider === 'smtp_node_only' && (
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-300">
              Variabel SMTP sudah lengkap untuk server Node/Express. Pada Cloudflare Workers, tambahkan <span className="font-mono font-bold">RESEND_API_KEY</span> atau <span className="font-mono font-bold">BREVO_API_KEY</span> di secrets server agar pengiriman email otomatis berjalan tanpa fallback <span className="font-mono">mailto:</span>.
            </div>
          )}

          <form onSubmit={handleSendTestEmail} className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={smtpTestEmail}
              onChange={(e) => setSmtpTestEmail(e.target.value)}
              placeholder="Alamat email tujuan uji coba..."
              className="flex-1 h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <button
              type="submit"
              disabled={sendingTestEmail}
              className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-emerald-500/40 hover:bg-emerald-600 hover:text-white text-emerald-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Send size={13} className={sendingTestEmail ? 'animate-pulse' : ''} />
              {sendingTestEmail ? 'Mengirim...' : 'Kirim Uji Coba'}
            </button>
          </form>

          {smtpFeedback && (
            <div
              className={cn(
                'p-3 rounded-xl border text-xs flex items-start gap-2',
                smtpFeedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              )}
            >
              {smtpFeedback.ok ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-bold">{smtpFeedback.title}</p>
                <p className="text-[11px] opacity-90 mt-0.5">{smtpFeedback.message}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* WAF CYBER DEFENSE & LIVE TELEMETRY CENTER */}
      <div className="bg-gradient-to-br from-rose-950/40 via-zinc-950 to-[var(--bg-card)] border-2 border-rose-500/30 rounded-3xl p-6 shadow-2xl relative overflow-hidden space-y-6">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 relative z-10 border-b border-rose-500/20 pb-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white flex items-center gap-1.5 shadow-md shadow-rose-600/30">
                <ShieldAlert size={14} /> Web Application Firewall (WAF)
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Pemantauan Real-Time Aktif
              </span>
              <span className={cn(
                "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border",
                wafStats?.defenseMode === 'under_attack' 
                  ? "bg-rose-500/30 text-rose-300 border-rose-500" 
                  : wafStats?.defenseMode === 'high_alert'
                  ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                  : "bg-blue-500/20 text-blue-300 border-blue-500/40"
              )}>
                Mode: {wafStats?.defenseMode === 'under_attack' ? 'UNDER ATTACK SHIELD' : (wafStats?.defenseMode || 'HIGH_ALERT').toUpperCase()}
              </span>
            </div>

            <h2 className="text-xl md:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
              <ShieldAlert className="text-rose-400 shrink-0" size={24} />
              Pusat Keamanan Server &amp; WAF (Real-Time)
            </h2>
            <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
              Seluruh angka di bawah berasal langsung dari middleware WAF server Caruban Core yang memfilter request berbahaya, membatasi banjir trafik (rate-limit), dan mengelola blokir IP aktif.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <select
              value={wafStats?.defenseMode || 'high_alert'}
              disabled={loadingWaf}
              onChange={(e) => void handleToggleShield(e.target.value as 'normal' | 'high_alert' | 'under_attack')}
              aria-label="Mode Pertahanan WAF"
              className="h-10 px-3 rounded-2xl bg-zinc-900 border border-zinc-700 text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-rose-500/50 cursor-pointer disabled:opacity-50"
            >
              <option value="normal">Mode: Normal</option>
              <option value="high_alert">Mode: High Alert</option>
              <option value="under_attack">Mode: Under Attack</option>
            </select>

            <button
              type="button"
              onClick={() => void handleRefreshTelemetry()}
              disabled={loadingWaf}
              className="h-10 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loadingWaf ? 'animate-spin' : ''} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void handleResetWafStats()}
              disabled={isResettingStats}
              className="h-10 px-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs uppercase tracking-wider border border-zinc-700 active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isResettingStats ? <RefreshCw size={14} className="animate-spin" /> : <Activity size={14} />}
              Reset Counter
            </button>
          </div>
        </div>

        {/* 4 Live Telemetry Metrics Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 relative z-10">
          <div className="p-4 rounded-2xl bg-black/50 border border-rose-500/20 space-y-1">
            <div className="flex items-center justify-between text-zinc-400 text-[10px] font-black uppercase">
              <span>Total Serangan Dicegah</span>
              <ShieldAlert size={14} className="text-rose-400" />
            </div>
            <div className="text-2xl md:text-3xl font-black text-rose-400 font-mono">
              {Number(wafStats?.totalAttacksBlocked ?? 0).toLocaleString('id-ID')}
            </div>
            <span className="text-[10px] text-zinc-500 block">
              Dari {Number(wafStats?.totalRequestsHandled ?? 0).toLocaleString('id-ID')} request masuk
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-black/50 border border-rose-500/20 space-y-1">
            <div className="flex items-center justify-between text-zinc-400 text-[10px] font-black uppercase">
              <span>HTTP Flood / DDoS Blocked</span>
              <Activity size={14} className="text-amber-400" />
            </div>
            <div className="text-2xl md:text-3xl font-black text-amber-400 font-mono">
              {Number(wafStats?.totalFloodAttempts ?? 0).toLocaleString('id-ID')}
            </div>
            <span className="text-[10px] text-zinc-500 block">Ditolak via Sliding-Window Rate Limit</span>
          </div>

          <div className="p-4 rounded-2xl bg-black/50 border border-rose-500/20 space-y-1">
            <div className="flex items-center justify-between text-zinc-400 text-[10px] font-black uppercase">
              <span>Scanner &amp; Probes Terblokir</span>
              <Globe size={14} className="text-blue-400" />
            </div>
            <div className="text-2xl md:text-3xl font-black text-blue-400 font-mono">
              {Number(wafStats?.totalScannerProbes ?? 0).toLocaleString('id-ID')}
            </div>
            <span className="text-[10px] text-zinc-500 block">Bot, sqlmap, nikto &amp; path exploit</span>
          </div>

          <div className="p-4 rounded-2xl bg-black/50 border border-rose-500/20 space-y-1">
            <div className="flex items-center justify-between text-zinc-400 text-[10px] font-black uppercase">
              <span>Brute-Force Login Dicegah</span>
              <Ban size={14} className="text-emerald-400" />
            </div>
            <div className="text-2xl md:text-3xl font-black text-emerald-400 font-mono">
              {Number(wafStats?.totalBruteForceBlocked ?? 0).toLocaleString('id-ID')}
            </div>
            <span className="text-[10px] text-zinc-500 block">Terkunci otomatis via server guard</span>
          </div>
        </div>

        {/* IP Blacklist & Manual Ban Control */}
        <div className="p-4 rounded-2xl bg-black/40 border border-rose-500/20 relative z-10 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase text-rose-400 flex items-center gap-1.5">
                <Ban size={14} /> Daftar IP Terblokir (Dynamic IP Banlist)
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300">
                {wafStats?.bannedIpsCount || 0} IP Terisolasi
              </span>
            </div>
            <span className="text-[11px] text-zinc-400">
              Blokir otomatis maupun manual langsung diterapkan pada server.
            </span>
          </div>

          <form onSubmit={handleManualBanIp} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={manualBanIp}
              onChange={(e) => setManualBanIp(e.target.value)}
              placeholder="Alamat IP (mis. 203.0.113.10)"
              className="sm:col-span-3 h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none focus:ring-2 focus:ring-rose-500/50"
            />
            <input
              type="text"
              value={manualBanReason}
              onChange={(e) => setManualBanReason(e.target.value)}
              placeholder="Alasan pemblokiran..."
              className="sm:col-span-5 h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-rose-500/50"
            />
            <select
              value={manualBanMinutes}
              onChange={(e) => setManualBanMinutes(e.target.value)}
              className="sm:col-span-2 h-9 px-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white focus:outline-none"
            >
              <option value="15">15 Menit</option>
              <option value="60">1 Jam</option>
              <option value="360">6 Jam</option>
              <option value="1440">24 Jam</option>
            </select>
            <button
              type="submit"
              disabled={isBanningIp}
              className="sm:col-span-2 h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Ban size={13} />
              <span>{isBanningIp ? 'Memblokir...' : 'Blokir IP'}</span>
            </button>
          </form>

          {wafStats?.bannedIpsList && wafStats.bannedIpsList.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2 font-bold">IP Penyerang</th>
                    <th className="py-2 font-bold">Alasan Pemblokiran</th>
                    <th className="py-2 font-bold">Jumlah Upaya</th>
                    <th className="py-2 font-bold">Masa Karantina</th>
                    <th className="py-2 text-right font-bold">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono">
                  {wafStats.bannedIpsList.map((ban: any, idx: number) => (
                    <tr key={idx} className="hover:bg-rose-500/5">
                      <td className="py-2 font-bold text-rose-400">{ban.ip}</td>
                      <td className="py-2 text-zinc-300 font-sans">{ban.reason}</td>
                      <td className="py-2 text-amber-300">{ban.attackCount}x</td>
                      <td className="py-2 text-zinc-400">{ban.expiresInSeconds} detik</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleUnbanIp(ban.ip)}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-[10px] transition-all cursor-pointer"
                        >
                          Buka Blokir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-3 px-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-emerald-400" />
                Tidak ada alamat IP yang sedang diblokir saat ini.
              </span>
              <span className="text-[10px] text-zinc-500 font-mono">Status: Terkendali</span>
            </div>
          )}

          {/* Recent Live Attack Events Log */}
          {Array.isArray(wafStats?.recentAttackEvents) && wafStats.recentAttackEvents.length > 0 && (
            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400">
                Kejadian Keamanan Terbaru ({wafStats.recentAttackEvents.length})
              </span>
              <div className="overflow-x-auto max-h-48 overflow-y-auto">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-500">
                      <th className="py-1.5 font-bold">Waktu</th>
                      <th className="py-1.5 font-bold">IP</th>
                      <th className="py-1.5 font-bold">Jalur</th>
                      <th className="py-1.5 font-bold">Keterangan</th>
                      <th className="py-1.5 font-bold">Tingkat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50 font-mono">
                    {wafStats.recentAttackEvents.slice(0, 15).map((evt: any) => (
                      <tr key={evt.id} className="hover:bg-white/5">
                        <td className="py-1.5 text-zinc-400 whitespace-nowrap">
                          {new Date(evt.timestamp).toLocaleTimeString('id-ID')}
                        </td>
                        <td className="py-1.5 text-rose-300">{evt.ip}</td>
                        <td className="py-1.5 text-zinc-300 max-w-[160px] truncate">{evt.path}</td>
                        <td className="py-1.5 text-zinc-300 font-sans">{evt.reason}</td>
                        <td className="py-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-bold">
                            {evt.severity}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. SECURITY HEALTH SCORE CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Overall Health Score */}
        <div className="p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)]">
              Skor Kesehatan Keamanan
            </span>
            <div className={cn(
              "w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs",
              healthScore >= 80 ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
              healthScore >= 60 ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
              "bg-red-500/10 text-red-400 border border-red-500/20"
            )}>
              <ShieldCheck size={16} />
            </div>
          </div>

          <div className="my-4">
            <div className="flex items-baseline gap-2">
              <span className={cn(
                "text-4xl md:text-5xl font-black tracking-tight",
                healthScore >= 80 ? "text-emerald-400" :
                healthScore >= 60 ? "text-amber-400" :
                "text-red-400"
              )}>
                {healthScore}
              </span>
              <span className="text-sm font-bold text-[var(--text-muted)]">/ 100</span>
            </div>
            <p className="text-xs font-semibold text-[var(--text-main)] mt-1">
              {healthScore >= 80 ? 'Kondisi Keamanan Sangat Baik' :
               healthScore >= 60 ? 'Perlu Perhatian: Audit PC/PAC' :
               'Kritis: Lakukan Penguatan Sandi'}
            </p>
          </div>

          <div className="w-full bg-[var(--bg-app)] h-2 rounded-full overflow-hidden border border-[var(--border-main)]">
            <div 
              className={cn(
                "h-full transition-all duration-700",
                healthScore >= 80 ? "bg-emerald-500" :
                healthScore >= 60 ? "bg-amber-500" :
                "bg-red-500"
              )}
              style={{ width: `${healthScore}%` }}
            />
          </div>
        </div>

        {/* PII Encryption Status (Tingkat Tinggi) */}
        <div className="p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)]">
              Enkripsi Data PII At-Rest
            </span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center">
              <Lock size={16} />
            </div>
          </div>

          <div className="my-4">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black text-white">AES-256</span>
              <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                Active
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Data anggota dienkripsi sebelum disimpan ke Firestore.
            </p>
          </div>

          <div className="text-[11px] font-bold text-blue-400 flex items-center gap-1.5 pt-2 border-t border-[var(--border-main)]">
            <ShieldCheck size={13} className="text-emerald-400" /> Kunci Sektoral Terlindungi
          </div>
          
          <button 
            onClick={handleDeepEncryptionAudit}
            disabled={loadingDeepAudit}
            className="mt-3 w-full py-2 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 text-[10px] font-black uppercase tracking-wider border border-blue-500/20 transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            {loadingDeepAudit ? <RefreshCw size={12} className="animate-spin" /> : <Database size={12} />}
            Audit Enkripsi Mendalam
          </button>
        </div>

        {/* Audit Results Overlay / Modal Simulation */}
        <AnimatePresence>
          {deepAudit && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="md:col-span-4 p-6 rounded-3xl bg-black/80 border border-blue-500/40 shadow-2xl backdrop-blur-xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <FileLock2 className="text-blue-400" /> Laporan Audit Enkripsi Tingkat Tinggi
                </h3>
                <button onClick={() => setDeepAudit(null)} className="p-2 rounded-full hover:bg-white/10 text-zinc-400">
                  <XCircle size={20} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {Object.entries(deepAudit.collections).map(([name, stats]: [string, any]) => (
                  <div key={name} className="p-4 rounded-2xl bg-zinc-900/50 border border-zinc-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-zinc-400">{name}</span>
                      {stats.health === 'HEALTHY' ? (
                        <CheckCircle2 size={14} className="text-emerald-400" />
                      ) : (
                        <AlertTriangle size={14} className="text-amber-400" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500">Terenkripsi:</span>
                        <span className="text-emerald-400 font-mono font-bold">{stats.encrypted}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500">Plaintext:</span>
                        <span className={cn("font-mono font-bold", stats.plain > 0 ? "text-rose-400" : "text-zinc-400")}>{stats.plain}</span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full bg-black/40 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-emerald-500" 
                        style={{ width: `${stats.totalScanned > 0 ? Math.round((stats.encrypted / stats.totalScanned) * 100) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {deepAudit.anomalies.length > 0 && (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                  <span className="text-[10px] font-black uppercase text-rose-400 flex items-center gap-1.5">
                    <AlertOctagon size={14} /> Anomali Integritas Ditemukan
                  </span>
                  <ul className="list-disc list-inside text-xs text-rose-200 space-y-1">
                    {deepAudit.anomalies.map((a: string, i: number) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Deep Integrity Scan Center */}
        <div className="md:col-span-2 p-6 rounded-3xl bg-gradient-to-br from-teal-950/20 via-[var(--bg-card)] to-[var(--bg-card)] border border-teal-500/30 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between relative z-10">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-teal-400">
                Pusat Analisis Integritas Sistem
              </span>
              <h3 className="text-lg font-black text-white">Deep Security Integrity Scan</h3>
            </div>
            <button
              onClick={handleRunIntegrityCheck}
              disabled={isScanning}
              className={cn(
                "px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-wider transition-all active:scale-95 flex items-center gap-2",
                isScanning 
                  ? "bg-zinc-800 text-zinc-500 cursor-not-allowed" 
                  : "bg-teal-600 hover:bg-teal-500 text-white shadow-lg shadow-teal-600/20"
              )}
            >
              {isScanning ? <RefreshCw size={14} className="animate-spin" /> : <ScanLine size={14} />}
              {isScanning ? 'Menganalisis...' : 'Jalankan Pemindaian'}
            </button>
          </div>

          <div className="mt-4 space-y-3 relative z-10">
            {!scanResult && !isScanning && (
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-black/20 border border-white/5 text-[11px] text-zinc-400 italic">
                <Search size={16} />
                Belum ada data pemindaian mendalam. Klik tombol untuk memulai audit.
              </div>
            )}

            {isScanning && (
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-xs text-teal-300 font-semibold">
                <RefreshCw size={15} className="animate-spin shrink-0" />
                <span>Memeriksa akun pengguna, log audit, status server, dan integrasi secara langsung...</span>
              </div>
            )}

            {scanResult && (
              <div className="space-y-2 animate-fadeIn">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-black border border-emerald-500/30">
                    {scanResult.summary.totalUsers} PENGGUNA
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-400 text-[9px] font-black border border-blue-500/30">
                    {scanResult.summary.encryptedLogs} LOG
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[9px] font-black border border-rose-500/30">
                    {scanResult.summary.threatsMitigated} ANOMALI
                  </span>
                </div>
                
                {scanResult.alerts.length > 0 ? (
                  <div className="max-h-24 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                    {scanResult.alerts.slice(0, 2).map((alert: any, i: number) => (
                      <div key={i} className="flex items-start gap-2 p-2 rounded-xl bg-rose-500/5 border border-rose-500/20 text-[10px]">
                        <AlertTriangle size={12} className={cn(
                          "shrink-0 mt-0.5",
                          alert.severity === 'CRITICAL' ? "text-red-500" : "text-amber-500"
                        )} />
                        <span className="text-zinc-300">
                          <strong className="text-rose-400">[{alert.module}]</strong> {alert.message}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 p-2 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-[10px] text-emerald-400 font-bold">
                    <CheckCircle2 size={12} /> Integritas sistem optimal.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. MODUL REKOMENDASI PENGUATAN PASSWORD KHUSUS AKUN PC & PAC */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-6 shadow-xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20">
                Pimpinan Cabang & Anak Cabang
              </span>
              <span className="text-xs text-[var(--text-muted)]">Audit Akun PC / PAC</span>
            </div>
            <h2 className="text-lg md:text-xl font-black text-[var(--text-main)] mt-1 flex items-center gap-2">
              <KeyRound className="text-amber-400" size={20} />
              Modul Rekomendasi Penguatan Password Akun PC / PAC
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Pemantauan kepatuhan kata sandi dan tindakan remediasi khusus akun Pimpinan Cabang (PC) dan Pimpinan Anak Cabang (PAC).
            </p>
          </div>

          <button
            onClick={handleBroadcastPCPACPolicy}
            disabled={isBroadcasting}
            className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider shadow-md shadow-amber-500/20 active:scale-95 transition-all flex items-center gap-2 self-start md:self-auto disabled:opacity-50"
          >
            {isBroadcasting ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Bell size={14} />
            )}
            Siarkan Peringatan Khusus Akun PC & PAC
          </button>
        </div>

        {/* Interactive Strong Password Generator Tool for PC/PAC */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/5 via-amber-500/10 to-transparent border border-amber-500/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-bold text-xs text-amber-400 flex items-center gap-1.5">
              <KeyRound size={14} /> Generator Saran Password Standar Pimpinan IPNU & IPPNU
            </span>
            <p className="text-[11px] text-zinc-300">
              Hasilkan kombinasi password berkekuatan tinggi (15 karakter acak + simbol) untuk dibagikan kepada pengurus PC/PAC.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {generatedPassword && (
              <div className="px-3 py-2 rounded-xl bg-black/60 border border-amber-500/30 font-mono text-xs text-white tracking-widest font-bold">
                {generatedPassword}
              </div>
            )}
            <button
              onClick={handleGenerateStrongPassword}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs transition-all active:scale-95"
            >
              Hasilkan Sandi Acak
            </button>
            {generatedPassword && (
              <button
                onClick={handleCopyGeneratedPassword}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all flex items-center gap-1"
                title="Salin kata sandi"
              >
                {copiedPassword ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                {copiedPassword ? 'Tersalin' : 'Salin'}
              </button>
            )}
          </div>
        </div>

        {/* Specific PC/PAC Users Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-main)] text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                <th className="pb-3 px-3">Nama & Instansi Pimpinan</th>
                <th className="pb-3 px-3">Peran (Role)</th>
                <th className="pb-3 px-3">Terakhir Ganti Password</th>
                <th className="pb-3 px-3">Tingkat Risiko</th>
                <th className="pb-3 px-3 text-right">Aksi Remediasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {pcPacUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    Belum ada akun dengan peran PC atau PAC terdaftar.
                  </td>
                </tr>
              ) : (
                pcPacUsers.map((u) => {
                  const { days, isOverdue, isWarning, dateStr } = getPasswordAgeDays(u);
                  const sending = isSendingResetEmail[u.id];

                  return (
                    <tr key={u.id} className="hover:bg-[var(--bg-app)]/50 transition-colors">
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-[var(--text-main)]">{u.displayName || 'Pimpinan Tanpa Nama'}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">{u.email || '-'}</div>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className={cn(
                          "px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider",
                          u.role === 'PC' 
                            ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" 
                            : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                        )}>
                          {u.role === 'PC' ? 'Pimpinan Cabang (PC)' : 'Pimpinan Anak Cabang (PAC)'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-[var(--text-main)]">
                        {dateStr 
                          ? `${days} hari lalu (${new Date(dateStr).toLocaleDateString('id-ID')})`
                          : 'Belum pernah dicatat (Perlu reset)'}
                      </td>
                      <td className="py-3.5 px-3">
                        {isOverdue ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-500/20 text-red-300 border border-red-500/30 flex items-center gap-1.5 w-max">
                            <XCircle size={12} /> Wajib Ganti (&gt;90 Hari)
                          </span>
                        ) : isWarning ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1.5 w-max">
                            <AlertTriangle size={12} /> Mendekati Batas ({days} Hari)
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 w-max">
                            <CheckCircle2 size={12} /> Kondisi Aman ({days} Hari)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <button
                          onClick={() => handleSendResetEmail(u)}
                          disabled={sending || !u.email}
                          className={cn(
                            "px-3 py-1.5 rounded-xl font-bold text-[11px] transition-all inline-flex items-center gap-1.5 border active:scale-95 disabled:opacity-50",
                            isOverdue
                              ? "bg-red-600 hover:bg-red-500 text-white border-red-500 shadow-md shadow-red-600/20"
                              : "bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border-main)]"
                          )}
                          title="Kirim link pembaruan password resmi via Firebase Auth"
                        >
                          {sending ? (
                            <RefreshCw size={12} className="animate-spin" />
                          ) : (
                            <Send size={12} />
                          )}
                          Kirim Link Reset
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 4 Panduan Pokok Penguatan Password PC/PAC */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 text-xs">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
            <span className="font-bold text-amber-400 block text-xs flex items-center gap-1">
              <CheckCircle2 size={13} /> 1. Entropi 12-16 Karakter
            </span>
            <p className="text-[11px] text-[var(--text-muted)]">
              Kombinasikan huruf kapital, huruf kecil, angka acak, serta tanda baca (@, #, $, *).
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
            <span className="font-bold text-amber-400 block text-xs flex items-center gap-1">
              <CheckCircle2 size={13} /> 2. Rotasi Wajib 90 Hari
            </span>
            <p className="text-[11px] text-[var(--text-muted)]">
              Akun PC dan PAC memegang hak kelola anggota wilayah sehingga wajib berganti kata sandi per triwulan.
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
            <span className="font-bold text-amber-400 block text-xs flex items-center gap-1">
              <CheckCircle2 size={13} /> 3. Anti Nama Wilayah
            </span>
            <p className="text-[11px] text-[var(--text-muted)]">
              Dilarang menggunakan nama kecamatan (misal: "arjawinangun123" atau "plumbon2026").
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
            <span className="font-bold text-amber-400 block text-xs flex items-center gap-1">
              <CheckCircle2 size={13} /> 4. Isolasi Kredensial
            </span>
            <p className="text-[11px] text-[var(--text-muted)]">
              Jangan samakan password akun Caruban Core dengan password email pribadi atau medsos.
            </p>
          </div>
        </div>
      </div>

      {/* 4. PEMINDAI AKTIVITAS LOGIN MENCURIGAKAN (REAL-TIME SCANNER) */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-6 shadow-xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center gap-1">
                <Radio size={10} className="text-emerald-400" /> Pemindaian Real-Time
              </span>
              <span className="text-xs text-[var(--text-muted)]">Pencegahan Akses Ilegal & Brute Force</span>
            </div>
            <h2 className="text-lg md:text-xl font-black text-[var(--text-main)] mt-1 flex items-center gap-2">
              <AlertOctagon className="text-rose-400" size={20} />
              Daftar Aktivitas Login & Akses Sensitif yang Dipindai Secara Real-Time
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Setiap percobaan login gagal, upaya manipulasi otorisasi, atau akses tidak sah langsung dipindai dan diamankan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'SUSPICIOUS', 'FAILED', 'BLOCKED'] as const).map(filterKey => (
              <button
                key={filterKey}
                onClick={() => setLogFilter(filterKey)}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold transition-all",
                  logFilter === filterKey
                    ? "bg-rose-600 text-white shadow-md shadow-rose-600/20"
                    : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                )}
              >
                {filterKey === 'ALL' ? 'Semua Log' :
                 filterKey === 'SUSPICIOUS' ? 'Mencurigakan' :
                 filterKey === 'FAILED' ? 'Login Gagal' : 'Diblokir'}
              </button>
            ))}
          </div>
        </div>

        {/* Search input for logs */}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchLogTerm}
            onChange={(e) => setSearchLogTerm(e.target.value)}
            placeholder="Cari aksi (LOGIN, AUTH, PASSWORD), email tersamar, atau status..."
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-rose-500"
          />
        </div>

        {/* Logs list with Middleware-Protected Decryption */}
        {loadingLogs ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
            <RefreshCw size={24} className="animate-spin text-rose-400" />
            <span className="text-xs font-bold">Menghubungkan pemindai real-time Firestore...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)] rounded-2xl bg-[var(--bg-app)]/50 border border-dashed border-[var(--border-main)]">
            Tidak ada aktivitas mencurigakan yang terdeteksi dalam kriteria pencarian saat ini.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredLogs.map((log) => {
              const decryptedResult = decryptedLogs[log.id || ''];
              const isDecrypted = Boolean(decryptedResult && decryptedResult.authorized && decryptedResult.payload);
              const isDenied = Boolean(decryptedResult && !decryptedResult.authorized);

              const formattedDate = log.timestamp?.toDate 
                ? log.timestamp.toDate().toLocaleString('id-ID') 
                : new Date().toLocaleString('id-ID');

              return (
                <div 
                  key={log.id} 
                  className={cn(
                    "p-4 rounded-2xl border transition-all space-y-3",
                    log.status === 'BLOCKED' ? "bg-red-500/5 border-red-500/30" :
                    log.status === 'FAILED' ? "bg-amber-500/5 border-amber-500/30" :
                    "bg-[var(--bg-app)]/80 border-[var(--border-main)]"
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn(
                        "px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider",
                        log.status === 'BLOCKED' ? "bg-red-600 text-white" :
                        log.status === 'FAILED' ? "bg-amber-600 text-white" :
                        log.status === 'WARNING' ? "bg-yellow-500 text-black" :
                        "bg-emerald-600 text-white"
                      )}>
                        {log.status}
                      </span>
                      <span className="font-mono text-xs font-bold text-[var(--text-main)]">
                        {log.action}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        Modul: <strong>{log.module}</strong>
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        Akun: <strong className="font-mono">{log.userEmailMasked || 'anonim'}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[10px] text-[var(--text-muted)] font-mono">
                        {formattedDate}
                      </span>
                      <button
                        onClick={() => handleToggleDecrypt(log)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 border active:scale-95",
                          isDecrypted
                            ? "bg-blue-600 text-white border-blue-500"
                            : "bg-[var(--bg-card)] hover:bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border-[var(--border-main)]"
                        )}
                        title="Dekripsi muatan log menggunakan middleware otorisasi admin/developer"
                      >
                        {isDecrypted ? <EyeOff size={11} /> : <Eye size={11} />}
                        {isDecrypted ? 'Tutup Dekripsi' : 'Dekripsi (Admin/Dev)'}
                      </button>
                    </div>
                  </div>

                  {/* Raw AES-256 Ciphertext & HMAC view */}
                  {!isDecrypted && (
                    <div className="p-2.5 rounded-xl bg-black/30 border border-white/5 space-y-1 font-mono text-[10px] text-zinc-400">
                      <div className="truncate">
                        <span className="text-zinc-500">AES-256 Cipher: </span>
                        <span className="text-blue-300">{log.cipherPayload.slice(0, 75)}...</span>
                      </div>
                      <div className="truncate">
                        <span className="text-zinc-500">HMAC-SHA256: </span>
                        <span className="text-emerald-400">{log.integrityHash || 'Terverifikasi Kriptografis'}</span>
                      </div>
                    </div>
                  )}

                  {/* Middleware Access Denied Warning */}
                  {isDenied && (
                    <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-xs flex items-center gap-2">
                      <Lock size={14} className="text-red-400 shrink-0" />
                      <span>{decryptedResult.error || "Akses Ditolak: Hanya admin atau developer yang dapat melihat data dekripsi."}</span>
                    </div>
                  )}

                  {/* Decrypted Payload (Authorized Middleware Output) */}
                  <AnimatePresence>
                    {isDecrypted && decryptedResult.payload && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="p-3.5 rounded-xl bg-black/60 border border-blue-500/40 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between border-b border-white/10 pb-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
                            <Lock size={12} /> Muatan Terdekripsi (Otorisasi: {currentRole || 'Admin'})
                          </span>
                          {decryptedResult.isTampered ? (
                            <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[9px] font-black flex items-center gap-1">
                              <XCircle size={10} /> PERINGATAN: Integritas HMAC Tidak Cocok! Log Dimanipulasi!
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-black flex items-center gap-1">
                              <CheckCircle2 size={10} /> HMAC Verified: 100% Otentik Tanpa Manipulasi
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                          <div>
                            <span className="text-zinc-400">User Email Asli: </span>
                            <span className="text-white font-bold">{decryptedResult.payload.userEmail || '-'}</span>
                          </div>
                          <div>
                            <span className="text-zinc-400">User ID: </span>
                            <span className="text-white">{decryptedResult.payload.userId || '-'}</span>
                          </div>
                          <div>
                            <span className="text-zinc-400">Peran Pengguna: </span>
                            <span className="text-amber-400 font-bold">{decryptedResult.payload.role || '-'}</span>
                          </div>
                          <div>
                            <span className="text-zinc-400">Catatan/Alasan: </span>
                            <span className="text-zinc-200">{decryptedResult.payload.reason || 'Normal Activity'}</span>
                          </div>
                          <div className="col-span-1 sm:col-span-2 truncate">
                            <span className="text-zinc-400">Client User-Agent: </span>
                            <span className="text-zinc-300">{decryptedResult.payload.userAgent || '-'}</span>
                          </div>
                          {decryptedResult.payload.metadata && Object.keys(decryptedResult.payload.metadata).length > 0 && (
                            <div className="col-span-1 sm:col-span-2 bg-black/40 p-2 rounded-lg mt-1">
                              <span className="text-zinc-400 block mb-1">Metadata Tambahan:</span>
                              <pre className="text-[10px] text-zinc-300 overflow-x-auto">
                                {JSON.stringify(decryptedResult.payload.metadata, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
