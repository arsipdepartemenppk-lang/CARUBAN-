import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Edit3,
  ExternalLink,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import {
  removeWorkspaceProgram,
  saveWorkspaceProgram,
} from '../../services/workspaceService';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import { TorBuilderSection } from '../TorBuilderSection';
import { TorPreviewModal, type TorPreviewTarget } from '../TorPreviewModal';
import { createEmptyTor, hasTorContent, sanitizeTorPayload } from '../../utils/torTemplates';
import type {
  ActivityTor,
  ProgramRealizationStatus,
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceProgram,
} from '../../types/workspace';

interface SimpleAgenda {
  id: string;
  title: string;
  date: string;
  unit_bidang?: string;
}

interface SimpleLetter {
  id: string;
  nomorSurat: string;
  perihal: string;
  tanggal: string;
}

interface SimpleAttendance {
  id: string;
  meetingId: string;
  checkInMethod?: string;
}

interface WorkspaceProgramKerjaProps {
  workspace: Workspace;
  members: WorkspaceMember[];
  programs: WorkspaceProgram[];
  agendas: SimpleAgenda[];
  letters: SimpleLetter[];
  attendances: SimpleAttendance[];
  capability: WorkspaceCapability;
}

const DEFAULT_BIDANG_OPTIONS = [
  'Pengurus Harian (KSB)',
  'Wakil Ketua Bidang Organisasi',
  'Wakil Ketua Bidang Kaderisasi',
  'Wakil Ketua Bidang Jaringan Sekolah & Pesantren',
  'Departemen Organisasi',
  'Departemen Kaderisasi',
  'Departemen Dakwah',
  'Departemen Olahraga, Seni & Budaya',
  'Lembaga Pers & Penerbitan (LPP)',
  'Lembaga Ekonomi, Kewirausahaan & Koperasi (LEKAS)',
  'Lembaga Konseling Pelajar (LKP)',
  'Badan Student Crisis Centre (SCC)',
  'DKC / CBP / KPP',
];

function formatRupiah(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);
}

