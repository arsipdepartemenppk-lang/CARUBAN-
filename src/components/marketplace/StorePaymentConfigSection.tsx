import React, { useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  QrCode,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import { uploadMedia } from '../../utils/uploadUtils';
import {
  getSafeQrisImageUrl,
  summarizeStorePaymentBadges,
} from '../../utils/storePaymentConfig';
import { useToast } from '../Toast';
import type {
  BankAccountEntry,
  EWalletEntry,
  StorePaymentConfig,
} from '../../types/marketplacePayment';

interface StorePaymentConfigSectionProps {
  value: StorePaymentConfig;
  onChange: (next: StorePaymentConfig) => void;
  userUid?: string;
}

const EWALLET_SUGGESTIONS = ['DANA', 'GoPay', 'OVO', 'ShopeePay', 'LinkAja'];

export const StorePaymentConfigSection: React.FC<StorePaymentConfigSectionProps> = ({
  value,
  onChange,
  userUid,
}) => {
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [isUploadingQris, setIsUploadingQris] = useState(false);

  const badges = summarizeStorePaymentBadges(value);
  const safeQrisImg = getSafeQrisImageUrl(value.qrisImageUrl);

  const handleUploadQrisImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userUid) return;
    if (!file.type.startsWith('image/')) {
      showToast('File QRIS harus berupa gambar JPG, PNG, atau WEBP.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Ukuran foto QRIS maksimal 5 MB.', 'error');
      return;
    }
    setIsUploadingQris(true);
    try {
      const uploadedUrl = await uploadMedia(file, 'marketplace', userUid);
      const safe = getSafeQrisImageUrl(uploadedUrl);
      if (!safe) {
        showToast('URL gambar QRIS tidak valid.', 'error');
        return;
      }
      onChange({ ...value, qrisImageUrl: safe });
      showToast('Foto QRIS toko berhasil diunggah.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah foto QRIS.', 'error');
    } finally {
      setIsUploadingQris(false);
    }
  };

  const handleAddBank = () => {
    if (value.bankAccounts.length >= 10) {
      showToast('Maksimal 10 rekening bank per toko.', 'info');
      return;
    }
    onChange({
      ...value,
      bankAccounts: [
        ...value.bankAccounts,
        { bank: '', accountNumber: '', accountName: '' },
      ],
    });
  };

  const handleUpdateBank = (
    idx: number,
    patch: Partial<BankAccountEntry>
  ) => {
    onChange({
      ...value,
      bankAccounts: value.bankAccounts.map((acc, i) =>
        i === idx ? { ...acc, ...patch } : acc
      ),
    });
  };

  const handleRemoveBank = (idx: number) => {
    onChange({
      ...value,
      bankAccounts: value.bankAccounts.filter((_, i) => i !== idx),
    });
  };

  const handleAddEWallet = () => {
    if (value.eWallets.length >= 10) {
      showToast('Maksimal 10 akun e-wallet per toko.', 'info');
      return;
    }
    onChange({
      ...value,
      eWallets: [
        ...value.eWallets,
        { provider: 'DANA', number: '', accountName: '' },
      ],
    });
  };

  const handleUpdateEWallet = (idx: number, patch: Partial<EWalletEntry>) => {
    onChange({
      ...value,
      eWallets: value.eWallets.map((w, i) =>
        i === idx ? { ...w, ...patch } : w
      ),
    });
  };

  const handleRemoveEWallet = (idx: number) => {
    onChange({
      ...value,
      eWallets: value.eWallets.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] font-bold text-[var(--text-main)] flex items-center gap-1.5 flex-wrap">
            <QrCode size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>QRIS, Rekening Bank &amp; E-Wallet Toko (Opsional)</span>
          </p>
          <p className="text-[10px] text-[var(--text-muted)] leading-snug">
            {badges.length > 0
              ? `Aktif milik toko: ${badges.join(' · ')}`
              : 'Belum diatur — sementara memakai Rekening Resmi Pimpinan (Pusat).'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[10px] font-bold text-[var(--text-muted)] shrink-0">
          {expanded ? (
            <>
              Tutup <ChevronUp size={12} />
            </>
          ) : (
            <>
              Atur <ChevronDown size={12} />
            </>
          )}
        </span>
      </button>

      {expanded && (
        <div className="pt-2.5 border-t border-[var(--border-main)] space-y-3.5 text-[11px]">
          <p className="text-[10px] text-[var(--text-muted)] leading-relaxed bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-2">
            Jika toko ini mengisi minimal satu metode (QRIS, rekening bank, atau e-wallet), pembeli akan melihat{' '}
            <strong>metode pembayaran milik toko ini saja</strong> (tidak dicampur dengan rekening pusat).
            Jika semua dikosongkan, toko otomatis memakai Rekening Resmi Pimpinan (Pusat).
          </p>

          {/* QRIS Toko */}
          <div className="space-y-2">
            <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
              <QrCode size={13} className="text-emerald-600 dark:text-emerald-400" />
              <span>QRIS Khusus Toko</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                  Nama Merchant QRIS
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={value.qrisMerchantName || ''}
                  onChange={(e) =>
                    onChange({ ...value, qrisMerchantName: e.target.value })
                  }
                  placeholder="Contoh: Rice Bowl Syifaudin"
                  className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                  Foto / Stiker QRIS Toko
                </label>
                <div className="flex items-center gap-2">
                  <label className="h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/50 text-[10px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    {isUploadingQris ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Upload size={12} />
                    )}
                    <span>{safeQrisImg ? 'Ganti Foto' : 'Upload Foto QRIS'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadQrisImage}
                      disabled={isUploadingQris || !userUid}
                      className="hidden"
                    />
                  </label>
                  {safeQrisImg && (
                    <button
                      type="button"
                      onClick={() => onChange({ ...value, qrisImageUrl: '' })}
                      className="h-8 px-2 rounded-lg text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>
            {safeQrisImg && (
              <div className="flex items-center gap-3 p-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                <img
                  src={safeQrisImg}
                  alt="Pratinjau QRIS Toko"
                  className="w-16 h-16 object-contain rounded-lg bg-white border border-zinc-200 p-0.5"
                />
                <p className="text-[10px] text-[var(--text-muted)] leading-snug">
                  Foto QRIS toko siap ditampilkan kepada pembeli saat checkout dan di halaman invoice.
                </p>
              </div>
            )}
            <div>
              <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                String / Payload QRIS atau Tautan QRIS (Opsional)
              </label>
              <input
                type="text"
                maxLength={1500}
                value={value.qrisPayload || ''}
                onChange={(e) =>
                  onChange({ ...value, qrisPayload: e.target.value })
                }
                placeholder="000201010211... atau https://..."
                className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-mono text-[var(--text-main)]"
              />
            </div>
          </div>

          {/* Bank Accounts */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <Building2 size={13} className="text-sky-600 dark:text-sky-400" />
                <span>Rekening Bank Toko ({value.bankAccounts.length}/10)</span>
              </p>
              <button
                type="button"
                onClick={handleAddBank}
                className="h-7 px-2.5 rounded-lg bg-emerald-600/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={11} /> Tambah Rekening
              </button>
            </div>
            {value.bankAccounts.length === 0 ? (
              <p className="text-[10px] text-[var(--text-muted)] italic">
                Belum ada rekening bank khusus toko.
              </p>
            ) : (
              <div className="space-y-2">
                {value.bankAccounts.map((acc, idx) => (
                  <div
                    key={`bank-row-${idx}`}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_1.2fr_auto] gap-1.5 p-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]"
                  >
                    <input
                      type="text"
                      maxLength={60}
                      value={acc.bank}
                      onChange={(e) => handleUpdateBank(idx, { bank: e.target.value })}
                      placeholder="Bank (BCA/BRI/BSI)"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={acc.accountNumber}
                      onChange={(e) =>
                        handleUpdateBank(idx, { accountNumber: e.target.value })
                      }
                      placeholder="No. Rekening"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px] font-mono"
                    />
                    <input
                      type="text"
                      maxLength={100}
                      value={acc.accountName}
                      onChange={(e) =>
                        handleUpdateBank(idx, { accountName: e.target.value })
                      }
                      placeholder="Atas Nama"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveBank(idx)}
                      className="h-8 w-8 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer justify-self-end"
                      aria-label="Hapus rekening"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* E-Wallets */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <Wallet size={13} className="text-violet-600 dark:text-violet-400" />
                <span>E-Wallet Toko ({value.eWallets.length}/10)</span>
              </p>
              <button
                type="button"
                onClick={handleAddEWallet}
                className="h-7 px-2.5 rounded-lg bg-emerald-600/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={11} /> Tambah E-Wallet
              </button>
            </div>
            {value.eWallets.length === 0 ? (
              <p className="text-[10px] text-[var(--text-muted)] italic">
                Belum ada akun e-wallet khusus toko.
              </p>
            ) : (
              <div className="space-y-2">
                {value.eWallets.map((w, idx) => (
                  <div
                    key={`ew-row-${idx}`}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_1.2fr_auto] gap-1.5 p-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]"
                  >
                    <input
                      type="text"
                      maxLength={60}
                      list="store-ewallet-providers"
                      value={w.provider}
                      onChange={(e) => handleUpdateEWallet(idx, { provider: e.target.value })}
                      placeholder="Provider (DANA/GoPay)"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={w.number}
                      onChange={(e) => handleUpdateEWallet(idx, { number: e.target.value })}
                      placeholder="Nomor HP / ID"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px] font-mono"
                    />
                    <input
                      type="text"
                      maxLength={100}
                      value={w.accountName}
                      onChange={(e) =>
                        handleUpdateEWallet(idx, { accountName: e.target.value })
                      }
                      placeholder="Atas Nama"
                      className="h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveEWallet(idx)}
                      className="h-8 w-8 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer justify-self-end"
                      aria-label="Hapus e-wallet"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                <datalist id="store-ewallet-providers">
                  {EWALLET_SUGGESTIONS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
            )}
          </div>

          {/* Instructions */}
          <div className="space-y-1 pt-2 border-t border-[var(--border-main)]">
            <label className="block text-[10px] font-semibold text-[var(--text-muted)]">
              Catatan / Instruksi Pembayaran Khusus Toko (Opsional)
            </label>
            <textarea
              rows={2}
              maxLength={1500}
              value={value.instructions || ''}
              onChange={(e) => onChange({ ...value, instructions: e.target.value })}
              placeholder="Contoh: Sertakan nama pemesan di berita transfer & kirim bukti bayar di aplikasi."
              className="w-full p-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)] resize-none"
            />
          </div>
        </div>
      )}
    </div>
  );
};
