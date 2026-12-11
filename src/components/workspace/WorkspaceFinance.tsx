import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Edit3,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { addDoc, collection } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import {
  deleteWorkspaceKasTransaction,
  logWorkspaceAudit,
  updateWorkspaceKasTransaction,
} from '../../services/workspaceService';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceProgram,
} from '../../types/workspace';

export interface WorkspaceKasTransaction {
  id: string;
  workspace_id?: string;
  tanggal: string;
  uraian: string;
  jenis: 'masuk' | 'keluar';
  nominal: number;
  bidang?: string;
  createdByName?: string;
}

interface WorkspaceFinanceProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
  transactions: WorkspaceKasTransaction[];
  programs: WorkspaceProgram[];
}

function formatRupiah(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);
}

export const WorkspaceFinance: React.FC<WorkspaceFinanceProps> = ({
  workspace,
  capability,
  transactions,
  programs,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

  const [jenisFilter, setJenisFilter] = useState<'semua' | 'masuk' | 'keluar'>('semua');
  const [searchTerm, setSearchTerm] = useState('');
  const [isKasModalOpen, setIsKasModalOpen] = useState(false);
  const [editingKasId, setEditingKasId] = useState<string | null>(null);
  const [savingKas, setSavingKas] = useState(false);
  const [confirmDeleteKas, setConfirmDeleteKas] = useState<WorkspaceKasTransaction | null>(null);
  const [deletingKas, setDeletingKas] = useState(false);
  const [kasForm, setKasForm] = useState({
    tanggal: new Date().toISOString().slice(0, 10),
    jenis: 'masuk' as 'masuk' | 'keluar',
    uraian: '',
    nominal: '',
    bidang: capability.unitBidang || 'Kebendaharaan',
  });

  const pedoman = useMemo(
    () => getPedomanBanomProfile(workspace.banom, workspace.tingkatan),
    [workspace.banom, workspace.tingkatan]
  );

  const financeSummary = useMemo(() => {
    const masuk = transactions
      .filter((t) => t.jenis === 'masuk')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);
    const keluar = transactions
      .filter((t) => t.jenis === 'keluar')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);
    const totalEstimasiProgram = programs.reduce(
      (acc, p) => acc + Number(p.estimasi_biaya || 0),
      0
    );
    const totalRealisasiProgram = programs.reduce(
      (acc, p) => acc + Number(p.realisasi_biaya ?? 0),
      0
    );
    return {
      masuk,
      keluar,
      saldo: masuk - keluar,
      totalEstimasiProgram,
      totalRealisasiProgram,
    };
  }, [transactions, programs]);

  const filteredTransactions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...transactions]
      .sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')))
      .filter((t) => {
        const matchJenis = jenisFilter === 'semua' || t.jenis === jenisFilter;
        const matchQuery =
          !q ||
          (t.uraian || '').toLowerCase().includes(q) ||
          (t.bidang || '').toLowerCase().includes(q);
        return matchJenis && matchQuery;
      });
  }, [transactions, jenisFilter, searchTerm]);

  const handleSaveKas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!capability.canManageFinance) {
      showToast('Hanya Bendahara / Ketua / Sekretaris Induk yang dapat mencatat transaksi kas.', 'error');
      return;
    }
    const nominalNum = Number(kasForm.nominal);
    if (!kasForm.uraian.trim() || !Number.isFinite(nominalNum) || nominalNum <= 0) {
      showToast('Uraian dan nominal transaksi yang valid wajib diisi.', 'error');
      return;
    }

    setSavingKas(true);
    try {
      if (editingKasId) {
        await updateWorkspaceKasTransaction({
          workspace,
          transactionId: editingKasId,
          roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Bendahara',
            actorEmail: user.email,
          },
          data: {
            tanggal: kasForm.tanggal,
            jenis: kasForm.jenis,
            uraian: kasForm.uraian.trim(),
            nominal: nominalNum,
            bidang: kasForm.bidang.trim() || 'Kebendaharaan',
          },
        });
        showToast('Transaksi buku kas berhasil diperbarui.', 'success');
      } else {
        const now = new Date().toISOString();
        const docRef = await addDoc(collection(db, 'kas_transaksi'), {
          workspace_id: workspace.id,
          tanggal: kasForm.tanggal,
          jenis: kasForm.jenis,
          uraian: kasForm.uraian.trim(),
          nominal: nominalNum,
          bidang: kasForm.bidang.trim() || 'Kebendaharaan',
          createdBy: user.uid,
          createdByName: userData?.displayName || user.displayName || user.email || 'Bendahara',
          createdAt: now,
        });

        await logWorkspaceAudit({
          workspaceId: workspace.id,
          workspaceName: workspace.nama_lembaga,
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Bendahara',
            actorEmail: user.email,
          },
          roleWorkspace: capability.roleWorkspace || 'BENDAHARA',
          action: 'KAS_TRANSAKSI_CREATED',
          targetCollection: 'kas_transaksi',
          targetId: docRef.id,
          summary: `Mencatat ${kasForm.jenis === 'masuk' ? 'pemasukan' : 'pengeluaran'} kas ${formatRupiah(nominalNum)}: ${kasForm.uraian}`,
        });
        showToast('Transaksi buku kas berhasil dicatat.', 'success');
      }
      setEditingKasId(null);
      setIsKasModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal mencatat transaksi kas.', 'error');
    } finally {
      setSavingKas(false);
    }
  };

  const handleDeleteKas = async () => {
    if (!user?.uid || !confirmDeleteKas) return;
    setDeletingKas(true);
    try {
      await deleteWorkspaceKasTransaction({
        workspace,
        transaction: {
          id: confirmDeleteKas.id,
          uraian: confirmDeleteKas.uraian,
          nominal: Number(confirmDeleteKas.nominal || 0),
        },
        roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
      });
      showToast('Transaksi kas dihapus.', 'success');
      setConfirmDeleteKas(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus transaksi kas.', 'error');
    } finally {
      setDeletingKas(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Otoritas & Pedoman Keuangan Bendahara */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Kewenangan Bendahara · {pedoman.pedomanTitle}
            </p>
            <h3 className="text-base sm:text-lg font-black text-[var(--text-main)] flex items-center gap-2">
              <Wallet size={18} className="text-emerald-500 shrink-0" />
              <span>Kebendaharaan, Buku Kas &amp; Donasi ({workspace.tingkatan} {workspace.banom})</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-2xl">
              {pedoman.tupoksiBendahara} Data kas terhubung langsung ke Bab V Kompilasi LPJ Akhir Masa Khidmat.
            </p>
          </div>

          {capability.canManageFinance && (
            <button
              type="button"
              onClick={() => {
                setEditingKasId(null);
                setKasForm({
                  tanggal: new Date().toISOString().slice(0, 10),
                  jenis: 'masuk',
                  uraian: '',
                  nominal: '',
                  bidang: capability.unitBidang || 'Kebendaharaan',
                });
                setIsKasModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={14} />
              <span>Catat Transaksi Kas</span>
            </button>
          )}
        </div>

        {/* Ringkasan Saldo & Anggaran */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              Total Pemasukan Kas
            </p>
            <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
              {formatRupiah(financeSummary.masuk)}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-4">
            <p className="text-[11px] font-semibold text-rose-500">Total Pengeluaran Kas</p>
            <p className="text-lg font-black text-rose-500 mt-1 tabular-nums">
              {formatRupiah(financeSummary.keluar)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4">
            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Saldo Akhir Kas</p>
            <p className="text-lg font-black text-[var(--text-main)] mt-1 tabular-nums">
              {formatRupiah(financeSummary.saldo)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4">
            <p className="text-[11px] font-semibold text-[var(--text-muted)]">
              Rencana / Realisasi Proker
            </p>
            <p className="text-sm font-black text-[var(--text-main)] mt-1 tabular-nums">
              {formatRupiah(financeSummary.totalRealisasiProgram)}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              dari pagu {formatRupiah(financeSummary.totalEstimasiProgram)}
            </p>
          </div>
        </div>

        {/* Ketentuan Sumber Dana Sesuai PD/PRT */}
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-4 py-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
          <span className="font-bold text-[var(--text-main)]">Sumber Keuangan Organisasi (PD/PRT PP {workspace.banom}): </span>
          Iuran anggota/pengurus, hasil usaha lembaga ekonomi ({workspace.banom === 'IPPNU' ? 'LEK' : 'LEKAS'}), serta sumbangan/bantuan yang halal dan tidak mengikat. Setiap pengeluaran program kerja wajib sepengetahuan Ketua.
        </div>
      </div>

      {/* Tabel Buku Kas Umum */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {([
              { key: 'semua', label: `Semua (${transactions.length})` },
              { key: 'masuk', label: 'Pemasukan' },
              { key: 'keluar', label: 'Pengeluaran' },
            ] as const).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setJenisFilter(item.key)}
                className={cn(
                  'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer',
                  jenisFilter === item.key
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari uraian transaksi atau bidang..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-3">Tanggal</th>
                <th className="py-2.5 px-3">Uraian Transaksi</th>
                <th className="py-2.5 px-3">Bidang / Pos</th>
                <th className="py-2.5 px-3">Jenis</th>
                <th className="py-2.5 px-3 text-right">Nominal</th>
                {capability.isDeveloperFullControl && (
                  <th className="py-2.5 px-3 text-right">Kendali Dev</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={capability.isDeveloperFullControl ? 6 : 5}
                    className="py-8 text-center text-[var(--text-muted)]"
                  >
                    Belum ada transaksi kas/donasi yang sesuai filter untuk ruang kerja ini.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((t) => (
                  <tr key={t.id} className="hover:bg-[var(--bg-app)]/60 transition-colors">
                    <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                      {toReadableDateString(t.tanggal)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-main)]">
                      {safeRenderText(t.uraian)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)]">
                      {safeRenderText(t.bidang, 'Umum')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 text-[11px] font-bold',
                          t.jenis === 'masuk' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                        )}
                      >
                        {t.jenis === 'masuk' ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                        {t.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      {formatRupiah(Number(t.nominal || 0))}
                    </td>
                    {capability.isDeveloperFullControl && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingKasId(t.id);
                              setKasForm({
                                tanggal: t.tanggal || new Date().toISOString().slice(0, 10),
                                jenis: t.jenis === 'keluar' ? 'keluar' : 'masuk',
                                uraian: t.uraian || '',
                                nominal: String(t.nominal || ''),
                                bidang: t.bidang || 'Umum',
                              });
                              setIsKasModalOpen(true);
                            }}
                            className="p-1.5 rounded-lg border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                            title="Edit transaksi"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKas(t)}
                            className="p-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                            title="Hapus transaksi"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Input Transaksi Kas */}
      {isKasModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveKas}
            className="w-full max-w-md rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
              <h3 className="text-sm font-black text-[var(--text-main)] flex items-center gap-1.5">
                <Banknote size={16} className="text-emerald-500" />
                {editingKasId ? 'Edit Transaksi Kas' : 'Catat Buku Kas Pimpinan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsKasModalOpen(false);
                  setEditingKasId(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Jenis Transaksi
                </label>
                <select
                  value={kasForm.jenis}
                  onChange={(e) => setKasForm((p) => ({ ...p, jenis: e.target.value as 'masuk' | 'keluar' }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="masuk">Pemasukan / Donasi</option>
                  <option value="keluar">Pengeluaran Kegiatan</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={kasForm.tanggal}
                  onChange={(e) => setKasForm((p) => ({ ...p, tanggal: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                Uraian / Keterangan *
              </label>
              <input
                type="text"
                required
                placeholder="Misal: Iuran kas pengurus / Konsumsi rapat pleno..."
                value={kasForm.uraian}
                onChange={(e) => setKasForm((p) => ({ ...p, uraian: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Nominal (Rp) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={kasForm.nominal}
                  onChange={(e) => setKasForm((p) => ({ ...p, nominal: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Bidang Terkait
                </label>
                <input
                  type="text"
                  value={kasForm.bidang}
                  onChange={(e) => setKasForm((p) => ({ ...p, bidang: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsKasModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingKas}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {savingKas ? 'Menyimpan...' : 'Simpan Transaksi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Konfirmasi Hapus Transaksi Kas (Developer) */}
      {confirmDeleteKas && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-rose-500">Hapus Transaksi Kas?</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteKas(null)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Transaksi <span className="font-bold">{safeRenderText(confirmDeleteKas.uraian)}</span> sebesar{' '}
              <span className="font-bold">{formatRupiah(Number(confirmDeleteKas.nominal || 0))}</span> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteKas(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingKas}
                onClick={handleDeleteKas}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingKas ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkspaceFinance;
