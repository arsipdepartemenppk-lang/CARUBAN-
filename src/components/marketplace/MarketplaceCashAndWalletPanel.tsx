import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  Banknote,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { collection, doc, getDocs, limit, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import {
  formatOrderDate,
  formatRupiah,
  isStrictHttpsUrl,
  type PlatformCashLedgerEntry,
  type PlatformCashLedgerSummary,
  type SellerPayout,
  type SellerWallet,
  type SellerWalletMutation,
} from '../../types/marketplacePayment';

interface MarketplaceCashAndWalletPanelProps {
  mode: 'admin' | 'unit';
  commissionPercent?: number;
}

const sanitizeCsvCell = (val: unknown): string => {
  const s = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
};

export const MarketplaceCashAndWalletPanel: React.FC<MarketplaceCashAndWalletPanelProps> = ({
  mode,
  commissionPercent = 2,
}) => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);

  // Admin state
  const [summary, setSummary] = useState<PlatformCashLedgerSummary>({
    pending_rp: 0,
    posted_rp: 0,
    void_rp: 0,
    reversed_rp: 0,
    entries_count: 0,
  });
  const [ledgerEntries, setLedgerEntries] = useState<PlatformCashLedgerEntry[]>([]);
  const [allPayouts, setAllPayouts] = useState<SellerPayout[]>([]);
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});
  const [busyPayoutId, setBusyPayoutId] = useState<string | null>(null);

  // Unit wallet state
  const [wallet, setWallet] = useState<SellerWallet | null>(null);
  const [mutations, setMutations] = useState<SellerWalletMutation[]>([]);
  const [unitPayouts, setUnitPayouts] = useState<SellerPayout[]>([]);
  const [amountInput, setAmountInput] = useState('');
  const [bankName, setBankName] = useState('BRI');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [isSubmittingPayout, setIsSubmittingPayout] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'admin') {
        const [ledgerRes, payoutRes] = await Promise.all([
          authFetch('/api/marketplace/cash-ledger'),
          authFetch('/api/marketplace/payouts'),
        ]);
        const ledgerData = await ledgerRes.json().catch(() => ({}));
        const payoutData = await payoutRes.json().catch(() => ({}));
        if (ledgerRes.ok && ledgerData?.ok) {
          if (ledgerData.summary) setSummary(ledgerData.summary);
          setLedgerEntries(Array.isArray(ledgerData.entries) ? ledgerData.entries : []);
        } else if (ledgerData?.error) {
          showToast(ledgerData.error, 'error');
        }
        if (payoutRes.ok && payoutData?.ok && Array.isArray(payoutData.payouts) && payoutData.payouts.length > 0) {
          setAllPayouts(payoutData.payouts);
        } else {
          // Fallback to persistent Firestore payout requests if server storage restarted
          try {
            const snap = await getDocs(query(collection(db, 'marketplace_payout_requests'), limit(100)));
            const fsPayouts: SellerPayout[] = snap.docs.map((d) => {
              const x = d.data() as Record<string, any>;
              const rawStatus = String(x.status || 'PENDING');
              return {
                id: String(x.payoutId || d.id),
                unit_id: String(x.sellerUid || ''),
                amount_rp: Number(x.amountRp || 0),
                bank_name: String(x.bankName || ''),
                account_number: String(x.accountNumber || ''),
                account_holder: String(x.accountHolder || ''),
                status: (rawStatus === 'PENDING' ? 'REQUESTED' : rawStatus) as SellerPayout['status'],
                transfer_proof_url: x.proofUrl ? String(x.proofUrl) : null,
                created_at: String(x.createdAt || ''),
              };
            });
            setAllPayouts(fsPayouts);
          } catch {
            if (Array.isArray(payoutData?.payouts)) setAllPayouts(payoutData.payouts);
          }
        }
      } else {
        const walletRes = await authFetch('/api/marketplace/wallet');
        const walletData = await walletRes.json().catch(() => ({}));
        if (walletRes.ok && walletData?.ok) {
          setWallet(walletData.wallet || null);
          setMutations(Array.isArray(walletData.mutations) ? walletData.mutations : []);
          const srvPayouts = Array.isArray(walletData.payouts) ? walletData.payouts : [];
          if (srvPayouts.length > 0) {
            setUnitPayouts(srvPayouts);
          } else if (auth.currentUser?.uid) {
            try {
              const snap = await getDocs(
                query(
                  collection(db, 'marketplace_payout_requests'),
                  where('sellerUid', '==', auth.currentUser.uid),
                  limit(50)
                )
              );
              const fsPayouts: SellerPayout[] = snap.docs.map((d) => {
                const x = d.data() as Record<string, any>;
                const rawStatus = String(x.status || 'PENDING');
                return {
                  id: String(x.payoutId || d.id),
                  unit_id: String(x.sellerUid || ''),
                  amount_rp: Number(x.amountRp || 0),
                  bank_name: String(x.bankName || ''),
                  account_number: String(x.accountNumber || ''),
                  account_holder: String(x.accountHolder || ''),
                  status: (rawStatus === 'PENDING' ? 'REQUESTED' : rawStatus) as SellerPayout['status'],
                  transfer_proof_url: x.proofUrl ? String(x.proofUrl) : null,
                  created_at: String(x.createdAt || ''),
                };
              });
              setUnitPayouts(fsPayouts);
            } catch {
              setUnitPayouts([]);
            }
          }
        } else if (walletData?.error) {
          showToast(walletData.error, 'error');
        }
      }
    } catch {
      showToast('Gagal memuat data kas/dompet dari server.', 'error');
    } finally {
      setLoading(false);
    }
  }, [mode, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExportCsv = () => {
    if (ledgerEntries.length === 0) {
      showToast('Belum ada catatan kas untuk diekspor.', 'info');
      return;
    }
    const headers = [
      'ID',
      'Order ID',
      'Ref Pembayaran',
      'Jenis',
      'Nominal (Rp)',
      'Status',
      'Unit ID',
      'Tingkat',
      'Deskripsi',
      'Dibuat Oleh',
      'Waktu',
    ];
    const rows = ledgerEntries.map((e) => [
      e.id,
      e.order_id,
      e.payment_ref_id || '',
      e.entry_type,
      e.amount_rp,
      e.status,
      e.source_unit_id || '',
      e.source_unit_tier || '',
      e.description || '',
      e.created_by || '',
      e.created_at,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map(sanitizeCsvCell).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kas-caruban-core-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Riwayat Kas Caruban CORE berhasil diekspor ke CSV.', 'success');
  };

  const handleProcessPayout = async (
    payoutId: string,
    status: 'APPROVED' | 'PAID' | 'REJECTED'
  ) => {
    if (busyPayoutId) return;
    setBusyPayoutId(payoutId);
    try {
      const rawProof = (proofUrls[payoutId] || '').trim();
      const res = await authFetch(
        `/api/marketplace/payouts/${encodeURIComponent(payoutId)}/process`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status,
            ...(rawProof ? { transfer_proof_url: rawProof } : {}),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Gagal memproses pengajuan penarikan.', 'error');
        return;
      }
      try {
        await updateDoc(doc(db, 'marketplace_payout_requests', payoutId), {
          status,
          ...(rawProof && isStrictHttpsUrl(rawProof) ? { proofUrl: rawProof.slice(0, 1000) } : {}),
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // Non-blocking sync if record originated only in server ledger
      }
      showToast(
        status === 'PAID'
          ? 'Penarikan ditandai CAIR & saldo unit diperbarui.'
          : status === 'APPROVED'
            ? 'Pengajuan penarikan disetujui.'
            : 'Pengajuan penarikan ditolak.',
        'success'
      );
      await loadData();
    } catch {
      showToast('Tidak dapat menghubungi server.', 'error');
    } finally {
      setBusyPayoutId(null);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingPayout) return;
    const amountRp = Math.round(Number(amountInput));
    if (!Number.isFinite(amountRp) || amountRp < 10_000) {
      showToast('Minimal pengajuan tarik saldo adalah Rp 10.000.', 'error');
      return;
    }
    setIsSubmittingPayout(true);
    try {
      const res = await authFetch('/api/marketplace/wallet/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount_rp: amountRp,
          bank_name: bankName.trim(),
          account_number: accountNumber.trim(),
          account_holder: accountHolder.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Gagal mengajukan tarik saldo.', 'error');
        return;
      }
      const payoutId = String(data?.payout?.id || `PAY-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
      if (auth.currentUser?.uid && payoutId) {
        const nowIso = new Date().toISOString();
        try {
          await setDoc(doc(db, 'marketplace_payout_requests', payoutId), {
            payoutId,
            sellerUid: auth.currentUser.uid,
            ...(auth.currentUser.displayName ? { sellerName: auth.currentUser.displayName.slice(0, 140) } : {}),
            amountRp,
            bankName: bankName.trim().slice(0, 80),
            accountNumber: accountNumber.trim().slice(0, 60),
            accountHolder: accountHolder.trim().slice(0, 140),
            status: 'PENDING',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        } catch {
          // Server payout record is already created; keep UX flowing
        }
      }
      setAmountInput('');
      setAccountNumber('');
      setAccountHolder('');
      showToast('Pengajuan tarik saldo berhasil dikirim untuk verifikasi Admin PC.', 'success');
      await loadData();
    } catch {
      showToast('Gagal menghubungi server pembayaran.', 'error');
    } finally {
      setIsSubmittingPayout(false);
    }
  };

  const payoutStatusClass = (status: SellerPayout['status']) => {
    if (status === 'PAID') return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    if (status === 'APPROVED') return 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30';
    if (status === 'REJECTED') return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
    return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
  };

  const ledgerStatusClass = (status: PlatformCashLedgerEntry['status']) => {
    if (status === 'POSTED') return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    if (status === 'VOID') return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
    return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
  };

  if (loading) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat {mode === 'admin' ? 'Kas Caruban CORE' : 'Dompet Unit'}...
      </div>
    );
  }

  if (mode === 'admin') {
    return (
      <div className="space-y-5 text-xs">
        {/* Header & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
              <ShieldCheck size={18} className="text-emerald-500" />
              Kas Masuk Caruban CORE (Komisi {commissionPercent}%)
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Rekap otomatis komisi dari transaksi Marketplace Pimpinan (append-only, tahan duplikasi).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} /> Muat Ulang
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} /> Ekspor CSV
            </button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-amber-500/30 space-y-1">
            <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Clock size={13} className="text-amber-500" /> Kas Tertahan (PENDING)
            </p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
              {formatRupiah(summary.pending_rp)}
            </p>
            <p className="text-[10px] text-[var(--text-muted)]">
              Menunggu pesanan ditandai selesai oleh pembeli.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/30 space-y-1">
            <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500" /> Kas Resmi (POSTED)
            </p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatRupiah(summary.posted_rp)}
            </p>
            <p className="text-[10px] text-[var(--text-muted)]">
              Komisi bersih yang sudah resmi masuk Kas Aplikasi.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-1">
            <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <XCircle size={13} className="text-rose-500" /> Void / Reversal
            </p>
            <p className="text-2xl font-black text-[var(--text-main)] tabular-nums">
              {formatRupiah(summary.reversed_rp)}
            </p>
            <p className="text-[10px] text-[var(--text-muted)]">
              Total {summary.entries_count} entri buku besar tercatat.
            </p>
          </div>
        </div>

        {/* Ledger History Table */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-main)] flex items-center justify-between">
            <h3 className="font-bold text-sm">Riwayat Buku Besar Kas</h3>
            <span className="text-[11px] text-[var(--text-muted)]">{ledgerEntries.length} entri</span>
          </div>
          {ledgerEntries.length === 0 ? (
            <p className="p-8 text-center text-[var(--text-muted)]">
              Belum ada transaksi komisi yang tercatat.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-2.5 px-3">Waktu</th>
                    <th className="py-2.5 px-3">Order ID</th>
                    <th className="py-2.5 px-3">Jenis</th>
                    <th className="py-2.5 px-3">Unit</th>
                    <th className="py-2.5 px-3 text-right">Nominal</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.id} className="border-b border-[var(--border-main)]/60 hover:bg-[var(--bg-app)]/60">
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-[var(--text-muted)]">
                        {formatOrderDate(entry.created_at)}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">{entry.order_id}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {entry.entry_type === 'COMMISSION_CREDIT' ? 'Kredit Komisi' : 'Reversal'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-semibold">{entry.source_unit_tier || '-'}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {entry.entry_type === 'COMMISSION_REVERSAL' ? '-' : '+'}
                        {formatRupiah(entry.amount_rp)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={cn('px-2 py-0.5 rounded border text-[10px] font-bold', ledgerStatusClass(entry.status))}>
                          {entry.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-[var(--text-muted)] max-w-xs truncate">
                        {entry.description || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Payout Verification Queue */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-main)] flex items-center justify-between">
            <h3 className="font-bold text-sm">Verifikasi Penarikan Saldo Unit</h3>
            <span className="text-[11px] text-[var(--text-muted)]">{allPayouts.length} pengajuan</span>
          </div>
          {allPayouts.length === 0 ? (
            <p className="p-8 text-center text-[var(--text-muted)]">
              Belum ada pengajuan penarikan saldo dari unit pimpinan.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-main)]">
              {allPayouts.map((p) => {
                const isClosed = p.status === 'PAID' || p.status === 'REJECTED';
                return (
                  <div key={p.id} className="p-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm tabular-nums text-emerald-600 dark:text-emerald-400">
                            {formatRupiah(p.amount_rp)}
                          </span>
                          <span className={cn('px-2 py-0.5 rounded border text-[10px] font-bold', payoutStatusClass(p.status))}>
                            {p.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {p.bank_name} · <span className="font-mono font-bold text-[var(--text-main)]">{p.account_number}</span> a.n. <strong>{p.account_holder}</strong>
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Unit: {p.unit_id} · Diajukan {formatOrderDate(p.created_at)}
                        </p>
                      </div>
                      {isStrictHttpsUrl(p.transfer_proof_url || '') && (
                        <a
                          href={p.transfer_proof_url || ''}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink size={12} /> Bukti Transfer
                        </a>
                      )}
                    </div>
                    {!isClosed && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="url"
                          value={proofUrls[p.id] || ''}
                          onChange={(e) =>
                            setProofUrls((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="Tautan bukti transfer https://... (opsional)"
                          className="flex-1 min-w-[200px] h-8 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px]"
                        />
                        {p.status === 'REQUESTED' && (
                          <button
                            type="button"
                            disabled={busyPayoutId === p.id}
                            onClick={() => handleProcessPayout(p.id, 'APPROVED')}
                            className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer disabled:opacity-50"
                          >
                            Setujui
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyPayoutId === p.id}
                          onClick={() => handleProcessPayout(p.id, 'PAID')}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          Tandai Cair (PAID)
                        </button>
                        <button
                          type="button"
                          disabled={busyPayoutId === p.id}
                          onClick={() => handleProcessPayout(p.id, 'REJECTED')}
                          className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold cursor-pointer disabled:opacity-50"
                        >
                          Tolak
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Unit Wallet View
  const pendingBalance = Number(wallet?.pending_balance_rp || 0);
  const availableBalance = Number(wallet?.available_balance_rp || 0);
  const totalWithdrawn = Number(wallet?.total_withdrawn_rp || 0);

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
            <Wallet size={18} className="text-emerald-500" />
            Dompet Unit ({wallet?.unit_tier || 'PAC'})
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            Pantau hasil bersih penjualan setelah komisi Kas Caruban CORE dan ajukan pencairan ke rekening unit.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} /> Muat Ulang
        </button>
      </div>

      {/* Wallet Balances */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-amber-500/30 space-y-1">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Saldo Tertahan</p>
          <p className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
            {formatRupiah(pendingBalance)}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            Pesanan lunas yang belum dikonfirmasi selesai oleh pembeli.
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/30 space-y-1">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Saldo Siap Cair</p>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatRupiah(availableBalance)}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            Dapat diajukan tarik saldo ke rekening unit.
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-1">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Total Dicairkan</p>
          <p className="text-2xl font-black text-[var(--text-main)] tabular-nums">
            {formatRupiah(totalWithdrawn)}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">Akumulasi penarikan yang telah ditransfer.</p>
        </div>
      </div>

      {/* Payout Request Form */}
      <form
        onSubmit={handleRequestPayout}
        className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-3"
      >
        <h3 className="font-bold text-sm flex items-center gap-1.5">
          <Banknote size={15} className="text-emerald-500" /> Ajukan Tarik Saldo
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
              Nominal (min Rp 10.000)
            </label>
            <input
              type="number"
              min={10000}
              step={1000}
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="Contoh: 50000"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
              Bank / E-Wallet
            </label>
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="BRI / BCA / Mandiri / DANA"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
              Nomor Rekening
            </label>
            <input
              type="text"
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="0123456789"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
              Atas Nama Pemilik
            </label>
            <input
              type="text"
              required
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="Nama pemilik rekening"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmittingPayout || availableBalance < 10000}
            className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Send size={13} />
            <span>{isSubmittingPayout ? 'Mengirim...' : 'Ajukan Pencairan'}</span>
          </button>
        </div>
      </form>

      {/* Unit Payout History */}
      {unitPayouts.length > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-main)]">
            <h3 className="font-bold text-sm">Riwayat Pengajuan Tarik Saldo</h3>
          </div>
          <div className="divide-y divide-[var(--border-main)]">
            {unitPayouts.map((p) => (
              <div key={p.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold tabular-nums">{formatRupiah(p.amount_rp)}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {p.bank_name} {p.account_number} a.n. {p.account_holder} · {formatOrderDate(p.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {isStrictHttpsUrl(p.transfer_proof_url || '') && (
                    <a
                      href={p.transfer_proof_url || ''}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1 text-[11px]"
                    >
                      <ExternalLink size={11} /> Bukti
                    </a>
                  )}
                  <span className={cn('px-2 py-0.5 rounded border text-[10px] font-bold', payoutStatusClass(p.status))}>
                    {p.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mutations History */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-main)] flex items-center justify-between">
          <h3 className="font-bold text-sm">Riwayat Mutasi Dompet Unit</h3>
          <span className="text-[11px] text-[var(--text-muted)]">{mutations.length} mutasi</span>
        </div>
        {mutations.length === 0 ? (
          <p className="p-8 text-center text-[var(--text-muted)]">
            Belum ada mutasi saldo unit tercatat.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-main)]">
            {mutations.map((m) => (
              <div key={m.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={cn(
                      'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                      m.direction === 'CREDIT'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {m.direction === 'CREDIT' ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-main)] truncate">{m.note || m.order_id || '-'}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {m.bucket === 'PENDING' ? 'Saldo Tertahan' : 'Saldo Siap Cair'} · {formatOrderDate(m.created_at)}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    'font-black tabular-nums whitespace-nowrap',
                    m.direction === 'CREDIT'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  )}
                >
                  {m.direction === 'CREDIT' ? '+' : '-'}
                  {formatRupiah(m.amount_rp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
