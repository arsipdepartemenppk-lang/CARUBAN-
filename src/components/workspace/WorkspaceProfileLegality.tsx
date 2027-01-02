import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'react-qr-code';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { useWorkspace } from './WorkspaceProvider';
import {
  attachWorkspaceSkDocument,
  deleteWorkspaceWithMembers,
  proposePendingUpdate,
  syncSinglePkAndWorkspace,
  syncWorkspaceStatutoryEndDate,
  updateWorkspaceDirect,
} from '../../services/workspaceService';
import {
  getSkCountdownInfo,
  safeRenderText,
  toReadableDateString,
} from '../../utils/timestampUtils';
import {
  computeDefaultSkEndDate,
  getMasaKhidmatYearsByTingkatan,
  getPedomanBanomProfile,
  resolveEffectiveWorkspaceSkDates,
} from '../../utils/pedomanIpnuIppnu';
import { uploadDocumentFile } from '../../utils/uploadUtils';
import { validateSkKepengurusanFile } from '../../utils/documentValidation';
import { buildWorkspaceVerifyUrl } from '../../utils/skVerifyUtils';
import { isAdminOrDeveloper } from '../../utils/rbac';
import {
  evaluatePkCompleteness,
  matchWorkspaceToPk,
} from '../../utils/pkWorkspaceSync';
import { authFetch } from '../../utils/authFetch';
import {
  extractMediaIdFromUrl,
  resolveSpBlobFromBrowserCache,
} from '../../utils/spClientCache';
import { mapMasterPkDoc, type MasterPK } from '../../services/pkService';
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
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { switchWorkspace, canPublishSk } = useWorkspace();

  const [isEditing, setIsEditing] = useState(false);
  const [isDirectEditing, setIsDirectEditing] = useState(false);
  const [isDirectEndManual, setIsDirectEndManual] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncingStatutory, setSyncingStatutory] = useState(false);
  const [syncingDatesFromSp, setSyncingDatesFromSp] = useState(false);
  const [uploadingSkFile, setUploadingSkFile] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);
  const [matchedMasterPk, setMatchedMasterPk] = useState<MasterPK | null>(null);
  const [loadingMasterPk, setLoadingMasterPk] = useState(false);
  const [syncingMasterPk, setSyncingMasterPk] = useState(false);
  const [pkReloadNonce, setPkReloadNonce] = useState(0);
  const qrWrapperRef = useRef<HTMLDivElement>(null);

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
  const resolvedDates = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: workspace.tgl_mulai_sk,
    tglBerakhirSk: workspace.tgl_berakhir_sk,
    tingkatan: workspace.tingkatan,
  });
  const effectiveStartDate = resolvedDates.tglMulaiSk || workspace.tgl_mulai_sk;
  const effectiveEndDate = resolvedDates.effectiveEndDate || workspace.tgl_berakhir_sk;
  const countdown = getSkCountdownInfo(effectiveEndDate);
  const durationEval = resolvedDates.durationEval;
  const verifyPath = `/verify?workspace=${encodeURIComponent(
    workspace.id
  )}&sk=${encodeURIComponent(workspace.nomor_sk)}`;
  const verifyUrl = buildWorkspaceVerifyUrl(
    window.location.origin,
    workspace.id,
    workspace.nomor_sk
  );

  const latNum = Number(workspace.koordinat_gps?.lat ?? -6.7076);
  const lngNum = Number(workspace.koordinat_gps?.lng ?? 108.5048);
  const mapsUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;
  const isGlobalAdmin = isAdminOrDeveloper(role);

  useEffect(() => {
    if (workspace.tingkatan !== 'PK' || !user?.uid) {
      setMatchedMasterPk(null);
      return;
    }
    let cancelled = false;
    setLoadingMasterPk(true);
    getDocs(query(collection(db, 'master_pk'), limit(400)))
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs.map((d) => mapMasterPkDoc(d.id, d.data()));
        setMatchedMasterPk(matchWorkspaceToPk(workspace, list));
      })
      .catch((err) => {
        console.warn('Load Master PK for workspace notice:', err?.message || err);
      })
      .finally(() => {
        if (!cancelled) setLoadingMasterPk(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace, user?.uid, pkReloadNonce]);

  const pkCompleteness = useMemo(
    () => (matchedMasterPk ? evaluatePkCompleteness(matchedMasterPk, workspace) : null),
    [matchedMasterPk, workspace]
  );

  const handleSyncMasterPkPair = async () => {
    if (!user?.uid) return;
    setSyncingMasterPk(true);
    try {
      const res = await syncSinglePkAndWorkspace({
        pk: matchedMasterPk,
        workspace,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'ADMIN_UTAMA',
      });
      setPkReloadNonce((n) => n + 1);
      if (res.createdPkId) {
        showToast('Komisariat berhasil didaftarkan & disinkronkan ke Master PK.', 'success');
      } else if (res.updatedPk || res.updatedWorkspace) {
        showToast('Master PK dan Ruang Kerja PK berhasil disinkronkan.', 'success');
      } else {
        showToast('Data Master PK dan Ruang Kerja PK sudah selaras.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan Master PK dengan Ruang Kerja.', 'error');
    } finally {
      setSyncingMasterPk(false);
    }
  };

  const handleCopyVerify = async () => {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopiedQr(true);
      showToast('Tautan verifikasi SP disalin ke clipboard', 'success');
      setTimeout(() => setCopiedQr(false), 2000);
    } catch {
      showToast('Gagal menyalin tautan verifikasi', 'error');
    }
  };

  const handleDownloadQrPng = () => {
    const svgElement = qrWrapperRef.current?.querySelector('svg');
    if (!svgElement) {
      showToast('QR Code belum siap diunduh.', 'error');
      return;
    }

    const svgData = new XMLSerializer().serializeToString(svgElement);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      try {
        const width = 640;
        const height = 760;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);

        ctx.strokeStyle = '#e4e4e7';
        ctx.lineWidth = 4;
        ctx.strokeRect(16, 16, width - 32, height - 32);

        ctx.fillStyle = workspace.banom === 'IPPNU' ? '#0284c7' : '#059669';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`VERIFIKASI SP KEPENGURUSAN ${workspace.banom}`, width / 2, 68);

        ctx.fillStyle = '#09090b';
        ctx.font = 'bold 22px sans-serif';
        const title = String(workspace.nama_lembaga || 'Pimpinan IPNU-IPPNU').slice(0, 48);
        ctx.fillText(title, width / 2, 104);

        const qrSize = 440;
        ctx.drawImage(img, (width - qrSize) / 2, 138, qrSize, qrSize);

        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 18px monospace';
        ctx.fillText(`No. SP: ${String(workspace.nomor_sk || '-')}`.slice(0, 52), width / 2, 628);

        ctx.fillStyle = '#52525b';
        ctx.font = '16px sans-serif';
        ctx.fillText(
          `Masa Khidmat: ${toReadableDateString(effectiveStartDate)} – ${toReadableDateString(effectiveEndDate)}`,
          width / 2,
          664
        );
        ctx.font = '14px sans-serif';
        ctx.fillText('Pindai QR untuk cek keabsahan & masa berlaku SP resmi', width / 2, 702);

        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        const safeSlug = String(workspace.nama_lembaga || workspace.id)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        link.href = pngUrl;
        link.download = `qr-sp-${safeSlug || workspace.id}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('Gambar QR Code SP kepengurusan berhasil diunduh', 'success');
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      showToast('Gagal merender gambar QR Code.', 'error');
    };

    img.src = objectUrl;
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
      showToast('Nama lembaga dan Nomor SP wajib diisi.', 'error');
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

  const handleSyncStatutoryTenure = async () => {
    if (!user?.uid || !(canPublishSk || capability.isDeveloperFullControl)) return;
    setSyncingStatutory(true);
    try {
      const nextEnd = await syncWorkspaceStatutoryEndDate({
        workspace,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Sekretaris PC',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'SEKRETARIS_PC',
      });
      showToast(
        `Masa berlaku SP ${workspace.tingkatan} disesuaikan ke ${pedoman.masaKhidmatLabel} (s.d. ${toReadableDateString(nextEnd)}).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan masa khidmat SP.', 'error');
    } finally {
      setSyncingStatutory(false);
    }
  };

  const handleSyncDatesFromSp = async () => {
    if (!user?.uid || !workspace.sk_file_url || syncingDatesFromSp) return;
    if (!(isGlobalAdmin || canPublishSk || capability.isDeveloperFullControl)) return;
    setSyncingDatesFromSp(true);
    try {
      const res = await authFetch('/api/drive-pk/sync-from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileSpUrl: workspace.sk_file_url,
          fileName: workspace.sk_file_name || '',
          organisasi: workspace.banom,
          namaPk: workspace.nama_lembaga,
          nomorSp: workspace.nomor_sk,
        }),
      });
      let data = await res.json().catch(() => ({}));

      if ((!res.ok || !data?.ok) && !/drive\.google\.com|docs\.google\.com/i.test(workspace.sk_file_url)) {
        try {
          const cached = await resolveSpBlobFromBrowserCache(
            workspace.sk_file_url,
            workspace.sk_file_name || 'surat_pengesahan.pdf'
          );
          if (cached) {
            const form = new FormData();
            form.append('file', cached.blob, cached.fileName);
            form.append('organisasi', workspace.banom || '');
            form.append('namaPk', workspace.nama_lembaga || '');
            form.append('nomorSp', workspace.nomor_sk || '');
            const mediaId = extractMediaIdFromUrl(workspace.sk_file_url);
            if (mediaId) {
              form.append('rehydrateMediaId', mediaId);
            }
            const upRes = await authFetch('/api/drive-pk/sync-upload', {
              method: 'POST',
              body: form,
            });
            const upData = await upRes.json().catch(() => ({}));
            if (upRes.ok && upData?.ok) {
              data = upData;
            } else if (upData?.error) {
              data = upData;
            }
          }
        } catch {
          // keep original server error below
        }
      }

      if (!data?.ok) {
        const rawErr = String(data?.error || '');
        const friendlyErr = /File media lokal tidak ditemukan/i.test(rawErr)
          ? 'File SP sementara di server terhapus setelah server dimulai ulang. Silakan unggah ulang file PDF SP melalui tombol "Perbarui File PDF SP Asli" di kartu QR Code.'
          : rawErr || 'Gagal membaca tanggal dari file SP.';
        showToast(friendlyErr, 'error');
        return;
      }

      const rawStart = String(data.tanggalDitetapkan || '').trim();
      const rawEnd = String(data.tanggalBerakhir || '').trim();
      const rawMasa = String(data.masaKhidmat || '').trim();
      const rawNomor = String(data.nomorSp || '').trim();

      let nextStart = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
      let nextEnd = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';

      if (!nextStart && !nextEnd && /^20\d{2}-20\d{2}$/.test(rawMasa)) {
        const [y1, y2] = rawMasa.split('-');
        nextStart = `${y1}-01-01`;
        nextEnd = `${y2}-12-31`;
      } else if (nextStart && !nextEnd) {
        nextEnd = computeDefaultSkEndDate(nextStart, workspace.tingkatan);
      }

      if (!nextStart && !nextEnd) {
        showToast(
          'Tanggal berlaku belum terbaca otomatis dari file SP. Gunakan Edit Langsung untuk menyesuaikan manual.',
          'info'
        );
        return;
      }

      if (nextStart && nextEnd && nextEnd < nextStart) {
        const tmp = nextStart;
        nextStart = nextEnd;
        nextEnd = tmp;
      }

      const updates: Parameters<typeof updateWorkspaceDirect>[0]['updates'] = {};
      if (nextStart) updates.tgl_mulai_sk = nextStart;
      if (nextEnd) updates.tgl_berakhir_sk = nextEnd;
      if (rawNomor && rawNomor !== '-' && rawNomor !== workspace.nomor_sk) {
        updates.nomor_sk = rawNomor;
      }

      await updateWorkspaceDirect({
        workspace,
        updates,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || (role === 'developer' ? 'DEVELOPER' : 'ADMIN_UTAMA'),
      });

      if (workspace.tingkatan === 'PK' && matchedMasterPk) {
        await syncSinglePkAndWorkspace({
          pk: matchedMasterPk,
          workspace: { ...workspace, ...updates },
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Admin',
            actorEmail: user.email,
          },
          roleWorkspace: capability.roleWorkspace || 'ADMIN_UTAMA',
        });
        setPkReloadNonce((n) => n + 1);
      }

      showToast(
        `Tanggal SP disinkronkan dari dokumen asli: ${toReadableDateString(nextStart || workspace.tgl_mulai_sk)} s.d. ${toReadableDateString(nextEnd || workspace.tgl_berakhir_sk)}.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan tanggal dari file SP.', 'error');
    } finally {
      setSyncingDatesFromSp(false);
    }
  };

  const handleAttachSkPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user?.uid) return;
    setUploadingSkFile(true);
    try {
      const check = await validateSkKepengurusanFile(file);
      if (!check.valid) {
        showToast(
          check.error || 'Berkas ditolak: hanya file PDF SP Kepengurusan resmi yang diperbolehkan.',
          'error'
        );
        return;
      }
      const uploaded = await uploadDocumentFile(file, 'sk-kepengurusan', user.uid);
      await attachWorkspaceSkDocument({
        workspace,
        sk_file_url: uploaded.url,
        sk_file_name: uploaded.fileName,
        syncLampiran: true,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Sekretaris PC',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'SEKRETARIS_PC',
      });
      showToast('Berkas PDF SP & daftar pengurus berhasil ditautkan ke QR Code.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah berkas PDF SP.', 'error');
    } finally {
      setUploadingSkFile(false);
    }
  };

  const handleSyncLampiranOnly = async () => {
    if (!user?.uid) return;
    setUploadingSkFile(true);
    try {
      await attachWorkspaceSkDocument({
        workspace,
        syncLampiran: true,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Sekretaris PC',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'SEKRETARIS_PC',
      });
      showToast('Salinan susunan pengurus berhasil disinkronkan ke QR Code SP.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan lampiran SP.', 'error');
    } finally {
      setUploadingSkFile(false);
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
                    SP v{workspace.sk_version || 1}
                  </span>
                  <span
                    className={cn(
                      'px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border',
                      workspace.status_sk === 'active'
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                        : 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                    )}
                  >
                    {workspace.status_sk === 'active' ? 'SP Aktif & Terverifikasi' : safeRenderText(workspace.status_sk)}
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
                        tgl_mulai_sk: effectiveStartDate || '',
                        tgl_berakhir_sk: effectiveEndDate || '',
                        status_sk: workspace.status_sk,
                        alamat: workspace.koordinat_gps?.alamat || '',
                        lat: String(workspace.koordinat_gps?.lat ?? -6.7076),
                        lng: String(workspace.koordinat_gps?.lng ?? 108.5048),
                      });
                      setIsDirectEndManual(false);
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

          {/* SP Countdown & Legal Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <ShieldCheck size={13} className="text-emerald-500" />
                <span>Nomor SP</span>
              </div>
              <p className="text-xs font-bold text-[var(--text-main)] break-all">
                {safeRenderText(workspace.nomor_sk)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <Calendar size={13} className="text-sky-500" />
                <span>Masa Berlaku SP</span>
              </div>
              <p className="text-xs font-bold text-[var(--text-main)]">
                {toReadableDateString(effectiveStartDate)} –{' '}
                {toReadableDateString(effectiveEndDate)}
              </p>
              <p className="text-[10px] text-[var(--text-muted)]">
                Pedoman {workspace.tingkatan}: {pedoman.masaKhidmatLabel}
              </p>
              {resolvedDates.wasCorrectedToPedoman && (
                <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 flex items-start gap-1 pt-0.5 leading-snug">
                  <AlertTriangle size={11} className="shrink-0 mt-0.5" />
                  <span>
                    Data tersimpan masih {durationEval.actualMonthsApprox} bln; tampilan otomatis memakai pedoman baku {pedoman.masaKhidmatLabel}.
                  </span>
                </p>
              )}
              {!resolvedDates.wasCorrectedToPedoman && durationEval.isMismatch && (
                <p className="text-[10px] font-semibold text-amber-500 flex items-start gap-1 pt-0.5 leading-snug">
                  <AlertTriangle size={11} className="shrink-0 mt-0.5" />
                  <span>{durationEval.summaryLabel}</span>
                </p>
              )}
              {durationEval.isMismatch && (canPublishSk || capability.isDeveloperFullControl) && (
                <button
                  type="button"
                  disabled={syncingStatutory}
                  onClick={handleSyncStatutoryTenure}
                  className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={10} className={syncingStatutory ? 'animate-spin' : ''} />
                  <span>
                    {syncingStatutory
                      ? 'Menyinkronkan...'
                      : `Simpan Masa Khidmat ${pedoman.masaKhidmatLabel} ke DB`}
                  </span>
                </button>
              )}
              {workspace.sk_file_url && (isGlobalAdmin || canPublishSk || capability.isDeveloperFullControl) && (
                <button
                  type="button"
                  disabled={syncingDatesFromSp}
                  onClick={handleSyncDatesFromSp}
                  className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={10} className={syncingDatesFromSp ? 'animate-spin' : ''} />
                  <span>
                    {syncingDatesFromSp
                      ? 'Membaca file SP...'
                      : 'Sinkronkan Tanggal dari SP Asli'}
                  </span>
                </button>
              )}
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
                <span>Hitung Mundur SP</span>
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
              {countdown.status === 'active' && countdown.daysRemaining !== null && (
                <p className="text-[10px] text-[var(--text-muted)] leading-snug">
                  Sisa {countdown.daysRemaining} hari dari masa khidmat {pedoman.masaKhidmatLabel} (s.d.{' '}
                  {toReadableDateString(effectiveEndDate)}).
                </p>
              )}
              {countdown.status === 'expired' && (
                <p className="text-[10px] text-[var(--text-muted)] leading-snug">
                  Tanggal berakhir SP ({toReadableDateString(effectiveEndDate)}) sudah terlewati. Perbarui SP atau lakukan Reshuffle agar jendela edit Wakil Admin kembali aktif.
                </p>
              )}
              {countdown.status === 'expiring_soon' && (
                <p className="text-[10px] text-amber-500/90 leading-snug">
                  Mendekati akhir masa khidmat SP ({toReadableDateString(effectiveEndDate)}). Segera siapkan permusyawaratan &amp; SP baru.
                </p>
              )}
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
                <p className="text-[11px] text-[var(--text-muted)]">Pengesah SP Tingkatan</p>
                <p className="font-bold text-[var(--text-main)] mt-0.5">{pedoman.instansiPengesahSk}</p>
              </div>
            </div>
          </div>

          {/* Sinkronisasi Master PK & Kelengkapan Data (khusus Ruang Kerja PK) */}
          {workspace.tingkatan === 'PK' && (
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 space-y-3 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-black text-[var(--text-main)] flex items-center gap-1.5">
                    <Building2 size={14} className="text-teal-500 shrink-0" />
                    <span className="break-words">Koneksi Database Master PK &amp; Kelengkapan Data</span>
                  </p>
                  {loadingMasterPk ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Memeriksa keterhubungan dengan Master PK...
                    </p>
                  ) : matchedMasterPk ? (
                    <div className="space-y-1 min-w-0">
                      <p className="text-[11px] text-[var(--text-muted)] break-words leading-snug">
                        Terhubung ke Master PK:{' '}
                        <strong className="text-[var(--text-main)] break-words">
                          {matchedMasterPk.namaPK}
                        </strong>
                      </p>
                      <p className="text-[10px] font-mono text-[var(--text-muted)] break-all leading-snug bg-[var(--bg-card)]/70 border border-[var(--border-main)] rounded-lg px-2 py-1 inline-block max-w-full">
                        ID: {matchedMasterPk.pkId || matchedMasterPk.id}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Belum ditemukan entri Master PK yang terhubung ke komisariat ini.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(isGlobalAdmin || canPublishSk) && (
                    <button
                      type="button"
                      disabled={syncingMasterPk}
                      onClick={handleSyncMasterPkPair}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={syncingMasterPk ? 'animate-spin' : ''} />
                      <span>
                        {syncingMasterPk
                          ? 'Menyinkronkan...'
                          : matchedMasterPk
                            ? 'Sinkronkan Master PK ↔ Workspace'
                            : 'Daftarkan & Sinkronkan ke Master PK'}
                      </span>
                    </button>
                  )}
                  <Link
                    to={
                      matchedMasterPk
                        ? `/master-pk?search=${encodeURIComponent(matchedMasterPk.namaPK)}`
                        : `/master-pk?search=${encodeURIComponent(workspace.nama_lembaga)}`
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] hover:border-teal-500/40 text-[11px] font-bold text-[var(--text-main)]"
                  >
                    <span>Buka Master PK</span>
                    <ExternalLink size={12} />
                  </Link>
                </div>
              </div>

              {matchedMasterPk && pkCompleteness && (
                <div className="space-y-2 pt-1 border-t border-teal-500/20">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-muted)]">
                      Kelengkapan Gabungan Master PK &amp; Ruang Kerja
                    </span>
                    <span className="font-black text-teal-600 dark:text-teal-400 tabular-nums">
                      {pkCompleteness.score}% ({pkCompleteness.completedCount}/{pkCompleteness.totalCount}) · {pkCompleteness.statusLabel}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--bg-card)] overflow-hidden border border-[var(--border-main)]">
                    <div
                      className={cn(
                        'h-full transition-all duration-500',
                        pkCompleteness.statusLabel === 'Lengkap'
                          ? 'bg-emerald-500'
                          : pkCompleteness.statusLabel === 'Perlu Dilengkapi'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      )}
                      style={{ width: `${pkCompleteness.score}%` }}
                    />
                  </div>
                  {(pkCompleteness.missingMasterFields.length > 0 ||
                    pkCompleteness.missingWorkspaceFields.length > 0) && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      <strong className="text-[var(--text-main)]">Perlu dilengkapi: </strong>
                      {[
                        ...pkCompleteness.missingMasterFields,
                        ...pkCompleteness.missingWorkspaceFields,
                      ].join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* QR Verification Card */}
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 flex flex-col items-center justify-between text-center gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Building2 size={11} /> Verifikasi Legalitas SP
            </span>
            <h3 className="text-sm font-black text-[var(--text-main)]">
              QR Code SP Kepengurusan
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Pindai untuk verifikasi keabsahan nomor SP, masa khidmat, & status ruang kerja resmi.
            </p>
          </div>

          <div
            ref={qrWrapperRef}
            className="bg-white p-4 rounded-2xl border border-zinc-200 shadow-sm"
          >
            <QRCode value={verifyUrl} size={160} level="M" bgColor="#FFFFFF" fgColor="#09090b" />
          </div>

          <div className="w-full space-y-2">
            <p className="text-[11px] font-bold text-[var(--text-main)] break-all">
              {safeRenderText(workspace.nomor_sk)}
            </p>
            <p className="text-[10px] font-mono text-[var(--text-muted)] break-all line-clamp-1">
              ID: {workspace.id}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyVerify}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
              >
                {copiedQr ? <CheckCircle2 size={14} className="text-emerald-500" /> : <Copy size={14} />}
                <span>{copiedQr ? 'Disalin' : 'Salin Link'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadQrPng}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer"
              >
                <Download size={14} />
                <span>Unduh QR</span>
              </button>
            </div>
            <Link
              to={verifyPath}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
            >
              <ShieldCheck size={14} />
              <span>Lihat Surat SP &amp; Lampiran QR</span>
            </Link>

            {(canPublishSk || capability.isDeveloperFullControl) && (
              <div className="pt-1.5 border-t border-[var(--border-main)] space-y-1.5">
                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/50 text-[11px] font-semibold text-[var(--text-main)] cursor-pointer">
                  <Upload size={12} className="text-emerald-500" />
                  <span>
                    {uploadingSkFile
                      ? 'Mengunggah PDF SP...'
                      : workspace.sk_file_url
                        ? 'Perbarui File PDF SP Asli'
                        : 'Lampirkan File PDF SP Asli'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={uploadingSkFile}
                    onChange={handleAttachSkPdfFile}
                    className="hidden"
                  />
                </label>
                {(!workspace.sk_susunan_ringkas || workspace.sk_susunan_ringkas.length === 0) && (
                  <button
                    type="button"
                    disabled={uploadingSkFile}
                    onClick={handleSyncLampiranOnly}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-[11px] font-bold text-amber-600 dark:text-amber-400 cursor-pointer disabled:opacity-50"
                  >
                    <FileText size={12} />
                    <span>Sinkronkan Daftar Pengurus ke QR</span>
                  </button>
                )}
              </div>
            )}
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
                Edit Langsung Profil &amp; Legalitas SP (Developer)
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
                  onChange={(e) => {
                    const nextTingkatan = e.target.value as WorkspaceTingkatan;
                    setIsDirectEndManual(false);
                    setDirectForm((p) => ({
                      ...p,
                      tingkatan: nextTingkatan,
                      tgl_berakhir_sk: p.tgl_mulai_sk
                        ? computeDefaultSkEndDate(p.tgl_mulai_sk, nextTingkatan)
                        : p.tgl_berakhir_sk,
                    }));
                  }}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="PC">PC (2 Tahun)</option>
                  <option value="PAC">PAC (2 Tahun)</option>
                  <option value="PK">PK (1 Tahun)</option>
                  <option value="PR">PR (2 Tahun)</option>
                  <option value="PAR">PAR (1 Tahun)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Status SP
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
                  Wilayah / Zona Pembinaan (Referensi Peta)
                </label>
                <input
                  type="text"
                  value={directForm.zona_koorzon}
                  onChange={(e) => setDirectForm((p) => ({ ...p, zona_koorzon: e.target.value }))}
                  placeholder="Contoh: Zona 1"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
                <p className="text-[10px] text-[var(--text-muted)] mt-1">
                  Referensi wilayah pemetaan saja — terpisah dari struktur kepengurusan pimpinan.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
                  Nomor SP *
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
                  Tgl Mulai SP
                </label>
                <input
                  type="date"
                  value={directForm.tgl_mulai_sk}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setDirectForm((p) => ({
                      ...p,
                      tgl_mulai_sk: nextStart,
                      tgl_berakhir_sk:
                        !isDirectEndManual && nextStart
                          ? computeDefaultSkEndDate(nextStart, p.tingkatan)
                          : p.tgl_berakhir_sk,
                    }));
                  }}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="text-xs font-semibold text-[var(--text-muted)]">
                    Tgl Berakhir SP
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirectEndManual(false);
                      setDirectForm((p) => ({
                        ...p,
                        tgl_berakhir_sk: computeDefaultSkEndDate(
                          p.tgl_mulai_sk || new Date().toISOString().slice(0, 10),
                          p.tingkatan
                        ),
                      }));
                    }}
                    className="text-[10px] font-bold text-emerald-500 hover:underline cursor-pointer"
                  >
                    Terapkan {getMasaKhidmatYearsByTingkatan(directForm.tingkatan)} Thn ({directForm.tingkatan})
                  </button>
                </div>
                <input
                  type="date"
                  value={directForm.tgl_berakhir_sk}
                  onChange={(e) => {
                    setIsDirectEndManual(true);
                    setDirectForm((p) => ({ ...p, tgl_berakhir_sk: e.target.value }));
                  }}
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
              Anda akan menghapus Ruang Kerja <strong>{workspace.nama_lembaga}</strong> beserta seluruh daftar pengurus tertaut SP. Aksi ini tidak dapat dibatalkan.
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
                  Wilayah / Zona Pembinaan (Referensi Peta)
                </label>
                <input
                  type="text"
                  value={formState.zona_koorzon}
                  onChange={(e) => setFormState((p) => ({ ...p, zona_koorzon: e.target.value }))}
                  placeholder="Contoh: Zona 1"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
                <p className="text-[10px] text-[var(--text-muted)] mt-1">
                  Referensi wilayah pemetaan — tidak mengubah pengurus menjadi Koorzon.
                </p>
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
