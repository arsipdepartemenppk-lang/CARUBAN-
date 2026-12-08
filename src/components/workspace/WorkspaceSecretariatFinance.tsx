import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Edit3,
  FileText,
  Lock,
  Plus,
  Send,
  ShieldCheck,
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
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import type { Workspace, WorkspaceCapability } from '../../types/workspace';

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

interface SimpleLetter {
  id: string;
  nomorSurat: string;
  perihal: string;
  tujuan?: string;
  tanggal: string;
  status?: string;
}

interface WorkspaceSecretariatFinanceProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
  lettersOut: SimpleLetter[];
  lettersInCount: number;
  transactions: WorkspaceKasTransaction[];
}

function formatRupiah(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);
}

export const WorkspaceSecretariatFinance: React.FC<WorkspaceSecretariatFinanceProps> = ({
  workspace,
  capability,
  lettersOut,
  lettersInCount,
  transactions,
}) => {
  const navigate = useNavigate();
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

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

  const financeSummary = useMemo(() => {
    const masuk = transactions
      .filter((t) => t.jenis === 'masuk')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);
    const keluar = transactions
      .filter((t) => t.jenis === 'keluar')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);
    return { masuk, keluar, saldo: masuk - keluar };
  }, [transactions]);

  const handleSaveKas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!capability.canManageFinance) {
      showToast('Hanya Bendahara / Pimpinan Induk yang dapat mencatat transaksi kas.', 'error');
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
            actorName: userData?.displayName || user.displayName || user.email || 'Developer',
            actorEmail: user.email,
          },
          data: {
            tanggal: kasForm.tanggal,
            jenis: kasForm.jenis,
            uraian: kasForm.uraian.trim(),
            nominal: nominalNum,
            bidang: kasForm.bidang.trim() || 'Umum',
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
          bidang: kasForm.bidang.trim() || 'Umum',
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
    <div className="space-y-5">
      {/* Persuratan Terkunci Tingkatan */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider">
              <Lock size={11} />
              {capability.isDeveloperFullControl
                ? `Mode Developer · Kendali Penuh (${workspace.tingkatan} ${workspace.banom})`
                : `Kop & Kode Indeks Terkunci: ${workspace.tingkatan} ${workspace.banom}`}
            </div>
            <h3 className="text-base font-black text-[var(--text-main)]">
              Kesekretariatan & Persuratan Resmi Pimpinan
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {capability.isDeveloperFullControl
                ? 'Developer memiliki akses penuh membuat, mengesahkan, dan mengelola surat pada semua tingkatan dengan pratinjau Kop ruang kerja ini.'
                : capability.canManageLettersLockedTier
                  ? 'Sekretaris Induk (Wakil Admin) & Ketua (Validator) memiliki akses penuh membuat, mengesahkan, dan mengarsipkan surat tingkatan ini.'
                  : 'Mode Hanya Lihat pada arsip surat. Pembuatan surat resmi dilakukan oleh Sekretaris Induk / Ketua.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {capability.canManageLettersLockedTier && (
              <button
                type="button"
                onClick={() => navigate('/templates')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <FileText size={14} />
                <span>
                  {capability.isDeveloperFullControl
                    ? `Buat Surat (${workspace.tingkatan} · Kendali Penuh)`
                    : `Buat Surat (${workspace.tingkatan} Terkunci)`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/surat-keluar')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
            >
              <Send size={13} />
              <span>Surat Keluar ({lettersOut.length})</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/surat-masuk')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
            >
              <ShieldCheck size={13} />
              <span>Surat Masuk ({lettersInCount})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Keuangan & Buku Kas Ruang Kerja */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
              <Wallet size={17} className="text-emerald-500" />
              Buku Kas & Donasi Kegiatan Pimpinan
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Terintegrasi langsung ke Bab V Kompilasi LPJ Akhir Masa Khidmat.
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <Plus size={14} />
              <span>Catat Transaksi Kas</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              Total Pemasukan
            </p>
            <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatRupiah(financeSummary.masuk)}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5">
            <p className="text-[11px] font-semibold text-rose-500">Total Pengeluaran</p>
            <p className="text-lg font-black text-rose-500 mt-0.5">
              {formatRupiah(financeSummary.keluar)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5">
            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Saldo Akhir Kas</p>
            <p className="text-lg font-black text-[var(--text-main)] mt-0.5">
              {formatRupiah(financeSummary.saldo)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-3">Tanggal</th>
                <th className="py-2.5 px-3">Uraian Transaksi</th>
                <th className="py-2.5 px-3">Bidang</th>
                <th className="py-2.5 px-3">Jenis</th>
                <th className="py-2.5 px-3 text-right">Nominal</th>
                {capability.isDeveloperFullControl && (
                  <th className="py-2.5 px-3 text-right">Kendali Dev</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {transactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={capability.isDeveloperFullControl ? 6 : 5}
                    className="py-8 text-center text-[var(--text-muted)]"
                  >
                    Belum ada transaksi kas/donasi yang tercatat untuk ruang kerja ini.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-3 whitespace-nowrap">{toReadableDateString(t.tanggal)}</td>
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-main)]">
                      {safeRenderText(t.uraian)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)]">
                      {safeRenderText(t.bidang, 'Umum')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold',
                          t.jenis === 'masuk'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-rose-500/10 text-rose-500'
                        )}
                      >
                        {t.jenis === 'masuk' ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                        {t.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold">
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
                {editingKasId ? 'Edit Transaksi Kas (Developer)' : 'Catat Buku Kas Pimpinan'}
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
