import React, { useState } from 'react';
import QRCode from 'react-qr-code';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  MapPin,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { useWorkspace } from './WorkspaceProvider';
import {
  deleteWorkspaceWithMembers,
  proposePendingUpdate,
  updateWorkspaceDirect,
} from '../../services/workspaceService';
import {
  getSkCountdownInfo,
  safeRenderText,
  toReadableDateString,
} from '../../utils/timestampUtils';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import type {
  Workspace,
  WorkspaceBanom,
  WorkspaceCapability,
  WorkspaceStatusSK,
  WorkspaceTingkatan,
} from '../../types/workspace';

interface WorkspaceProfileLegalityProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
  activeMemberCount: number;
}

export const WorkspaceProfileLegality: React.FC<WorkspaceProfileLegalityProps> = ({
  workspace,
  capability,
  activeMemberCount,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();
  const { switchWorkspace } = useWorkspace();

  const [isEditing, setIsEditing] = useState(false);
  const [isDirectEditing, setIsDirectEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);

  const [formState, setFormState] = useState({
    nama_lembaga: workspace.nama_lembaga || '',
    zona_koorzon: workspace.zona_koorzon || '',
    alamat: workspace.koordinat_gps?.alamat || '',
    lat: String(workspace.koordinat_gps?.lat ?? -6.7076),
    lng: String(workspace.koordinat_gps?.lng ?? 108.5048),
    reason: '',
  });

  const [directForm, setDirectForm] = useState({
    banom: workspace.banom,
    tingkatan: workspace.tingkatan,
    nama_lembaga: workspace.nama_lembaga || '',
    zona_koorzon: workspace.zona_koorzon || '',
    nomor_sk: workspace.nomor_sk || '',
    tgl_mulai_sk: workspace.tgl_mulai_sk || '',
    tgl_berakhir_sk: workspace.tgl_berakhir_sk || '',
    status_sk: workspace.status_sk,
    alamat: workspace.koordinat_gps?.alamat || '',
    lat: String(workspace.koordinat_gps?.lat ?? -6.7076),
    lng: String(workspace.koordinat_gps?.lng ?? 108.5048),
  });

  const pedoman = getPedomanBanomProfile(workspace.banom, workspace.tingkatan);
  const countdown = getSkCountdownInfo(workspace.tgl_berakhir_sk);
  const verifyUrl = `${window.location.origin}/verify?workspace=${encodeURIComponent(
    workspace.id
  )}&sk=${encodeURIComponent(workspace.nomor_sk)}`;

  const latNum = Number(workspace.koordinat_gps?.lat ?? -6.7076);
  const lngNum = Number(workspace.koordinat_gps?.lng ?? 108.5048);
  const mapsUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;

  const handleCopyVerify = async () => {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopiedQr(true);
      showToast('Tautan verifikasi lembaga disalin ke clipboard', 'success');
      setTimeout(() => setCopiedQr(false), 2000);
    } catch {
      showToast('Gagal menyalin tautan verifikasi', 'error');
    }
  };

  const handleProposeUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!capability.isWakilAdminInWindow) {
      showToast(
        'Akses Wakil Admin di luar jendela waktu aktif. Hubungi Admin Utama.',
        'error'
      );
      return;
    }

    const parsedLat = Number(formState.lat);
    const parsedLng = Number(formState.lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      showToast('Koordinat GPS (Latitude / Longitude) tidak valid.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await proposePendingUpdate({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
        target_collection: 'workspaces',
        target_doc_id: workspace.id,
        action_type: 'update',
        old_data: {
          nama_lembaga: workspace.nama_lembaga,
          zona_koorzon: workspace.zona_koorzon,
          koordinat_gps: workspace.koordinat_gps,
        },
        new_data: {
          nama_lembaga: formState.nama_lembaga.trim() || workspace.nama_lembaga,
          zona_koorzon: formState.zona_koorzon.trim(),
          koordinat_gps: {
            lat: parsedLat,
            lng: parsedLng,
            alamat: formState.alamat.trim(),
          },
        },
        reason:
          formState.reason.trim() ||
          'Pembaruan profil & koordinat sekretariat Ruang Kerja Pimpinan',
        actor: {
          uid: user.uid,
          actorName:
            userData?.displayName || user.displayName || user.email || 'Wakil Admin',
          actorEmail: user.email,
        },
      });
      showToast(
        'Usulan pembaruan profil lembaga dikirim ke antrean moderasi Admin Utama.',
        'success'
      );
      setIsEditing(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengajukan pembaruan profil.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !capability.isDeveloperFullControl) return;
    const parsedLat = Number(directForm.lat);
    const parsedLng = Number(directForm.lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      showToast('Koordinat GPS (Latitude / Longitude) tidak valid.', 'error');
      return;
    }
    if (!directForm.nama_lembaga.trim() || !directForm.nomor_sk.trim()) {
      showToast('Nama lembaga dan Nomor SK wajib diisi.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await updateWorkspaceDirect({
        workspace,
        updates: {
          banom: directForm.banom,
          tingkatan: directForm.tingkatan,
          nama_lembaga: directForm.nama_lembaga.trim(),
          zona_koorzon: directForm.zona_koorzon.trim(),
          nomor_sk: directForm.nomor_sk.trim(),
          tgl_mulai_sk: directForm.tgl_mulai_sk,
          tgl_berakhir_sk: directForm.tgl_berakhir_sk,
          status_sk: directForm.status_sk,
          koordinat_gps: {
            lat: parsedLat,
            lng: parsedLng,
            alamat: directForm.alamat.trim(),
          },
        },
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
        roleWorkspace: 'DEVELOPER',
      });
      showToast('Profil & legalitas ruang kerja diperbarui langsung (Developer).', 'success');
      setIsDirectEditing(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui ruang kerja.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!user?.uid || !capability.isDeveloperFullControl) return;
    setSubmitting(true);
    try {
      await deleteWorkspaceWithMembers({
        workspace,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
        roleWorkspace: 'DEVELOPER',
      });
      showToast(`Ruang Kerja "${workspace.nama_lembaga}" dihapus.`, 'info');
      setConfirmDeleteOpen(false);
      await switchWorkspace('personal');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus ruang kerja.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Identity & QR Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div
                className={cn(
                  'w-12 h-12 rounded-2xl flex items-center justify-center font-black text-base shrink-0',
                  workspace.banom === 'IPPNU'
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/25'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25'
                )}
              >
                {workspace.tingkatan}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                    {workspace.banom} · {workspace.tingkatan}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]">
                    SK v{workspace.sk_version || 1}
                  </span>
                  <span
                    className={cn(
                      'px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border',
                      workspace.status_sk === 'active'
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                        : 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                    )}
                  >
                    {workspace.status_sk === 'active' ? 'SK Aktif & Terverifikasi' : safeRenderText(workspace.status_sk)}
                  </span>
                </div>
                <h2 className="text-xl font-black tracking-tight text-[var(--text-main)] mt-1.5">
                  {safeRenderText(workspace.nama_lembaga)}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Wilayah / Zona: {safeRenderText(workspace.zona_koorzon, 'Belum ditentukan')} · {activeMemberCount} Pengurus Aktif
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {capability.isDeveloperFullControl && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setDirectForm({
                        banom: workspace.banom,
                        tingkatan: workspace.tingkatan,
                        nama_lembaga: workspace.nama_lembaga || '',
                        zona_koorzon: workspace.zona_koorzon || '',
                        nomor_sk: workspace.nomor_sk || '',
                        tgl_mulai_sk: workspace.tgl_mulai_sk || '',
                        tgl_berakhir_sk: workspace.tgl_berakhir_sk || '',
                        status_sk: workspace.status_sk,
                        alamat: workspace.koordinat_gps?.alamat || '',
                        lat: String(workspace.koordinat_gps?.lat ?? -6.7076),
                        lng: String(workspace.koordinat_gps?.lng ?? 108.5048),
                      });
                      setIsDirectEditing(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                  >
                    <Edit3 size={14} />
                    <span>Edit Langsung (Developer)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Hapus Ruang Kerja</span>
                  </button>
                </>
              )}

              {capability.isWakilAdmin && !capability.isDeveloperFullControl && (
                <button
                  type="button"
                  onClick={() => {
                    setFormState({
                      nama_lembaga: workspace.nama_lembaga || '',
                      zona_koorzon: workspace.zona_koorzon || '',
                      alamat: workspace.koordinat_gps?.alamat || '',
                      lat: String(workspace.koordinat_gps?.lat ?? -6.7076),
                      lng: String(workspace.koordinat_gps?.lng ?? 108.5048),
                      reason: '',
                    });
                    setIsEditing(true);
                  }}
                  disabled={!capability.isWakilAdminInWindow}
                  title={
                    capability.isWakilAdminInWindow
                      ? 'Ajukan pembaruan profil & koordinat lembaga'
                      : 'Jendela waktu akses Wakil Admin sedang nonaktif'
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                    capability.isWakilAdminInWindow
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                      : 'bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)] opacity-60 cursor-not-allowed'
                  )}
                >
                  <Edit3 size={14} />
                  <span>Ajukan Ubah Profil</span>
                </button>
              )}
            </div>
          </div>

          {/* SK Countdown & Legal Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <ShieldCheck size={13} className="text-emerald-500" />
                <span>Nomor SK</span>
              </div>
              <p className="text-xs font-bold text-[var(--text-main)] break-all">
                {safeRenderText(workspace.nomor_sk)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <Calendar size={13} className="text-sky-500" />
                <span>Masa Berlaku SK</span>
              </div>
              <p className="text-xs font-bold text-[var(--text-main)]">
                {toReadableDateString(workspace.tgl_mulai_sk)} –{' '}
                {toReadableDateString(workspace.tgl_berakhir_sk)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <Clock
                  size={13}
                  className={
                    countdown.status === 'expired'
                      ? 'text-rose-500'
                      : countdown.status === 'expiring_soon'
                        ? 'text-amber-500'
                        : 'text-emerald-500'
                  }
                />
                <span>Hitung Mundur SK</span>
              </div>
              <p
                className={cn(
                  'text-xs font-black',
                  countdown.status === 'expired'
                    ? 'text-rose-500'
                    : countdown.status === 'expiring_soon'
                      ? 'text-amber-500'
                      : 'text-emerald-600 dark:text-emerald-400'
                )}
              >
                {countdown.label}
              </p>
            </div>
          </div>

          {/* GPS Coordinates & Address */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <MapPin size={18} className="text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-bold text-[var(--text-main)]">
                  Koordinat & Sekretariat Resmi
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {safeRenderText(
                    workspace.koordinat_gps?.alamat,
                    'Alamat sekretariat belum dilengkapi'
                  )}
                </p>
                <p className="text-[11px] font-mono text-[var(--text-muted)]">
                  GPS: {latNum.toFixed(6)}, {lngNum.toFixed(6)}
                </p>
              </div>
            </div>

            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] shrink-0"
            >
              <span>Buka Google Maps</span>
              <ExternalLink size={13} />
            </a>
          </div>

          {/* Pedoman PP IPNU / PP IPPNU */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-black text-[var(--text-main)]">
                Acuan Pedoman Resmi: {pedoman.pedomanTitle}
              </p>
              <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                Kode Indeks {pedoman.kodeOrganisasi}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Masa Khidmat Baku</p>
                <p className="font-bold text-[var(--text-main)] mt-0.5">{pedoman.masaKhidmatLabel}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Forum Permusyawaratan</p>
                <p className="font-bold text-[var(--text-main)] mt-0.5">{pedoman.forumTertinggi}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Pengesah SK Tingkatan</p>
                <p className="font-bold text-[var(--text-main)] mt-0.5">{pedoman.instansiPengesahSk}</p>
              </div>
            </div>
          </div>
        </div>

        {/* QR Verification Card */}
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 flex flex-col items-center justify-between text-center gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Building2 size={11} /> Verifikasi Legalitas
            </span>
            <h3 className="text-sm font-black text-[var(--text-main)]">
              QR Code Identitas Lembaga
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Pindai untuk verifikasi status keabsahan SK & ruang kerja resmi.
            </p>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-zinc-200 shadow-sm">
            <QRCode value={verifyUrl} size={148} level="M" />
          </div>

          <div className="w-full space-y-2">
            <p className="text-[10px] font-mono text-[var(--text-muted)] break-all line-clamp-2">
              ID: {workspace.id}
            </p>
            <button
              type="button"
              onClick={handleCopyVerify}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
            >
              {copiedQr ? <CheckCircle2 size={14} className="text-emerald-500" /> : <Copy size={14} />}
              <span>{copiedQr ? 'Tautan Disalin' : 'Salin Tautan Verifikasi'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Direct Edit Workspace (Developer Full Control) */}
      {isDirectEditing && capability.isDeveloperFullControl && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleDirectSave}
            className="w-full max-w-xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[92dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Edit Langsung Profil &amp; Legalitas SK (Developer)
              </h3>
              <button
                type="button"
                onClick={() => setIsDirectEditing(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Banom
                </label>
                <select
                  value={directForm.banom}
                  onChange={(e) =>
                    setDirectForm((p) => ({ ...p, banom: e.target.value as WorkspaceBanom }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="IPNU">IPNU</option>
                  <option value="IPPNU">IPPNU</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Tingkatan
                </label>
                <select
                  value={directForm.tingkatan}
                  onChange={(e) =>
                    setDirectForm((p) => ({
                      ...p,
                      tingkatan: e.target.value as WorkspaceTingkatan,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="PC">PC</option>
                  <option value="PAC">PAC</option>
                  <option value="PK">PK</option>
                  <option value="PR">PR</option>
                  <option value="PAR">PAR</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Status SK
                </label>
                <select
                  value={directForm.status_sk}
                  onChange={(e) =>
                    setDirectForm((p) => ({
                      ...p,
                      status_sk: e.target.value as WorkspaceStatusSK,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="active">active</option>
                  <option value="pending">pending</option>
                  <option value="expired">expired</option>
                  <option value="rejected">rejected</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Nama Lembaga *
                </label>
                <input
                  type="text"
                  required
                  value={directForm.nama_lembaga}
                  onChange={(e) => setDirectForm((p) => ({ ...p, nama_lembaga: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Zona Koorzon
                </label>
                <input
                  type="text"
                  value={directForm.zona_koorzon}
                  onChange={(e) => setDirectForm((p) => ({ ...p, zona_koorzon: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Nomor SK *
                </label>
                <input
                  type="text"
                  required
                  value={directForm.nomor_sk}
                  onChange={(e) => setDirectForm((p) => ({ ...p, nomor_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Tgl Mulai SK
                </label>
                <input
                  type="date"
                  value={directForm.tgl_mulai_sk}
                  onChange={(e) => setDirectForm((p) => ({ ...p, tgl_mulai_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Tgl Berakhir SK
                </label>
                <input
                  type="date"
                  value={directForm.tgl_berakhir_sk}
                  onChange={(e) => setDirectForm((p) => ({ ...p, tgl_berakhir_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                Alamat Sekretariat
              </label>
              <textarea
                rows={2}
                value={directForm.alamat}
                onChange={(e) => setDirectForm((p) => ({ ...p, alamat: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Latitude GPS
                </label>
                <input
                  type="text"
                  required
                  value={directForm.lat}
                  onChange={(e) => setDirectForm((p) => ({ ...p, lat: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Longitude GPS
                </label>
                <input
                  type="text"
                  required
                  value={directForm.lng}
                  onChange={(e) => setDirectForm((p) => ({ ...p, lng: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsDirectEditing(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                <span>{submitting ? 'Menyimpan...' : 'Simpan Langsung'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Confirm Delete Workspace (Developer Full Control) */}
      {confirmDeleteOpen && capability.isDeveloperFullControl && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-black text-rose-500">Hapus Ruang Kerja Pimpinan?</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Anda akan menghapus Ruang Kerja <strong>{workspace.nama_lembaga}</strong> beserta seluruh daftar pengurus tertaut SK. Aksi ini tidak dapat dibatalkan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteWorkspace}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {submitting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Propose Workspace Profile Edit */}
      {isEditing && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleProposeUpdate}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Ajukan Pembaruan Profil Lembaga (Moderasi Admin)
              </h3>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Nama Lembaga
                </label>
                <input
                  type="text"
                  required
                  value={formState.nama_lembaga}
                  onChange={(e) => setFormState((p) => ({ ...p, nama_lembaga: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Zona Koorzon / Wilayah
                </label>
                <input
                  type="text"
                  value={formState.zona_koorzon}
                  onChange={(e) => setFormState((p) => ({ ...p, zona_koorzon: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Alamat Sekretariat
                </label>
                <textarea
                  rows={2}
                  value={formState.alamat}
                  onChange={(e) => setFormState((p) => ({ ...p, alamat: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                    Latitude GPS
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.lat}
                    onChange={(e) => setFormState((p) => ({ ...p, lat: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                    Longitude GPS
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.lng}
                    onChange={(e) => setFormState((p) => ({ ...p, lng: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Alasan Pembaruan
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: Perpindahan alamat sekretariat PAC..."
                  value={formState.reason}
                  onChange={(e) => setFormState((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <Send size={13} />
                <span>{submitting ? 'Mengirim...' : 'Kirim ke Moderasi'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
