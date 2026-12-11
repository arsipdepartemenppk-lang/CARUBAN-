import React, { useMemo, useState } from 'react';
import { Calendar, Edit3, FileText, Plus, Search, Trash2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { deleteWorkspacePolicy, saveWorkspacePolicy } from '../../services/workspaceService';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspacePolicy,
} from '../../types/workspace';

interface WorkspacePolicyLogProps {
  workspace: Workspace;
  policies: WorkspacePolicy[];
  capability: WorkspaceCapability;
}

export const WorkspacePolicyLog: React.FC<WorkspacePolicyLogProps> = ({
  workspace,
  policies,
  capability,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Aktif' | 'Direvisi' | 'Dicabut'>('Semua');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeletePolicy, setConfirmDeletePolicy] = useState<WorkspacePolicy | null>(null);
  const [deletingPolicy, setDeletingPolicy] = useState(false);

  const pedoman = useMemo(
    () => getPedomanBanomProfile(workspace.banom, workspace.tingkatan),
    [workspace.banom, workspace.tingkatan]
  );

  const [formState, setFormState] = useState({
    nomor_keputusan: '',
    tanggal: new Date().toISOString().slice(0, 10),
    forum_rapat: pedoman.forumRapatOptions[1] || 'Rapat Pleno Pengurus',
    judul: '',
    isi_kebijakan: '',
    unit_bidang: capability.unitBidang || 'Pengurus Harian',
    status: 'Aktif' as WorkspacePolicy['status'],
  });

  const filteredPolicies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...policies]
      .sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')))
      .filter((p) => {
        const matchStatus = statusFilter === 'Semua' || p.status === statusFilter;
        const matchQuery =
          !q ||
          p.judul.toLowerCase().includes(q) ||
          p.nomor_keputusan.toLowerCase().includes(q) ||
          p.forum_rapat.toLowerCase().includes(q) ||
          p.isi_kebijakan.toLowerCase().includes(q);
        return matchStatus && matchQuery;
      });
  }, [policies, searchTerm, statusFilter]);

  const openCreateModal = () => {
    setEditingPolicyId(null);
    setFormState({
      nomor_keputusan: '',
      tanggal: new Date().toISOString().slice(0, 10),
      forum_rapat: 'Rapat Pengurus Harian',
      judul: '',
      isi_kebijakan: '',
      unit_bidang: capability.unitBidang || 'Pengurus Harian',
      status: 'Aktif',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (policy: WorkspacePolicy) => {
    setEditingPolicyId(policy.id);
    setFormState({
      nomor_keputusan: policy.nomor_keputusan,
      tanggal: policy.tanggal,
      forum_rapat: policy.forum_rapat,
      judul: policy.judul,
      isi_kebijakan: policy.isi_kebijakan,
      unit_bidang: policy.unit_bidang || 'Pengurus Harian',
      status: policy.status || 'Aktif',
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!formState.nomor_keputusan.trim() || !formState.judul.trim() || !formState.isi_kebijakan.trim()) {
      showToast('Nomor keputusan, judul, dan isi kebijakan wajib diisi.', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveWorkspacePolicy({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        policyId: editingPolicyId || undefined,
        data: {
          nomor_keputusan: formState.nomor_keputusan.trim(),
          tanggal: formState.tanggal,
          forum_rapat: formState.forum_rapat.trim(),
          judul: formState.judul.trim(),
          isi_kebijakan: formState.isi_kebijakan.trim(),
          unit_bidang: formState.unit_bidang.trim() || 'Pengurus Harian',
          status: formState.status,
        },
      });
      showToast(
        editingPolicyId ? 'Kebijakan pimpinan diperbarui' : 'Kebijakan pimpinan dicatat',
        'success'
      );
      setIsModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan log kebijakan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user?.uid || !confirmDeletePolicy) return;
    setDeletingPolicy(true);
    try {
      await deleteWorkspacePolicy({
        workspace,
        policy: confirmDeletePolicy,
        roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
      });
      showToast('Log kebijakan pimpinan dihapus.', 'success');
      setConfirmDeletePolicy(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus log kebijakan.', 'error');
    } finally {
      setDeletingPolicy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['Semua', 'Aktif', 'Direvisi', 'Dicabut'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer',
                statusFilter === status
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]'
              )}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nomor keputusan atau kebijakan..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
            />
          </div>

          {capability.canManagePolicies && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <Plus size={14} />
              <span>Catat Kebijakan</span>
            </button>
          )}
        </div>
      </div>

      {/* Chronological Timeline Cards */}
      {filteredPolicies.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-10 text-center space-y-2">
          <FileText size={28} className="mx-auto text-[var(--text-muted)] opacity-60" />
          <p className="text-sm font-bold text-[var(--text-main)]">
            Belum Ada Catatan Kebijakan Organisasi
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Setiap keputusan Rapat Harian, Pleno, atau Raker yang dicatat di sini otomatis menjadi lampiran Bab II LPJ.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPolicies.map((pol) => (
            <div
              key={pol.id}
              className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]">
                      {safeRenderText(pol.nomor_keputusan)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                      <Calendar size={12} />
                      {toReadableDateString(pol.tanggal)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-semibold">
                      {safeRenderText(pol.forum_rapat)}
                    </span>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded font-bold',
                        pol.status === 'Aktif'
                          ? 'bg-emerald-500/10 text-emerald-500'
                          : pol.status === 'Direvisi'
                            ? 'bg-amber-500/10 text-amber-500'
                            : 'bg-rose-500/10 text-rose-500'
                      )}
                    >
                      {safeRenderText(pol.status, 'Aktif')}
                    </span>
                  </div>
                  <h3 className="text-sm font-black text-[var(--text-main)]">
                    {safeRenderText(pol.judul)}
                  </h3>
                </div>

                {capability.canManageStructure && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(pol)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                    >
                      <Edit3 size={12} />
                      <span>Edit</span>
                    </button>
                    {capability.isDeveloperFullControl && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePolicy(pol)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 size={12} />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <p className="text-xs text-[var(--text-main)] whitespace-pre-line leading-relaxed">
                {safeRenderText(pol.isi_kebijakan)}
              </p>

              <p className="text-[11px] text-[var(--text-muted)]">
                Dicatat oleh {safeRenderText(pol.created_by_name)} · Unit {safeRenderText(pol.unit_bidang)}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                {editingPolicyId ? 'Edit Log Kebijakan' : 'Catat Kebijakan Pimpinan'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Nomor Keputusan / SK Rapat *
                </label>
                <input
                  type="text"
                  required
                  value={formState.nomor_keputusan}
                  onChange={(e) => setFormState((p) => ({ ...p, nomor_keputusan: e.target.value }))}
                  placeholder="004/PLENO-I/PC/..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Tanggal Ketetapan *
                </label>
                <input
                  type="date"
                  required
                  value={formState.tanggal}
                  onChange={(e) => setFormState((p) => ({ ...p, tanggal: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Forum Rapat *
                </label>
                <select
                  value={formState.forum_rapat}
                  onChange={(e) => setFormState((p) => ({ ...p, forum_rapat: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  {pedoman.forumRapatOptions.map((forumOpt) => (
                    <option key={forumOpt} value={forumOpt}>
                      {forumOpt}
                    </option>
                  ))}
                  {!pedoman.forumRapatOptions.includes(formState.forum_rapat) &&
                    formState.forum_rapat && (
                      <option value={formState.forum_rapat}>{formState.forum_rapat}</option>
                    )}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Status Ketetapan
                </label>
                <select
                  value={formState.status}
                  onChange={(e) =>
                    setFormState((p) => ({
                      ...p,
                      status: e.target.value as WorkspacePolicy['status'],
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Direvisi">Direvisi</option>
                  <option value="Dicabut">Dicabut</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Judul Kebijakan *
              </label>
              <input
                type="text"
                required
                value={formState.judul}
                onChange={(e) => setFormState((p) => ({ ...p, judul: e.target.value }))}
                placeholder="Misal: Penetapan Kurikulum Kaderisasi Makesta Terpadu..."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Isi & Ketetapan Kebijakan *
              </label>
              <textarea
                rows={4}
                required
                value={formState.isi_kebijakan}
                onChange={(e) => setFormState((p) => ({ ...p, isi_kebijakan: e.target.value }))}
                placeholder="Tuliskan poin keputusan strategis secara jelas..."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Kebijakan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal (Developer) */}
      {confirmDeletePolicy && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-rose-500">Hapus Log Kebijakan?</h3>
              <button
                type="button"
                onClick={() => setConfirmDeletePolicy(null)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Kebijakan <span className="font-bold">{safeRenderText(confirmDeletePolicy.judul)}</span> ({safeRenderText(confirmDeletePolicy.nomor_keputusan)}) akan dihapus permanen dari ruang kerja ini.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeletePolicy(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingPolicy}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingPolicy ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
