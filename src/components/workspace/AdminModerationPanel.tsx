import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileDiff,
  FilePlus2,
  Link2,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Timestamp,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import {
  approvePendingUpdate,
  approveWorkspaceAndSetWindow,
  deleteWorkspaceWithMembers,
  getWorkspaceRoleLabel,
  logWorkspaceAudit,
  rejectPendingUpdate,
  rejectWorkspaceSK,
  updateMemberAccessWindow,
} from '../../services/workspaceService';
import { isAdminOrDeveloper } from '../../utils/rbac';
import {
  safeRenderText,
  toReadableDateString,
  toReadableDateTimeString,
} from '../../utils/timestampUtils';
import { normalizeNameLookupKey } from '../../utils/skParser';
import { toJSDate } from '../../utils/dateUtils';
import {
  computeDefaultSkEndDate,
  resolveEffectiveWorkspaceSkDates,
} from '../../utils/pedomanIpnuIppnu';
import {
  findActiveWorkspaceForInstitution,
  findDuplicateActiveWorkspaceGroups,
  findDuplicateWorkspaceForSp,
} from '../../utils/spWorkspaceUniqueness';
import { SkPublisherPanel } from './SkPublisherPanel';
import type {
  PendingUpdate,
  Workspace,
  WorkspaceAuditLog,
  WorkspaceMember,
} from '../../types/workspace';

interface BasicAdminUser {
  id: string;
  email?: string;
  displayName?: string;
  nomorIndukAnggota?: string;
  role?: string;
}

interface AdminModerationPanelProps {
  users: BasicAdminUser[];
}