export const WorkspaceProgramKerja: React.FC<WorkspaceProgramKerjaProps> = ({
  workspace,
  members,
  programs,
  agendas,
  letters,
  attendances,
  capability,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

  const [bidangFilter, setBidangFilter] = useState<string>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | ProgramRealizationStatus>('Semua');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewTorTarget, setPreviewTorTarget] = useState<TorPreviewTarget | null>(null);

  const pedoman = useMemo(
    () => getPedomanBanomProfile(workspace.banom, workspace.tingkatan),
    [workspace.banom, workspace.tingkatan]
  );

  const bidangOptions = useMemo(() => {
    const set = new Set<string>([
      'Pengurus Harian (KSB)',
      'Sekretaris (Kesekretariatan)',
      'Bendahara (Kebendaharaan)',
      ...pedoman.departemenBaku,
      ...pedoman.lembagaBaku,
      pedoman.semiOtonomLabel,
      ...DEFAULT_BIDANG_OPTIONS,
    ]);
    members.forEach((m) => {
      if (m.unit_bidang) set.add(m.unit_bidang);
    });
    programs.forEach((p) => {
      if (p.unit_bidang) set.add(p.unit_bidang);
    });
    return Array.from(set);
  }, [members, programs, pedoman]);

  const [formState, setFormState] = useState({
    unit_bidang: capability.unitBidang || 'Pengurus Harian',
    nama_program: '',
    tujuan: '',
    target_output: '',
    estimasi_biaya: '0',
    realisasi_biaya: '0',
    linked_letter_ids: [] as string[],
    linked_agenda_ids: [] as string[],
    status_realisasi: 'Direncanakan' as ProgramRealizationStatus,
    alasan_perubahan: '',
    kendala_teknis: '',
    dokumentasi_raw: '',
    tanggal_rencana: new Date().toISOString().slice(0, 10),
    tanggal_realisasi: '',
    pic_name: userData?.displayName || user?.displayName || '',
    tor: createEmptyTor() as ActivityTor,
  });

  const filteredPrograms = useMemo(() => {
    return programs.filter((p) => {
      const matchBidang = bidangFilter === 'Semua' || p.unit_bidang === bidangFilter;
      const matchStatus = statusFilter === 'Semua' || p.status_realisasi === statusFilter;
      return matchBidang && matchStatus;
    });
  }, [programs, bidangFilter, statusFilter]);

  const stats = useMemo(() => {
    return {
      total: programs.length,
      terlaksana: programs.filter((p) => p.status_realisasi === 'Terlaksana').length,
      perubahan: programs.filter((p) => p.status_realisasi === 'Perubahan Waktu').length,
      tidakTerlaksana: programs.filter((p) => p.status_realisasi === 'Tidak Terlaksana').length,
    };
  }, [programs]);

  const attendanceCountByAgenda = useMemo(() => {
    const map = new Map<string, number>();
    attendances.forEach((att) => {
      if (!att.meetingId) return;
      map.set(att.meetingId, (map.get(att.meetingId) || 0) + 1);
    });
    return map;
  }, [attendances]);

  const openCreateModal = () => {
    setEditingId(null);
    setFormState({
      unit_bidang: capability.isBphBidang
        ? capability.unitBidang || 'Departemen Organisasi'
        : capability.unitBidang || 'Pengurus Harian (KSB)',
      nama_program: '',
      tujuan: '',
      target_output: '',
      estimasi_biaya: '0',
      realisasi_biaya: '0',
      linked_letter_ids: [],
      linked_agenda_ids: [],
      status_realisasi: 'Direncanakan',
      alasan_perubahan: '',
      kendala_teknis: '',
      dokumentasi_raw: '',
      tanggal_rencana: new Date().toISOString().slice(0, 10),
      tanggal_realisasi: '',
      pic_name: userData?.displayName || user?.displayName || '',
      tor: createEmptyTor(),
    });
    setIsModalOpen(true);
  };

  const openEditModal = (p: WorkspaceProgram) => {
    setEditingId(p.id);
    setFormState({
      unit_bidang: p.unit_bidang,
      nama_program: p.nama_program,
      tujuan: p.tujuan || '',
      target_output: p.target_output,
      estimasi_biaya: String(p.estimasi_biaya || 0),
      realisasi_biaya: String(p.realisasi_biaya ?? p.estimasi_biaya ?? 0),
      linked_letter_ids: Array.isArray(p.linked_letter_ids) ? p.linked_letter_ids : [],
      linked_agenda_ids: Array.isArray(p.linked_agenda_ids) ? p.linked_agenda_ids : [],
      status_realisasi: p.status_realisasi,
      alasan_perubahan: p.alasan_perubahan || '',
      kendala_teknis: p.kendala_teknis || '',
      dokumentasi_raw: (p.dokumentasi_urls || []).join('\n'),
      tanggal_rencana: p.tanggal_rencana || '',
      tanggal_realisasi: p.tanggal_realisasi || '',
      pic_name: p.pic_name || '',
      tor: p.tor
        ? {
            ...createEmptyTor(),
            ...p.tor,
            tujuan: p.tor.tujuan || p.tujuan || '',
            susunan_acara: Array.isArray(p.tor.susunan_acara)
              ? p.tor.susunan_acara.map((r) => ({ ...r }))
              : [],
            rincian_anggaran: Array.isArray(p.tor.rincian_anggaran)
              ? p.tor.rincian_anggaran.map((r) => ({ ...r }))
              : [],
          }
        : {
            ...createEmptyTor(),
            tujuan: p.tujuan || '',
          },
    });
    setIsModalOpen(true);
  };

  const handleSaveProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!formState.nama_program.trim() || !formState.target_output.trim()) {
      showToast('Nama program kerja dan target output wajib diisi.', 'error');
      return;
    }

    if (
      (formState.status_realisasi === 'Perubahan Waktu' ||
        formState.status_realisasi === 'Tidak Terlaksana') &&
      !formState.alasan_perubahan.trim() &&
      !formState.kendala_teknis.trim()
    ) {
      showToast(
        'Untuk status Perubahan Waktu atau Tidak Terlaksana, wajib mengisi Alasan Perubahan / Kendala Teknis untuk LPJ.',
        'error'
      );
      return;
    }

    const effectiveBidang = capability.isBphBidang
      ? capability.unitBidang || formState.unit_bidang
      : formState.unit_bidang;

    const docs = formState.dokumentasi_raw
      .split(/\n|,/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s));

    setSaving(true);
    try {
      await saveWorkspaceProgram({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'BPH_BIDANG',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        programId: editingId || undefined,
        data: {
          unit_bidang: effectiveBidang,
          nama_program: formState.nama_program.trim(),
          tujuan: (formState.tor.tujuan || formState.tujuan).trim(),
          target_output: formState.target_output.trim(),
          estimasi_biaya: Number(formState.estimasi_biaya) || 0,
          realisasi_biaya: Number(formState.realisasi_biaya) || 0,
          linked_letter_ids: formState.linked_letter_ids,
          linked_agenda_ids: formState.linked_agenda_ids,
          status_realisasi: formState.status_realisasi,
          alasan_perubahan: formState.alasan_perubahan.trim(),
          kendala_teknis: formState.kendala_teknis.trim(),
          dokumentasi_urls: docs,
          tanggal_rencana: formState.tanggal_rencana,
          tanggal_realisasi: formState.tanggal_realisasi,
          pic_name: formState.pic_name.trim(),
          tor: sanitizeTorPayload(formState.tor),
        },
      });
      showToast(
        editingId ? 'Program kerja diperbarui & siap dilampirkan ke LPJ.' : 'Program kerja ditambahkan.',
        'success'
      );
      setIsModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan program kerja.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProgram = async (p: WorkspaceProgram) => {
    if (!user?.uid) return;
    try {
      await removeWorkspaceProgram({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        program: p,
      });
      showToast('Program kerja dihapus', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus program kerja', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Realization Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Total Program Kerja</p>
          <p className="text-xl font-black text-[var(--text-main)] mt-0.5">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
          <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Terlaksana</p>
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
            {stats.terlaksana}
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
          <p className="text-[11px] font-semibold text-amber-500">Perubahan Waktu</p>
          <p className="text-xl font-black text-amber-500 mt-0.5">{stats.perubahan}</p>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5">
          <p className="text-[11px] font-semibold text-rose-500">Tidak Terlaksana</p>
          <p className="text-xl font-black text-rose-500 mt-0.5">{stats.tidakTerlaksana}</p>
        </div>
      </div>

      {/* Filter & Create Bar */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bidangFilter}
            onChange={(e) => setBidangFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
          >
            <option value="Semua">Semua Unit / Bidang</option>
            {bidangOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
          >
            <option value="Semua">Semua Status</option>
            <option value="Direncanakan">Direncanakan</option>
            <option value="Terlaksana">Terlaksana</option>
            <option value="Perubahan Waktu">Perubahan Waktu</option>
            <option value="Tidak Terlaksana">Tidak Terlaksana</option>
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
        >
          <Plus size={14} />
          <span>
            Tambah Program {capability.isBphBidang ? `(${capability.unitBidang})` : 'Kerja'}
          </span>
        </button>
      </div>

      {/* Program Cards */}
      {filteredPrograms.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-10 text-center space-y-2">
          <ClipboardList size={28} className="mx-auto text-[var(--text-muted)] opacity-60" />
          <p className="text-sm font-bold text-[var(--text-main)]">
            Belum Ada Program Kerja Terdaftar
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Setiap Waka, Departemen, Badan, maupun Lembaga dapat menginput program kerja, menautkan surat & agenda presensi QR, dan mencatat realisasinya untuk LPJ.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredPrograms.map((p) => {
            const linkedAgendas = agendas.filter((a) => (p.linked_agenda_ids || []).includes(a.id));
            const linkedLetters = letters.filter((l) => (p.linked_letter_ids || []).includes(l.id));
            const totalParticipants = linkedAgendas.reduce(
              (acc, a) => acc + (attendanceCountByAgenda.get(a.id) || 0),
              0
            );
            const canEditThisProgram =
              capability.canManageStructure ||
              p.created_by === user?.uid ||
              p.unit_bidang === capability.unitBidang;

            return (
              <div
                key={p.id}
                className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <span className="inline-block px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                        {safeRenderText(p.unit_bidang)}
                      </span>
                      <h3 className="text-sm font-black text-[var(--text-main)]">
                        {safeRenderText(p.nama_program)}
                      </h3>
                    </div>

                    <span
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[10px] font-bold border',
                        p.status_realisasi === 'Terlaksana'
                          ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                          : p.status_realisasi === 'Perubahan Waktu'
                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                            : p.status_realisasi === 'Tidak Terlaksana'
                              ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
                              : 'bg-sky-500/10 text-sky-500 border-sky-500/30'
                      )}
                    >
                      {safeRenderText(p.status_realisasi)}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text-muted)]">
                    <strong className="text-[var(--text-main)]">Target Output:</strong>{' '}
                    {safeRenderText(p.target_output)}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-2.5">
                    <div>
                      <span className="text-[var(--text-muted)]">Estimasi / Realisasi Biaya:</span>
                      <p className="font-bold text-[var(--text-main)]">
                        {formatRupiah(p.estimasi_biaya)} / {formatRupiah(p.realisasi_biaya ?? p.estimasi_biaya)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Jadwal / Realisasi:</span>
                      <p className="font-bold text-[var(--text-main)]">
                        {toReadableDateString(p.tanggal_rencana)}
                        {p.tanggal_realisasi ? ` → ${toReadableDateString(p.tanggal_realisasi)}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Linked Artifacts */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <FileText size={12} className="text-sky-500" />
                      {linkedLetters.length} Surat Keluar
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <Calendar size={12} className="text-emerald-500" />
                      {linkedAgendas.length} Agenda
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <QrCode size={12} className="text-emerald-500" />
                      {totalParticipants} Presensi QR
                    </span>
                    {p.dokumentasi_urls?.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                        <ImageIcon size={12} className="text-amber-500" />
                        {p.dokumentasi_urls.length} Dokumentasi
                      </span>
                    )}
                    {hasTorContent(p.tor) && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 font-semibold">
                        <FileSpreadsheet size={12} />
                        TOR ({p.tor?.susunan_acara?.length || 0} sesi)
                      </span>
                    )}
                  </div>

                  {(p.alasan_perubahan || p.kendala_teknis) && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-2.5 text-[11px] text-amber-600 dark:text-amber-400 space-y-0.5">
                      {p.alasan_perubahan && (
                        <p>
                          <strong>Alasan Perubahan Waktu:</strong> {safeRenderText(p.alasan_perubahan)}
                        </p>
                      )}
                      {p.kendala_teknis && (
                        <p>
                          <strong>Kendala Teknis:</strong> {safeRenderText(p.kendala_teknis)}
                        </p>
                      )}
                    </div>
                  )}

                  {p.dokumentasi_urls?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {p.dokumentasi_urls.map((url, idx) => (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-500 hover:underline"
                        >
                          <ExternalLink size={11} />
                          <span>Dokumentasi #{idx + 1}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--border-main)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>PJ: {safeRenderText(p.pic_name || p.created_by_name)}</span>
                  <div className="flex items-center gap-2">
                    {hasTorContent(p.tor) && p.tor && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewTorTarget({
                            title: p.nama_program,
                            categoryLabel: 'Program Kerja',
                            organizer: workspace.nama_lembaga,
                            unitBidang: p.unit_bidang,
                            tanggalLabel: toReadableDateString(p.tanggal_rencana),
                            pjName: p.pic_name || p.created_by_name,
                            estimasiBiaya: p.estimasi_biaya,
                            tor: p.tor!,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold hover:bg-emerald-500/20 cursor-pointer"
                      >
                        <FileSpreadsheet size={12} /> TOR / PDF
                      </button>
                    )}
                    {canEditThisProgram && (
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] text-[var(--text-main)] font-semibold hover:bg-[var(--bg-app)] cursor-pointer"
                      >
                        <Edit3 size={12} /> Edit & Status
                      </button>
                    )}
                    {capability.canManageStructure && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProgram(p)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        title="Hapus program"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Program Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveProgram}
            className="w-full max-w-2xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[92dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                {editingId ? 'Perbarui Program Kerja & Realisasi' : 'Tambah Program Kerja End-to-End'}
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
                  Unit / Bidang Pengampu *
                </label>
                {capability.isBphBidang ? (
                  <input
                    type="text"
                    readOnly
                    value={capability.unitBidang || formState.unit_bidang}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-emerald-500"
                  />
                ) : (
                  <select
                    value={formState.unit_bidang}
                    onChange={(e) => setFormState((p) => ({ ...p, unit_bidang: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                  >
                    {bidangOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Status Realisasi *
                </label>
                <select
                  value={formState.status_realisasi}
                  onChange={(e) =>
                    setFormState((p) => ({
                      ...p,
                      status_realisasi: e.target.value as ProgramRealizationStatus,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold"
                >
                  <option value="Direncanakan">Direncanakan</option>
                  <option value="Terlaksana">Terlaksana</option>
                  <option value="Perubahan Waktu">Perubahan Waktu</option>
                  <option value="Tidak Terlaksana">Tidak Terlaksana</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Nama Program Kerja *
              </label>
              <input
                type="text"
                required
                value={formState.nama_program}
                onChange={(e) => setFormState((p) => ({ ...p, nama_program: e.target.value }))}
                placeholder="Misal: MAKESTA Raya Zona 1 & Pelatihan Administrasi"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Target Output Terukur *
              </label>
              <textarea
                rows={2}
                required
                value={formState.target_output}
                onChange={(e) => setFormState((p) => ({ ...p, target_output: e.target.value }))}
                placeholder="Misal: Terlahir 50 kader baru ber-NIA aktif dan 2 PK baru terakreditasi."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Estimasi Biaya (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={formState.estimasi_biaya}
                  onChange={(e) => setFormState((p) => ({ ...p, estimasi_biaya: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Realisasi Biaya (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={formState.realisasi_biaya}
                  onChange={(e) => setFormState((p) => ({ ...p, realisasi_biaya: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tanggal Rencana
                </label>
                <input
                  type="date"
                  value={formState.tanggal_rencana}
                  onChange={(e) => setFormState((p) => ({ ...p, tanggal_rencana: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tanggal Realisasi
                </label>
                <input
                  type="date"
                  value={formState.tanggal_realisasi}
                  onChange={(e) => setFormState((p) => ({ ...p, tanggal_realisasi: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            {/* TOR & Kerangka Kegiatan */}
            <TorBuilderSection
              value={formState.tor}
              onChange={(nextTor) => setFormState((p) => ({ ...p, tor: nextTor }))}
              onTujuanMirrorChange={(tujuan) => setFormState((p) => ({ ...p, tujuan }))}
              onApplyRabTotal={(total) => {
                setFormState((p) => ({ ...p, estimasi_biaya: String(total) }));
                showToast('Total RAB diterapkan sebagai Estimasi Biaya program.', 'success');
              }}
              aiContext={{
                namaKegiatan: formState.nama_program,
                kategori: 'Program Kerja',
                penyelenggara: workspace.nama_lembaga,
                unitBidang: formState.unit_bidang,
                tingkat: workspace.tingkatan,
                banom: workspace.banom,
                tanggal: formState.tanggal_rencana
                  ? toReadableDateString(formState.tanggal_rencana)
                  : undefined,
                targetPeserta: formState.target_output,
                deskripsi: formState.tujuan,
                estimasiBiaya: Number(formState.estimasi_biaya) || 0,
              }}
              onPreviewDraft={() =>
                setPreviewTorTarget({
                  title: formState.nama_program || 'Draf Program Kerja',
                  categoryLabel: 'Program Kerja',
                  organizer: workspace.nama_lembaga,
                  unitBidang: formState.unit_bidang,
                  tanggalLabel: toReadableDateString(formState.tanggal_rencana),
                  pjName: formState.pic_name,
                  estimasiBiaya: Number(formState.estimasi_biaya) || 0,
                  tor: formState.tor,
                })
              }
            />

            {/* Linked Agenda & Surat */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-1.5">
                <p className="text-[11px] font-bold text-[var(--text-main)]">
                  Tautkan Agenda & Presensi QR ({agendas.length})
                </p>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {agendas.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">Belum ada agenda ruang kerja.</p>
                  ) : (
                    agendas.map((a) => (
                      <label key={a.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formState.linked_agenda_ids.includes(a.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFormState((p) => ({
                              ...p,
                              linked_agenda_ids: checked
                                ? [...p.linked_agenda_ids, a.id]
                                : p.linked_agenda_ids.filter((id) => id !== a.id),
                            }));
                          }}
                        />
                        <span className="truncate">{a.title} ({toReadableDateString(a.date)})</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-1.5">
                <p className="text-[11px] font-bold text-[var(--text-main)]">
                  Tautkan Surat Keluar ({letters.length})
                </p>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {letters.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">Belum ada surat keluar ruang kerja.</p>
                  ) : (
                    letters.map((l) => (
                      <label key={l.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formState.linked_letter_ids.includes(l.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFormState((p) => ({
                              ...p,
                              linked_letter_ids: checked
                                ? [...p.linked_letter_ids, l.id]
                                : p.linked_letter_ids.filter((id) => id !== l.id),
                            }));
                          }}
                        />
                        <span className="truncate">{l.nomorSurat} — {l.perihal}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Required reason for changes/cancellation */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Alasan Perubahan Waktu
                </label>
                <textarea
                  rows={2}
                  value={formState.alasan_perubahan}
                  onChange={(e) => setFormState((p) => ({ ...p, alasan_perubahan: e.target.value }))}
                  placeholder="Isi jika jadwal bergeser dari rencana awal..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Kendala Teknis Pelaksanaan
                </label>
                <textarea
                  rows={2}
                  value={formState.kendala_teknis}
                  onChange={(e) => setFormState((p) => ({ ...p, kendala_teknis: e.target.value }))}
                  placeholder="Isi kendala teknis untuk evaluasi LPJ..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Tautan Dokumentasi Foto / Drive (1 URL per baris)
              </label>
              <textarea
                rows={2}
                value={formState.dokumentasi_raw}
                onChange={(e) => setFormState((p) => ({ ...p, dokumentasi_raw: e.target.value }))}
                placeholder="https://drive.google.com/..."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs font-mono"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                <span>{saving ? 'Menyimpan...' : 'Simpan Program Kerja'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <TorPreviewModal
        target={previewTorTarget}
        onClose={() => setPreviewTorTarget(null)}
      />
    </div>
  );
};
