import React, { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Save,
  Copy,
  Check,
  RefreshCw,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import {
  DEFAULT_COMMISSION_SETTINGS,
  DEFAULT_PAYMENT_CONFIG,
  type BankAccountEntry,
  type EWalletEntry,
  type GatewayConfigStatus,
  type GatewayFeePayer,
  type MarketplaceCommissionSettings,
  type MarketplacePaymentConfig,
} from '../../types/marketplacePayment';

interface MarketplacePaymentSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userUid: string;
  currentConfig: MarketplacePaymentConfig | null;
  gatewayStatus: GatewayConfigStatus;
  onSaved: (config: MarketplacePaymentConfig) => void;
  onGatewayStatusUpdated?: (status: GatewayConfigStatus) => void;
}

export const MarketplacePaymentSettingsModal: React.FC<MarketplacePaymentSettingsModalProps> = ({
  isOpen,
  onClose,
  userUid,
  currentConfig,
  gatewayStatus,
  onSaved,
  onGatewayStatusUpdated,
}) => {
  const { showToast } = useToast();
  const [qrisMerchantName, setQrisMerchantName] = useState('');
  const [qrisPayload, setQrisPayload] = useState('');
  const [bankAccounts, setBankAccounts] = useState<BankAccountEntry[]>([]);
  const [eWallets, setEWallets] = useState<EWalletEntry[]>([]);
  const [codEnabled, setCodEnabled] = useState(true);
  const [instructions, setInstructions] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Commission & Kas Aplikasi rules (stored on server marketplace_payment_settings)
  const [commissionPercent, setCommissionPercent] = useState<string>('2');
  const [commissionCapRp, setCommissionCapRp] = useState<string>('0');
  const [exemptPcUnit, setExemptPcUnit] = useState<boolean>(true);
  const [gatewayFeePayer, setGatewayFeePayer] = useState<GatewayFeePayer>('buyer');

  const fallbackWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/marketplace/payment/webhook/xendit`
      : '';
  const xenditWebhookUrl = gatewayStatus.providers.xendit.webhookUrl || fallbackWebhookUrl;

  const handleRefreshGatewayStatus = async () => {
    if (isRefreshingStatus) return;
    setIsRefreshingStatus(true);
    try {
      const res = await authFetch('/api/marketplace/payment/config-status');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data.providers) {
        onGatewayStatusUpdated?.({
          activeProvider: data.activeProvider || 'manual',
          providers: data.providers,
          ...(data.commissionSettings ? { commissionSettings: data.commissionSettings } : {}),
        });
        if (data.commissionSettings) {
          setCommissionPercent(String(data.commissionSettings.commission_percent ?? 2));
          setCommissionCapRp(String(data.commissionSettings.commission_cap_rp ?? 0));
          setExemptPcUnit(Boolean(data.commissionSettings.exempt_pc_unit));
          setGatewayFeePayer(data.commissionSettings.gateway_fee_payer === 'seller' ? 'seller' : 'buyer');
        }
        showToast('Status koneksi gateway server diperbarui.', 'success');
      } else {
        showToast('Gagal memeriksa status server pembayaran.', 'error');
      }
    } catch {
      showToast('Tidak dapat menghubungi server pembayaran.', 'error');
    } finally {
      setIsRefreshingStatus(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!xenditWebhookUrl) return;
    try {
      await navigator.clipboard.writeText(xenditWebhookUrl);
      setCopiedWebhook(true);
      showToast('URL webhook Xendit disalin.', 'success');
      window.setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      showToast('Gagal menyalin URL webhook.', 'error');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setQrisMerchantName(currentConfig?.qrisMerchantName ?? DEFAULT_PAYMENT_CONFIG.qrisMerchantName ?? '');
    setQrisPayload(currentConfig?.qrisPayload ?? '');
    setBankAccounts(currentConfig?.bankAccounts ? currentConfig.bankAccounts.map((b) => ({ ...b })) : []);
    setEWallets(currentConfig?.eWallets ? currentConfig.eWallets.map((w) => ({ ...w })) : []);
    setCodEnabled(currentConfig?.codEnabled ?? true);
    setInstructions(currentConfig?.instructions ?? DEFAULT_PAYMENT_CONFIG.instructions ?? '');

    const initialComm = gatewayStatus.commissionSettings || DEFAULT_COMMISSION_SETTINGS;
    setCommissionPercent(String(initialComm.commission_percent ?? 2));
    setCommissionCapRp(String(initialComm.commission_cap_rp ?? 0));
    setExemptPcUnit(Boolean(initialComm.exempt_pc_unit ?? true));
    setGatewayFeePayer(initialComm.gateway_fee_payer === 'seller' ? 'seller' : 'buyer');

    let cancelled = false;
    authFetch('/api/marketplace/payment/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok || !data.settings) return;
        const s: MarketplaceCommissionSettings = data.settings;
        setCommissionPercent(String(s.commission_percent ?? 2));
        setCommissionCapRp(String(s.commission_cap_rp ?? 0));
        setExemptPcUnit(Boolean(s.exempt_pc_unit));
        setGatewayFeePayer(s.gateway_fee_payer === 'seller' ? 'seller' : 'buyer');
      })
      .catch(() => {
        // Keep defaults
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentConfig, gatewayStatus.commissionSettings]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const cleanedBanks = bankAccounts
        .map((b) => ({
          bank: b.bank.trim().slice(0, 40),
          accountNumber: b.accountNumber.trim().slice(0, 40),
          accountName: b.accountName.trim().slice(0, 100),
        }))
        .filter((b) => b.bank && b.accountNumber && b.accountName)
        .slice(0, 10);

      const cleanedWallets = eWallets
        .map((w) => ({
          provider: w.provider.trim().slice(0, 40),
          number: w.number.trim().slice(0, 30),
          accountName: w.accountName.trim().slice(0, 100),
        }))
        .filter((w) => w.provider && w.number && w.accountName)
        .slice(0, 10);

      const payload: MarketplacePaymentConfig = {
        qrisMerchantName: qrisMerchantName.trim().slice(0, 120),
        qrisPayload: qrisPayload.trim().slice(0, 1500),
        bankAccounts: cleanedBanks,
        eWallets: cleanedWallets,
        codEnabled,
        instructions: instructions.trim().slice(0, 1500),
        updatedAt: new Date().toISOString(),
        updatedBy: userUid,
      };

      const parsedPct = Number(commissionPercent);
      const parsedCap = Number(commissionCapRp);
      if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 25) {
        showToast('Persentase komisi platform harus di antara 0% sampai 25%.', 'error');
        setIsSaving(false);
        return;
      }
      if (!Number.isFinite(parsedCap) || parsedCap < 0 || parsedCap > 50_000_000) {
        showToast('Batas maksimal komisi per transaksi tidak valid.', 'error');
        setIsSaving(false);
        return;
      }

      const commRes = await authFetch('/api/marketplace/payment/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commission_percent: Math.round(parsedPct * 100) / 100,
          commission_cap_rp: Math.round(parsedCap),
          exempt_pc_unit: exemptPcUnit,
          gateway_fee_payer: gatewayFeePayer,
        }),
      });
      const commData = await commRes.json().catch(() => ({}));
      if (!commRes.ok || !commData?.ok) {
        showToast(
          commData?.error || 'Gagal menyimpan aturan komisi di server.',
          'error'
        );
        setIsSaving(false);
        return;
      }
      if (commData.settings) {
        onGatewayStatusUpdated?.({
          ...gatewayStatus,
          commissionSettings: commData.settings,
        });
      }

      await setDoc(doc(db, 'marketplace_payment_config', 'official'), payload);
      onSaved(payload);
      showToast('Pengaturan gateway & aturan komisi berhasil disimpan.', 'success');
      onClose();
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          'marketplace_payment_config/official',
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal menyimpan pengaturan pembayaran.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Keep default fallback
        }
        showToast(msg, 'error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="text-base font-black">Pengaturan Gateway Pembayaran</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Admin &amp; Developer — kelola saluran pembayaran resmi Marketplace Pimpinan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Read-only server gateway status & Xendit checklist */}
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[var(--text-main)]">Status Gateway Otomatis (Server)</p>
              <button
                type="button"
                onClick={handleRefreshGatewayStatus}
                disabled={isRefreshingStatus}
                className="h-7 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={11} className={cn(isRefreshingStatus && 'animate-spin')} />
                <span>Periksa Ulang</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-card)] border border-emerald-500/35">
                <div>
                  <span className="font-semibold block">Xendit Invoice</span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    Jalur utama sementara
                  </span>
                </div>
                {gatewayStatus.providers.xendit.configured ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={12} />
                    {gatewayStatus.providers.xendit.isProduction ? 'Terhubung (Live)' : 'Terhubung (Sandbox)'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    <AlertCircle size={12} /> Belum aktif
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)]">
                <div>
                  <span className="font-semibold block">Midtrans Snap</span>
                  <span className="text-[10px] text-[var(--text-muted)]">Cadangan sekunder</span>
                </div>
                {gatewayStatus.providers.midtrans.configured ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={12} />
                    {gatewayStatus.providers.midtrans.isProduction ? 'Terhubung (Live)' : 'Terhubung (Sandbox)'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--text-muted)]">
                    <AlertCircle size={12} /> Belum aktif
                  </span>
                )}
              </div>
            </div>

            {/* Xendit Readiness Checklist (no secret inputs in UI) */}
            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2">
              <p className="font-bold text-[11px] text-[var(--text-main)]">
                Checklist Konfigurasi Xendit (Secrets Server)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)]">
                  <span className="font-mono text-[10px]">XENDIT_SECRET_KEY</span>
                  {gatewayStatus.providers.xendit.configured ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[10px]">
                      Siap ({gatewayStatus.providers.xendit.isProduction ? 'Live' : 'Sandbox'})
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 font-bold text-[10px]">Belum diatur</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)]">
                  <span className="font-mono text-[10px]">XENDIT_CALLBACK_TOKEN</span>
                  {gatewayStatus.providers.xendit.webhookConfigured ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[10px]">Siap</span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 font-bold text-[10px]">Belum diatur</span>
                  )}
                </div>
              </div>
              {xenditWebhookUrl && (
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-[var(--text-muted)] block">
                    URL Webhook Invoice Xendit (tempel di Dashboard Xendit → Settings → Webhooks):
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={xenditWebhookUrl}
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] font-mono text-[10px] text-[var(--text-main)]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyWebhook}
                      className="h-8 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedWebhook ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedWebhook ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              )}
              <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                Kunci rahasia dan token callback wajib disimpan di panel <strong>Secrets / Environment Server</strong>, bukan di formulir aplikasi.
              </p>
            </div>
          </div>

          {/* Aturan Komisi & Kas Aplikasi */}
          <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-emerald-500/25 space-y-3">
            <div>
              <p className="font-bold text-[var(--text-main)]">Aturan Komisi & Kas Aplikasi</p>
              <p className="text-[10px] text-[var(--text-muted)]">
                Otomatis memotong komisi dari subtotal produk (tidak termasuk ongkir atau biaya layanan) ke Kas Caruban CORE.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-[11px] text-[var(--text-muted)] block">
                  Persentase Komisi Platform (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.1}
                  value={commissionPercent}
                  onChange={(e) => setCommissionPercent(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[11px] text-[var(--text-muted)] block">
                  Batas Maksimal Komisi / Transaksi (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={commissionCapRp}
                  onChange={(e) => setCommissionCapRp(e.target.value)}
                  placeholder="0 = tanpa batas"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] tabular-nums"
                />
                <span className="text-[10px] text-[var(--text-muted)] block">
                  Isi 0 jika tanpa batas maksimal.
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={exemptPcUnit}
                  onChange={(e) => setExemptPcUnit(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-emerald-600 rounded shrink-0"
                />
                <span className="leading-snug">
                  <strong className="block text-[11px] text-[var(--text-main)]">
                    Bebaskan Komisi Unit Resmi PC
                  </strong>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Khusus unit PC = 0%; unit PAC, PK, dan PR tetap kena {commissionPercent || '0'}%.
                  </span>
                </span>
              </label>
              <div className="space-y-1">
                <label className="font-semibold text-[11px] text-[var(--text-muted)] block">
                  Penanggung Biaya Gateway
                </label>
                <select
                  value={gatewayFeePayer}
                  onChange={(e) =>
                    setGatewayFeePayer(e.target.value === 'seller' ? 'seller' : 'buyer')
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                >
                  <option value="buyer">Pembeli (ditampilkan sebagai Biaya Layanan)</option>
                  <option value="seller">Ditanggung Penjual / Platform</option>
                </select>
                <span className="text-[10px] text-[var(--text-muted)] block">
                  Jika dibebankan ke pembeli, biaya Xendit/Midtrans tidak memotong komisi {commissionPercent || '0'}%.
                </span>
              </div>
            </div>
          </div>

          {/* QRIS */}
          <div className="space-y-2">
            <p className="font-bold text-[var(--text-main)]">Saluran QRIS</p>
            <input
              type="text"
              value={qrisMerchantName}
              onChange={(e) => setQrisMerchantName(e.target.value)}
              placeholder="Nama Merchant QRIS"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
            />
            <textarea
              rows={2}
              value={qrisPayload}
              onChange={(e) => setQrisPayload(e.target.value)}
              placeholder="Tempel string payload QRIS (EMVCo) atau tautan pembayaran resmi (https://...)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)] font-mono text-[11px]"
            />
          </div>

          {/* Bank Accounts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-bold text-[var(--text-main)]">Rekening Bank Transfer</p>
              <button
                type="button"
                onClick={() =>
                  setBankAccounts((prev) =>
                    prev.length >= 10
                      ? prev
                      : [...prev, { bank: 'BRI', accountNumber: '', accountName: '' }]
                  )
                }
                className="h-7 px-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={12} /> Tambah Rekening
              </button>
            </div>
            {bankAccounts.map((acc, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_1.4fr_auto] gap-2">
                <input
                  type="text"
                  value={acc.bank}
                  onChange={(e) =>
                    setBankAccounts((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, bank: e.target.value } : row))
                    )
                  }
                  placeholder="Nama Bank"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
                />
                <input
                  type="text"
                  value={acc.accountNumber}
                  onChange={(e) =>
                    setBankAccounts((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, accountNumber: e.target.value } : row))
                    )
                  }
                  placeholder="No. Rekening"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-mono"
                />
                <input
                  type="text"
                  value={acc.accountName}
                  onChange={(e) =>
                    setBankAccounts((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, accountName: e.target.value } : row))
                    )
                  }
                  placeholder="Atas Nama"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
                />
                <button
                  type="button"
                  onClick={() => setBankAccounts((prev) => prev.filter((_, i) => i !== idx))}
                  className="h-9 w-9 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center cursor-pointer"
                  aria-label="Hapus rekening"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {/* E-Wallets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-bold text-[var(--text-main)]">Akun E-Wallet</p>
              <button
                type="button"
                onClick={() =>
                  setEWallets((prev) =>
                    prev.length >= 10
                      ? prev
                      : [...prev, { provider: 'DANA', number: '', accountName: '' }]
                  )
                }
                className="h-7 px-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={12} /> Tambah E-Wallet
              </button>
            </div>
            {eWallets.map((w, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_1.4fr_auto] gap-2">
                <input
                  type="text"
                  value={w.provider}
                  onChange={(e) =>
                    setEWallets((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, provider: e.target.value } : row))
                    )
                  }
                  placeholder="DANA / GoPay / OVO"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
                />
                <input
                  type="text"
                  value={w.number}
                  onChange={(e) =>
                    setEWallets((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, number: e.target.value } : row))
                    )
                  }
                  placeholder="No. HP / ID"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-mono"
                />
                <input
                  type="text"
                  value={w.accountName}
                  onChange={(e) =>
                    setEWallets((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, accountName: e.target.value } : row))
                    )
                  }
                  placeholder="Atas Nama"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
                />
                <button
                  type="button"
                  onClick={() => setEWallets((prev) => prev.filter((_, i) => i !== idx))}
                  className="h-9 w-9 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center cursor-pointer"
                  aria-label="Hapus e-wallet"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {/* COD & Instructions */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={codEnabled}
                onChange={(e) => setCodEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
              <span className="font-bold">Aktifkan Bayar di Tempat (COD)</span>
            </label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Petunjuk pembayaran umum untuk pembeli..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-main)]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save size={14} />
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