export const AdminModerationPanel: React.FC<AdminModerationPanelProps> = ({ users }) => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const isGlobalAdmin = isAdminOrDeveloper(role);

  const [subTab, setSubTab] = useState<'publish' | 'sk' | 'updates' | 'audit'>('sk');
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [allMembers, setAllMembers] = useState<WorkspaceMember[]>([]);
  const [pendingUpdates, setPendingUpdates] = useState<PendingUpdate[]>([]);
  const [auditLogs, setAuditLogs] = useState<WorkspaceAuditLog[]>([]);

  const [windowDrafts, setWindowDrafts] = useState<
    Record<string, { from: string; until: string }>
  >({});
  const [linkDrafts, setLinkDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteWsId, setConfirmDeleteWsId] = useState<string | null>(null);

  useEffect(() => {
    const unsubWs = onSnapshot(
      query(collection(db, 'workspaces'), limit(200)),
      (snap) => {
        setWorkspaces(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Workspace)));
      },
      (err) => {
        console.warn('AdminModerationPanel workspaces notice:', err?.message || err);
      }
    );
    const unsubMem = onSnapshot(
      query(collection(db, 'workspace_members'), limit(1000)),
      (snap) => {
        setAllMembers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceMember)));
      },
      (err) => {
        console.warn('AdminModerationPanel workspace_members notice:', err?.message || err);
      }
    );
    const unsubPu = onSnapshot(
      query(collection(db, 'pending_updates'), orderBy('created_at', 'desc'), limit(200)),
      (snap) => {
        setPendingUpdates(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PendingUpdate)));
      },
      (err) => {
        console.warn('AdminModerationPanel pending_updates notice:', err?.message || err);
      }
    );
    const unsubAudit = onSnapshot(
      query(collection(db, 'audit_logs'), orderBy('created_at', 'desc'), limit(300)),
      (snap) => {
        setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceAuditLog)));
      },
      (err) => {
        console.warn('AdminModerationPanel audit_logs notice:', err?.message || err);
      }
    );

    return () => {
      unsubWs();
      unsubMem();
      unsubPu();
      unsubAudit();
    };
  }, []);

  const actor = useMemo(
    () => ({
      uid: user?.uid || 'admin',
      actorName: userData?.displayName || user?.displayName || user?.email || 'Admin Utama',
      actorEmail: user?.email || '',
    }),
    [user, userData]
  );

  const pendingUpdateCount = useMemo(
    () => pendingUpdates.filter((p) => p.status === 'pending').length,
    [pendingUpdates]
  );
  const pendingSkCount = useMemo(
    () => workspaces.filter((w) => w.status_sk === 'pending').length,
    [workspaces]
  );

  const duplicateActiveGroups = useMemo(
    () => findDuplicateActiveWorkspaceGroups(workspaces),
    [workspaces]
  );

  const duplicateMetaByWsId = useMemo(() => {
    const map = new Map<
      string,
      { isPrimary: boolean; primaryName: string; primarySp: string; groupSize: number }
    >();
    duplicateActiveGroups.forEach((group) => {
      const primary = group[0];
      group.forEach((ws, idx) => {
        map.set(ws.id, {
          isPrimary: idx === 0,
          primaryName: primary.nama_lembaga,
          primarySp: primary.nomor_sk,
          groupSize: group.length,
        });
      });
    });
    return map;
  }, [duplicateActiveGroups]);

  // Resolves any unlinked workspace_members seats matching users by NIA/email so Firestore O(1) `${wsId}_${uid}` works
  const syncMemberUidSlots = async (ws: Workspace, members: WorkspaceMember[], fromStr: string, untilStr: string) => {
    const batch = writeBatch(db);
    let migrated = 0;

    const fromDate = toJSDate(fromStr || ws.tgl_mulai_sk || Date.now());
    const untilDate = toJSDate(untilStr || ws.tgl_berakhir_sk || Date.now());
    untilDate.setHours(23, 59, 59, 999);

    members
      .filter((m) => m.is_active !== false)
      .forEach((m) => {
        let matchedUid = m.uid || '';
        if (!matchedUid) {
          const memberNameKey = normalizeNameLookupKey(m.nama || '');
          const matchedUser = users.find(
            (u) =>
              (m.nia && u.nomorIndukAnggota && u.nomorIndukAnggota.trim() === m.nia.trim()) ||
              (m.email && u.email && u.email.trim().toLowerCase() === m.email.trim().toLowerCase()) ||
              (memberNameKey && normalizeNameLookupKey(u.displayName || '') === memberNameKey)
          );
          if (matchedUser) matchedUid = matchedUser.id;
        }

        const expectedId = matchedUid ? `${ws.id}_${matchedUid}` : m.id;
        if (matchedUid && m.id !== expectedId) {
          batch.set(doc(db, 'workspace_members', expectedId), {
            ...m,
            id: expectedId,
            uid: matchedUid,
            access_valid_from: fromStr,
            access_valid_until: untilStr,
            access_valid_from_ts: Timestamp.fromDate(fromDate),
            access_valid_until_ts: Timestamp.fromDate(untilDate),
            updated_at: new Date().toISOString(),
          });
          batch.delete(doc(db, 'workspace_members', m.id));
          migrated += 1;
        }
      });

    if (migrated > 0) {
      await batch.commit();
    }
  };

  const handleApproveWorkspace = async (ws: Workspace) => {
    const duplicateActive = findDuplicateWorkspaceForSp({
      nomorSk: ws.nomor_sk,
      workspaces: workspaces.filter((item) => item.status_sk === 'active'),
      excludeWorkspaceId: ws.id,
    });
    if (duplicateActive) {
      showToast(
        `Tidak dapat menyetujui: Nomor SP "${ws.nomor_sk}" sudah aktif pada Ruang Kerja "${duplicateActive.nama_lembaga}". 1 SP hanya boleh memiliki 1 Ruang Kerja Kepengurusan.`,
        'error'
      );
      return;
    }

    const duplicateInstitution = findActiveWorkspaceForInstitution({
      banom: ws.banom,
      tingkatan: ws.tingkatan,
      nama_lembaga: ws.nama_lembaga,
      master_pk_id: ws.master_pk_id,
      workspaces: workspaces.filter((item) => item.status_sk === 'active'),
      excludeWorkspaceId: ws.id,
    });
    if (duplicateInstitution) {
      showToast(
        `Tidak dapat menyetujui: Lembaga "${duplicateInstitution.nama_lembaga}" sudah memiliki Ruang Kerja aktif (SP "${duplicateInstitution.nomor_sk}"). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama.`,
        'error'
      );
      return;
    }

    const wsMembers = allMembers.filter((m) => m.workspace_id === ws.id && m.is_active !== false);
    const todayIso = new Date().toISOString().slice(0, 10);
    const resolvedDates = resolveEffectiveWorkspaceSkDates({
      tglMulaiSk: ws.tgl_mulai_sk,
      tglBerakhirSk: ws.tgl_berakhir_sk,
      tingkatan: ws.tingkatan,
    });
    const startDefault = resolvedDates.tglMulaiSk || todayIso;
    const draft = windowDrafts[ws.id] || {
      from: startDefault,
      until: resolvedDates.effectiveEndDate || computeDefaultSkEndDate(startDefault, ws.tingkatan),
    };

    setBusyId(ws.id);
    try {
      await approveWorkspaceAndSetWindow({
        workspace: ws,
        members: wsMembers,
        accessValidFrom: draft.from,
        accessValidUntil: draft.until,
        actor,
      });
      await syncMemberUidSlots(ws, wsMembers, draft.from, draft.until);
      showToast(`SP Ruang Kerja ${ws.nama_lembaga} disetujui & diaktifkan.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyetujui SP Ruang Kerja.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectWorkspace = async (ws: Workspace) => {
    setBusyId(ws.id);
    try {
      await rejectWorkspaceSK({
        workspace: ws,
        reason: 'Dokumen SP belum sesuai ketentuan Admin Utama',
        actor,
      });
      showToast(`Pengajuan SP ${ws.nama_lembaga} ditolak.`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menolak SP.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDuplicateWorkspace = async (ws: Workspace) => {
    setBusyId(ws.id);
    try {
      await deleteWorkspaceWithMembers({
        workspace: ws,
        actor,
        roleWorkspace: role === 'developer' ? 'DEVELOPER' : 'ADMIN_UTAMA',
      });
      setConfirmDeleteWsId(null);
      showToast(`Ruang Kerja duplikat "${ws.nama_lembaga}" berhasil dihapus.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus Ruang Kerja duplikat.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateWakilWindow = async (ws: Workspace, member: WorkspaceMember) => {
    const draft = windowDrafts[member.id] || {
      from: member.access_valid_from || ws.tgl_mulai_sk,
      until: member.access_valid_until || ws.tgl_berakhir_sk,
    };
    setBusyId(member.id);
    try {
      await updateMemberAccessWindow({
        workspace: ws,
        member,
        accessValidFrom: draft.from,
        accessValidUntil: draft.until,
        actor,
      });
      showToast(`Masa akses ${member.nama} diperbarui.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui masa akses.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleBindMemberUid = async (ws: Workspace, member: WorkspaceMember) => {
    const chosenUid = linkDrafts[member.id];
    const targetUser = users.find((u) => u.id === chosenUid);
    if (!targetUser) {
      showToast('Pilih akun pengguna terlebih dahulu.', 'error');
      return;
    }

    setBusyId(member.id);
    try {
      const batch = writeBatch(db);
      const newDocId = `${ws.id}_${targetUser.id}`;
      const fromDate = toJSDate(member.access_valid_from || ws.tgl_mulai_sk || Date.now());
      const untilDate = toJSDate(member.access_valid_until || ws.tgl_berakhir_sk || Date.now());
      untilDate.setHours(23, 59, 59, 999);

      batch.set(doc(db, 'workspace_members', newDocId), {
        ...member,
        id: newDocId,
        uid: targetUser.id,
        email: targetUser.email || member.email || '',
        nia: member.nia || targetUser.nomorIndukAnggota || '',
        access_valid_from: member.access_valid_from || ws.tgl_mulai_sk,
        access_valid_until: member.access_valid_until || ws.tgl_berakhir_sk,
        access_valid_from_ts: Timestamp.fromDate(fromDate),
        access_valid_until_ts: Timestamp.fromDate(untilDate),
        updated_at: new Date().toISOString(),
      });
      if (member.id !== newDocId) {
        batch.delete(doc(db, 'workspace_members', member.id));
      }
      await batch.commit();

      await logWorkspaceAudit({
        workspaceId: ws.id,
        workspaceName: ws.nama_lembaga,
        actor,
        roleWorkspace: 'ADMIN_UTAMA',
        action: 'WORKSPACE_MEMBER_UID_LINKED',
        targetCollection: 'workspace_members',
        targetId: newDocId,
        summary: `Menautkan kursi ${member.jabatan} (${member.nama}) ke akun personal ${targetUser.displayName || targetUser.email}.`,
      });
      showToast(`Akun ${targetUser.email} tertaut ke kursi ${member.jabatan}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menautkan akun ke kursi SP.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleApprovePendingUpdate = async (pu: PendingUpdate) => {
    setBusyId(pu.id);
    try {
      await approvePendingUpdate({ update: pu, actor });
      showToast(`Pembaruan data ${pu.target_collection} disetujui & diterapkan.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyetujui usulan perubahan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectPendingUpdate = async (pu: PendingUpdate) => {
    setBusyId(pu.id);
    try {
      await rejectPendingUpdate({
        update: pu,
        reason: 'Ditolak oleh Admin Utama saat moderasi',
        actor,
      });
      showToast('Usulan pembaruan data ditolak.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menolak usulan perubahan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab('publish')}
          className={cn(
            'px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer',
            subTab === 'publish'
              ? 'bg-emerald-600 text-white'
              : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]'
          )}
        >
          <FilePlus2 size={14} />
          <span>Terbitkan &amp; Unggah SP</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('sk')}
          className={cn(
            'px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer',
            subTab === 'sk'
              ? 'bg-emerald-600 text-white'
              : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]'
          )}
        >
          <ShieldCheck size={14} />
          <span>Aktivasi SP &amp; Wakil Admin</span>
          {pendingSkCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">
              {pendingSkCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('updates')}
          className={cn(
            'px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer',
            subTab === 'updates'
              ? 'bg-emerald-600 text-white'
              : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]'
          )}
        >
          <FileDiff size={14} />
          <span>Antrean Moderasi Data Induk</span>
          {pendingUpdateCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">
              {pendingUpdateCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('audit')}
          className={cn(
            'px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer',
            subTab === 'audit'
              ? 'bg-emerald-600 text-white'
              : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]'
          )}
        >
          <Activity size={14} />
          <span>Audit Log Ruang Kerja ({auditLogs.length})</span>
        </button>
      </div>

      {/* Sub-panel 0: Exclusive Centralized SK Publisher */}
      {subTab === 'publish' && (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5">
          <SkPublisherPanel
            users={users}
            onPublished={() => setSubTab('sk')}
          />
        </div>
      )}

      {/* Sub-panel A: SK Approval & Wakil Admin Window */}
      {subTab === 'sk' && (
        <div className="space-y-4">
          {duplicateActiveGroups.length > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle size={18} className="shrink-0 text-amber-500 mt-0.5" />
              <div className="space-y-1">
                <p className="font-black text-sm">
                  Terdeteksi {duplicateActiveGroups.length} Lembaga Memiliki Ruang Kerja Duplikat Aktif
                </p>
                <p className="leading-relaxed">
                  Sistem membatasi 1 lembaga hanya memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama. Pertahankan kartu berlabel <strong>Utama</strong> dan hapus kartu berlabel <strong>Duplikat Lembaga</strong> agar data tetap tunggal dan rapi.
                </p>
              </div>
            </div>
          )}

          {workspaces.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
              Belum ada pengajuan atau data Ruang Kerja Pimpinan.
            </div>
          ) : (
            workspaces.map((ws) => {
              const members = allMembers.filter(
                (m) => m.workspace_id === ws.id && m.is_active !== false
              );
              const dupMeta = duplicateMetaByWsId.get(ws.id);
              const todayIso = new Date().toISOString().slice(0, 10);
              const resolvedDates = resolveEffectiveWorkspaceSkDates({
                tglMulaiSk: ws.tgl_mulai_sk,
                tglBerakhirSk: ws.tgl_berakhir_sk,
                tingkatan: ws.tingkatan,
              });
              const startDefault = resolvedDates.tglMulaiSk || todayIso;
              const effectiveEndDefault =
                resolvedDates.effectiveEndDate ||
                computeDefaultSkEndDate(startDefault, ws.tingkatan);
              const draft = windowDrafts[ws.id] || {
                from: startDefault,
                until: effectiveEndDefault,
              };
              const wakilAdmins = members.filter((m) => m.role_workspace === 'WAKIL_ADMIN');

              return (
                <div
                  key={ws.id}
                  className={cn(
                    'rounded-2xl border bg-[var(--bg-card)] p-5 space-y-4',
                    dupMeta && !dupMeta.isPrimary
                      ? 'border-amber-500/50'
                      : 'border-[var(--border-main)]'
                  )}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">
                          {ws.banom} · {ws.tingkatan}
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded text-[10px] font-bold uppercase',
                            ws.status_sk === 'active'
                              ? 'bg-emerald-500/10 text-emerald-500'
                              : ws.status_sk === 'pending'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-rose-500/15 text-rose-500'
                          )}
                        >
                          {safeRenderText(ws.status_sk)}
                        </span>
                        {dupMeta && (
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-bold uppercase',
                              dupMeta.isPrimary
                                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                            )}
                          >
                            {dupMeta.isPrimary ? 'Utama' : 'Duplikat Lembaga'}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-black text-[var(--text-main)]">
                        {safeRenderText(ws.nama_lembaga)}
                      </h4>
                      <p className="text-xs text-[var(--text-muted)]">
                        Nomor SP: <strong>{safeRenderText(ws.nomor_sk)}</strong> · Berlaku{' '}
                        {toReadableDateString(startDefault)} s.d.{' '}
                        {toReadableDateString(effectiveEndDefault)} · {members.length} Pengurus
                      </p>
                    </div>

                    {isGlobalAdmin && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {confirmDeleteWsId === ws.id ? (
                          <>
                            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                              {dupMeta && !dupMeta.isPrimary ? 'Hapus duplikat ini?' : 'Hapus ruang kerja ini?'}
                            </span>
                            <button
                              type="button"
                              disabled={busyId === ws.id}
                              onClick={() => handleDeleteDuplicateWorkspace(ws)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 size={13} /> {busyId === ws.id ? 'Menghapus...' : 'Ya, Hapus'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === ws.id}
                              onClick={() => setConfirmDeleteWsId(null)}
                              className="px-2.5 py-1.5 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWsId(ws.id)}
                            className={cn(
                              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors',
                              dupMeta && !dupMeta.isPrimary
                                ? 'border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300'
                                : 'border-[var(--border-main)] hover:border-rose-500/40 hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400'
                            )}
                          >
                            <Trash2 size={13} />{' '}
                            {dupMeta && !dupMeta.isPrimary ? 'Hapus Duplikat' : 'Hapus'}
                          </button>
                        )}
                      </div>
                    )}

                    {ws.status_sk === 'pending' && (
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label className="text-[10px] text-[var(--text-muted)] block">
                            Akses Dari
                          </label>
                          <input
                            type="date"
                            value={draft.from}
                            onChange={(e) =>
                              setWindowDrafts((p) => ({
                                ...p,
                                [ws.id]: { ...draft, from: e.target.value },
                              }))
                            }
                            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--text-muted)] block">
                            Akses Sampai
                          </label>
                          <input
                            type="date"
                            value={draft.until}
                            onChange={(e) =>
                              setWindowDrafts((p) => ({
                                ...p,
                                [ws.id]: { ...draft, until: e.target.value },
                              }))
                            }
                            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busyId === ws.id}
                          onClick={() => handleApproveWorkspace(ws)}
                          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 size={14} /> Setujui &amp; Aktifkan
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ws.id}
                          onClick={() => handleRejectWorkspace(ws)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-500/40 text-rose-500 text-xs font-bold cursor-pointer"
                        >
                          <XCircle size={14} /> Tolak
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Wakil Admin Access Window & Seat Linking */}
                  <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                      <Clock size={12} className="text-emerald-500" />
                      Kontrol Wakil Admin &amp; Tautan Akun Personal Pengurus SP
                    </p>
                    <div className="space-y-2">
                      {(wakilAdmins.length > 0 ? members : members).map((m) => {
                        const mDraft = windowDrafts[m.id] || {
                          from: m.access_valid_from || ws.tgl_mulai_sk,
                          until: m.access_valid_until || ws.tgl_berakhir_sk,
                        };
                        return (
                          <div
                            key={m.id}
                            className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold">
                                {safeRenderText(m.nama)}{' '}
                                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                                  ({safeRenderText(m.jabatan)})
                                </span>
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {getWorkspaceRoleLabel(m.role_workspace, m.is_koorzon)} · NIA:{' '}
                                {safeRenderText(m.nia, '-')} · UID:{' '}
                                <span className={m.uid ? 'text-emerald-500 font-semibold' : 'text-amber-500'}>
                                  {m.uid ? 'Tertaut' : 'Belum tertaut akun'}
                                </span>
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {!m.uid && (
                                <div className="flex items-center gap-1">
                                  <select
                                    value={linkDrafts[m.id] || ''}
                                    onChange={(e) =>
                                      setLinkDrafts((p) => ({ ...p, [m.id]: e.target.value }))
                                    }
                                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px] max-w-[180px]"
                                  >
                                    <option value="">-- Tautkan Akun --</option>
                                    {users.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.displayName || u.email} ({u.nomorIndukAnggota || 'No NIA'})
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busyId === m.id}
                                    onClick={() => handleBindMemberUid(ws, m)}
                                    className="px-2 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <Link2 size={11} /> Tautkan
                                  </button>
                                </div>
                              )}

                              {m.role_workspace === 'WAKIL_ADMIN' && (
                                <>
                                  <input
                                    type="date"
                                    value={mDraft.from}
                                    onChange={(e) =>
                                      setWindowDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...mDraft, from: e.target.value },
                                      }))
                                    }
                                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                                  />
                                  <input
                                    type="date"
                                    value={mDraft.until}
                                    onChange={(e) =>
                                      setWindowDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...mDraft, until: e.target.value },
                                      }))
                                    }
                                    className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyId === m.id}
                                    onClick={() => handleUpdateWakilWindow(ws, m)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Simpan Batas Waktu
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Sub-panel B: pending_updates Diff Moderation Queue */}
      {subTab === 'updates' && (
        <div className="space-y-3">
          {pendingUpdates.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
              Antrean moderasi perubahan data induk (`pending_updates`) saat ini kosong.
            </div>
          ) : (
            pendingUpdates.map((pu) => {
              const allKeys = Array.from(
                new Set([
                  ...Object.keys(pu.old_data || {}),
                  ...Object.keys(pu.new_data || {}),
                ])
              ).filter((k) => !k.startsWith('_'));

              return (
                <div
                  key={pu.id}
                  className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-500 font-bold uppercase">
                          {safeRenderText(pu.target_collection)}
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded font-bold uppercase',
                            pu.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-500'
                              : pu.status === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : 'bg-rose-500/15 text-rose-500'
                          )}
                        >
                          {safeRenderText(pu.status)}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {toReadableDateTimeString(pu.created_at)}
                        </span>
                      </div>
                      <p className="text-sm font-black text-[var(--text-main)]">
                        {safeRenderText(pu.workspace_name, pu.workspace_id)} · Dokumen{' '}
                        <span className="font-mono">{safeRenderText(pu.target_doc_id)}</span>
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Pengaju: <strong>{safeRenderText(pu.proposed_by_name, pu.proposed_by)}</strong> (
                        {safeRenderText(pu.proposed_by_role)}) — Alasan:{' '}
                        <em>{safeRenderText(pu.reason, '-')}</em>
                      </p>
                    </div>

                    {pu.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === pu.id}
                          onClick={() => handleApprovePendingUpdate(pu)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 size={14} /> Setujui &amp; Terapkan
                        </button>
                        <button
                          type="button"
                          disabled={busyId === pu.id}
                          onClick={() => handleRejectPendingUpdate(pu)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-500 text-xs font-bold cursor-pointer"
                        >
                          <XCircle size={14} /> Tolak
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Side-by-side Old Data vs New Data Comparison */}
                  <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 px-3">Field Data</th>
                          <th className="py-2 px-3">Data Lama (old_data)</th>
                          <th className="py-2 px-3">Usulan Baru (new_data)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-main)]">
                        {allKeys.map((key) => {
                          const oldVal = safeRenderText(pu.old_data?.[key], '-');
                          const newVal = safeRenderText(pu.new_data?.[key], '-');
                          const changed = oldVal !== newVal;
                          return (
                            <tr
                              key={key}
                              className={changed ? 'bg-amber-500/5' : undefined}
                            >
                              <td className="py-2 px-3 font-mono font-semibold text-[var(--text-muted)]">
                                {key}
                              </td>
                              <td className="py-2 px-3 text-[var(--text-muted)] break-all">
                                {oldVal}
                              </td>
                              <td
                                className={cn(
                                  'py-2 px-3 break-all',
                                  changed ? 'font-bold text-emerald-500' : 'text-[var(--text-main)]'
                                )}
                              >
                                {newVal}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Sub-panel C: Immutable Workspace Audit Logs */}
      {subTab === 'audit' && (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 px-3">Waktu</th>
                  <th className="py-2.5 px-3">Akun Pelaku (UID &amp; Nama)</th>
                  <th className="py-2.5 px-3">Ruang Kerja &amp; Peran</th>
                  <th className="py-2.5 px-3">Aksi &amp; Ringkasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {auditLogs.slice(0, 100).map((log) => (
                  <tr key={log.id || `${log.uid}_${log.created_at}`}>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-[var(--text-muted)]">
                      {toReadableDateTimeString(log.created_at)}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-[var(--text-main)]">
                        {safeRenderText(log.actor_name)}
                      </p>
                      <p className="text-[10px] font-mono text-[var(--text-muted)]">
                        uid: {safeRenderText(log.uid)}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-[var(--text-main)]">
                        {safeRenderText(log.workspace_name, log.workspace_id)}
                      </p>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 font-bold">
                        {safeRenderText(log.role_workspace)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="text-[10px] font-mono font-bold text-sky-500 block">
                        {safeRenderText(log.action)}
                      </span>
                      <span className="text-[var(--text-main)]">{safeRenderText(log.summary)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
