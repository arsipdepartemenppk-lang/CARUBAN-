import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Compass,
  Edit3,
  Lock,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { decryptData } from '../../utils/securityEncryption';
import { isAdminOrDeveloper, isPKOrAbove } from '../../utils/rbac';
import { logWorkspaceAudit, proposePendingUpdate } from '../../services/workspaceService';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import type { Workspace, WorkspaceCapability } from '../../types/workspace';

interface WorkspaceCoreCockpitProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
}

function decryptPimpinanDoc(raw: Record<string, any>, id: string): Record<string, any> {
  const item: Record<string, any> = { id, ...raw };
  if (raw._isEncrypted) {
    ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
      if (raw[f]) item[f] = decryptData(raw[f]);
    });
  }
  return item;
}

export const WorkspaceCoreCockpit: React.FC<WorkspaceCoreCockpitProps> = ({
  workspace,
  capability,
}) => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const isAuthorizedCockpit =
    isAdminOrDeveloper(role) || capability.isKoorzon || capability.canAccessKoorzonCockpit;

  const [pks, setPks] = useState<any[]>([]);
  const [pimpinans, setPimpinans] = useState<any[]>([]);
  const [visitasis, setVisitasis] = useState<any[]>([]);
  const [coreEvals, setCoreEvals] = useState<any[]>([]);

  const [isVisitasiModalOpen, setIsVisitasiModalOpen] = useState(false);
  const [savingVisitasi, setSavingVisitasi] = useState(false);
  const [visitasiForm, setVisitasiForm] = useState({
    targetLembaga: '',
    kecamatan: capability.coveredKecamatan[0] || '',
    tanggalVisitasi: new Date().toISOString().slice(0, 10),
    waktu: '09:00',
    status: 'Selesai',
    catatanKaderisasi: '',
    catatanAdministrasi: '',
    rekomendasi: '',
    dokumentasiUrl: '',
  });

  const [coachingEval, setCoachingEval] = useState<any | null>(null);
  const [coachingForm, setCoachingForm] = useState({
    catatanBimbingan: '',
    rencanaTindakLanjut: '',
    status: 'Dalam Bimbingan',
  });
  const [savingCoaching, setSavingCoaching] = useState(false);

  // Zone Pending Update proposal state
  const [proposeTargetPk, setProposeTargetPk] = useState<any | null>(null);
  const [proposeForm, setProposeForm] = useState({
    namaPK: '',
    alamat: '',
    kecamatan: '',
    jumlahAnggota: '0',
    reason: '',
  });
  const [submittingProposal, setSubmittingProposal] = useState(false);

  // Developer full-control states
  const [showAllWilayah, setShowAllWilayah] = useState(false);
  const [directEditPk, setDirectEditPk] = useState<any | null>(null);
  const [directPkForm, setDirectPkForm] = useState({
    namaPK: '',
    alamat: '',
    kecamatan: '',
    jumlahAnggota: '0',
  });
  const [savingDirectPk, setSavingDirectPk] = useState(false);
  const [editingVisitasiId, setEditingVisitasiId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<{
    collection: 'visitasis' | 'core_evaluations';
    id: string;
    label: string;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  useEffect(() => {
    if (!isAuthorizedCockpit) return;
    const useWorkspaceScopedQuery = !isPKOrAbove(role);
    const unsubPks = onSnapshot(
      query(collection(db, 'master_pk'), limit(500)),
      (snap) => {
        setPks(
          snap.docs.map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              ...raw,
              namaPK: raw.namaPk || raw.namaPK || '',
            };
          })
        );
      },
      (err) => {
        console.warn('WorkspaceCoreCockpit master_pk sync notice:', err?.message || err);
      }
    );
    const unsubPim = onSnapshot(
      query(collection(db, 'pimpinan'), limit(500)),
      (snap) => {
        setPimpinans(snap.docs.map((d) => decryptPimpinanDoc(d.data(), d.id)));
      },
      (err) => {
        console.warn('WorkspaceCoreCockpit pimpinan sync notice:', err?.message || err);
      }
    );
    const qVis = useWorkspaceScopedQuery
      ? query(collection(db, 'visitasis'), where('workspace_id', '==', workspace.id), limit(500))
      : query(collection(db, 'visitasis'), limit(500));
    const unsubVis = onSnapshot(qVis, (snap) => {
      setVisitasis(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, () => {});
    const qCore = useWorkspaceScopedQuery
      ? query(collection(db, 'core_evaluations'), where('workspace_id', '==', workspace.id), limit(500))
      : query(collection(db, 'core_evaluations'), limit(500));
    const unsubCore = onSnapshot(qCore, (snap) => {
      setCoreEvals(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, () => {});
    return () => {
      unsubPks();
      unsubPim();
      unsubVis();
      unsubCore();
    };
  }, [role, workspace.id, isAuthorizedCockpit]);

  const coveredSet = useMemo(() => {
    return new Set(capability.coveredKecamatan.map((k) => k.trim().toLowerCase()));
  }, [capability.coveredKecamatan]);

  const matchesZoneOrWorkspace = (item: { kecamatan?: string; zona?: string; namaPK?: string; entityName?: string; namaLembaga?: string }) => {
    if (capability.isDeveloperFullControl && showAllWilayah) {
      return true;
    }

    if (workspace.tingkatan === 'PK') {
      const target = workspace.nama_lembaga.toLowerCase();
      return (
        String(item.namaPK || '').toLowerCase().includes(target) ||
        String(item.entityName || '').toLowerCase().includes(target) ||
        target.includes(String(item.namaPK || item.entityName || '___').toLowerCase())
      );
    }

    if (capability.isKoorzon || workspace.tingkatan === 'PC' || workspace.tingkatan === 'PAC') {
      const kec = String(item.kecamatan || '').trim().toLowerCase();
      if (coveredSet.size > 0 && kec) {
        if (coveredSet.has(kec)) return true;
      }
      const zonaTarget = (capability.assignedZona || workspace.zona_koorzon || '').trim().toLowerCase();
      if (zonaTarget && String(item.zona || '').trim().toLowerCase() === zonaTarget) {
        return true;
      }
      if (coveredSet.size === 0 && !zonaTarget) return true;
      return false;
    }

    return true;
  };

  const filteredPks = useMemo(
    () => pks.filter(matchesZoneOrWorkspace),
    [pks, coveredSet, workspace, showAllWilayah, capability.isDeveloperFullControl]
  );
  const filteredPacs = useMemo(
    () =>
      pimpinans.filter((p) => {
        if (String(p.jenis || p.tingkatan || '').toUpperCase() !== 'PAC') return false;
        if (capability.isDeveloperFullControl && showAllWilayah) return true;
        if (coveredSet.size === 0) return true;
        return coveredSet.has(String(p.kecamatan || '').trim().toLowerCase());
      }),
    [pimpinans, coveredSet, showAllWilayah, capability.isDeveloperFullControl]
  );
  const filteredVisitasis = useMemo(() => {
    return visitasis.filter(
      (v) =>
        (capability.isDeveloperFullControl && showAllWilayah) ||
        v.workspace_id === workspace.id ||
        matchesZoneOrWorkspace({ kecamatan: v.kecamatan, zona: v.zona, namaPK: v.targetLembaga })
    );
  }, [visitasis, workspace.id, coveredSet, showAllWilayah, capability.isDeveloperFullControl]);
  const filteredCoreEvals = useMemo(
    () =>
      coreEvals.filter(
        (c) =>
          (capability.isDeveloperFullControl && showAllWilayah) ||
          c.workspace_id === workspace.id ||
          matchesZoneOrWorkspace({ kecamatan: c.kecamatan, zona: c.zona, entityName: c.entityName })
      ),
    [coreEvals, workspace.id, coveredSet, showAllWilayah, capability.isDeveloperFullControl]
  );

  const handleSaveVisitasi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!visitasiForm.targetLembaga.trim()) {
      showToast('Target lembaga visitasi wajib diisi.', 'error');
      return;
    }
    setSavingVisitasi(true);
    try {
      const now = new Date().toISOString();
      if (editingVisitasiId) {
        await updateDoc(doc(db, 'visitasis', editingVisitasiId), {
          targetLembaga: visitasiForm.targetLembaga.trim(),
          kecamatan: visitasiForm.kecamatan.trim(),
          tanggalVisitasi: visitasiForm.tanggalVisitasi,
          waktu: visitasiForm.waktu,
          status: visitasiForm.status,
          catatanKaderisasi: visitasiForm.catatanKaderisasi.trim(),
          catatanAdministrasi: visitasiForm.catatanAdministrasi.trim(),
          rekomendasi: visitasiForm.rekomendasi.trim(),
          dokumentasiUrl: visitasiForm.dokumentasiUrl.trim(),
          updatedAt: now,
        });
        await logWorkspaceAudit({
          workspaceId: workspace.id,
          workspaceName: workspace.nama_lembaga,
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Developer',
            actorEmail: user.email,
          },
          roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
          action: 'VISITASI_ROADSHOW_UPDATED',
          targetCollection: 'visitasis',
          targetId: editingVisitasiId,
          summary: `Memperbarui Data Visitasi Roadshow ke ${visitasiForm.targetLembaga}.`,
        });
        showToast('Data Visitasi Roadshow berhasil diperbarui.', 'success');
      } else {
        const docRef = await addDoc(collection(db, 'visitasis'), {
          workspace_id: workspace.id,
          targetLembaga: visitasiForm.targetLembaga.trim(),
          kecamatan: visitasiForm.kecamatan.trim(),
          zona: capability.assignedZona || workspace.zona_koorzon || 'Zona 1',
          tanggalVisitasi: visitasiForm.tanggalVisitasi,
          waktu: visitasiForm.waktu,
          status: visitasiForm.status,
          timVisitasi: [userData?.displayName || user.displayName || 'Tim Koorzon'],
          catatanKaderisasi: visitasiForm.catatanKaderisasi.trim(),
          catatanAdministrasi: visitasiForm.catatanAdministrasi.trim(),
          rekomendasi: visitasiForm.rekomendasi.trim(),
          dokumentasiUrl: visitasiForm.dokumentasiUrl.trim(),
          createdBy: user.uid,
          createdByName: userData?.displayName || user.displayName || user.email || 'Koorzon',
          createdAt: now,
        });

        await logWorkspaceAudit({
          workspaceId: workspace.id,
          workspaceName: workspace.nama_lembaga,
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Koorzon',
            actorEmail: user.email,
          },
          roleWorkspace: capability.roleWorkspace || 'BPH_BIDANG',
          action: 'VISITASI_ROADSHOW_CREATED',
          targetCollection: 'visitasis',
          targetId: docRef.id,
          summary: `Menginput Data Visitasi Roadshow ke ${visitasiForm.targetLembaga} (${capability.assignedZona || workspace.zona_koorzon}).`,
        });
        showToast('Data Visitasi Roadshow berhasil disimpan.', 'success');
      }
      setEditingVisitasiId(null);
      setIsVisitasiModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan data visitasi.', 'error');
    } finally {
      setSavingVisitasi(false);
    }
  };

  const handleSaveCoaching = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !coachingEval) return;
    setSavingCoaching(true);
    try {
      await updateDoc(doc(db, 'core_evaluations', coachingEval.id), {
        workspace_id: workspace.id,
        catatanBimbingan: coachingForm.catatanBimbingan.trim(),
        rencanaTindakLanjut: coachingForm.rencanaTindakLanjut.trim(),
        status: coachingForm.status,
        pembimbingName: userData?.displayName || user.displayName || 'Tim CORE / Koorzon',
        updatedAt: new Date().toISOString(),
      });
      await logWorkspaceAudit({
        workspaceId: workspace.id,
        workspaceName: workspace.nama_lembaga,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Koorzon',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'BPH_BIDANG',
        action: 'CORE_COACHING_RTL_UPDATED',
        targetCollection: 'core_evaluations',
        targetId: coachingEval.id,
        summary: `Mengisi Catatan Bimbingan & RTL CORE untuk ${coachingEval.entityName}.`,
      });
      showToast('Catatan Bimbingan & RTL Modul CORE disimpan.', 'success');
      setCoachingEval(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan catatan bimbingan.', 'error');
    } finally {
      setSavingCoaching(false);
    }
  };

  const handleProposePkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !proposeTargetPk) return;
    setSubmittingProposal(true);
    try {
      await proposePendingUpdate({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'BPH_BIDANG',
        target_collection: 'master_pk',
        target_doc_id: proposeTargetPk.id,
        action_type: 'update',
        old_data: {
          namaPk: proposeTargetPk.namaPk || proposeTargetPk.namaPK,
          alamat: proposeTargetPk.alamat,
          kecamatan: proposeTargetPk.kecamatan,
          jumlahAnggota: proposeTargetPk.jumlahAnggota || 0,
        },
        new_data: {
          namaPk: proposeForm.namaPK.trim(),
          alamat: proposeForm.alamat.trim(),
          kecamatan: proposeForm.kecamatan.trim(),
          jumlahAnggota: Number(proposeForm.jumlahAnggota) || 0,
        },
        reason: proposeForm.reason.trim() || `Pembaruan data PK wilayah ${capability.assignedZona}`,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Koorzon',
          actorEmail: user.email,
        },
      });
      showToast('Usulan pembaruan data wilayah dikirim ke antrean moderasi Admin Utama.', 'success');
      setProposeTargetPk(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengajukan pembaruan data wilayah.', 'error');
    } finally {
      setSubmittingProposal(false);
    }
  };

  const handleSaveDirectPk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !directEditPk) return;
    setSavingDirectPk(true);
    try {
      await updateDoc(doc(db, 'master_pk', directEditPk.id), {
        namaPk: directPkForm.namaPK.trim(),
        alamat: directPkForm.alamat.trim(),
        kecamatan: directPkForm.kecamatan.trim(),
        jumlahAnggota: Number(directPkForm.jumlahAnggota) || 0,
        updatedAt: new Date().toISOString(),
        updatedBy: user.uid,
      });
      await logWorkspaceAudit({
        workspaceId: workspace.id,
        workspaceName: workspace.nama_lembaga,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
        action: 'PK_DIRECT_UPDATED',
        targetCollection: 'master_pk',
        targetId: directEditPk.id,
        summary: `Memperbarui langsung Master PK "${directPkForm.namaPK.trim()}".`,
      });
      showToast('Data Master PK diperbarui langsung (Developer).', 'success');
      setDirectEditPk(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui Master PK.', 'error');
    } finally {
      setSavingDirectPk(false);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!user?.uid || !confirmDeleteItem) return;
    setDeletingItem(true);
    try {
      await deleteDoc(doc(db, confirmDeleteItem.collection, confirmDeleteItem.id));
      await logWorkspaceAudit({
        workspaceId: workspace.id,
        workspaceName: workspace.nama_lembaga,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Developer',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'DEVELOPER',
        action:
          confirmDeleteItem.collection === 'visitasis'
            ? 'VISITASI_ROADSHOW_DELETED'
            : 'CORE_EVALUATION_DELETED',
        targetCollection: confirmDeleteItem.collection,
        targetId: confirmDeleteItem.id,
        summary: `Menghapus data ${confirmDeleteItem.collection}: ${confirmDeleteItem.label}.`,
      });
      showToast('Data berhasil dihapus.', 'success');
      setConfirmDeleteItem(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus data.', 'error');
    } finally {
      setDeletingItem(false);
    }
  };

  if (!isAuthorizedCockpit) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-[var(--bg-card)] p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mx-auto text-amber-500">
          <Lock size={22} />
        </div>
        <h3 className="text-base font-black text-[var(--text-main)]">
          Kokpit Koorzon Terkunci
        </h3>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
          Menu Kokpit Koorzon &amp; Wilayah hanya dapat diakses secara khusus oleh Koordinator Zona (Koorzon) yang ditunjuk di SK kepengurusan, Admin Utama, atau Developer.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Koorzon / Zone Scope Banner */}
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Compass size={18} />
          </div>
          <div>
            <h3 className="text-sm font-black text-[var(--text-main)]">
              {capability.isKoorzon
                ? `Kokpit Koorzon & Tim CORE · ${safeRenderText(capability.assignedZona, workspace.zona_koorzon)}`
                : workspace.tingkatan === 'PK'
                  ? 'Rapor 5 Pilar CORE Pimpinan Komisariat'
                  : 'Kokpit CORE & Monitoring Database Wilayah'}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {capability.coveredKecamatan.length > 0
                ? `Cakupan Kecamatan: ${capability.coveredKecamatan.join(', ')}`
                : `Wilayah Ruang Kerja: ${safeRenderText(workspace.zona_koorzon, workspace.nama_lembaga)}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {capability.isDeveloperFullControl && (
            <button
              type="button"
              onClick={() => setShowAllWilayah((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer',
                showAllWilayah
                  ? 'bg-amber-600 text-white border-amber-500'
                  : 'bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border-main)]'
              )}
            >
              <ShieldCheck size={14} />
              <span>{showAllWilayah ? 'Filter: Semua Wilayah (Dev)' : 'Tampilkan Semua Wilayah'}</span>
            </button>
          )}
          {capability.canInputVisitasiOrCore && (
            <button
              type="button"
              onClick={() => {
                setEditingVisitasiId(null);
                setVisitasiForm({
                  targetLembaga: '',
                  kecamatan: capability.coveredKecamatan[0] || '',
                  tanggalVisitasi: new Date().toISOString().slice(0, 10),
                  waktu: '09:00',
                  status: 'Selesai',
                  catatanKaderisasi: '',
                  catatanAdministrasi: '',
                  rekomendasi: '',
                  dokumentasiUrl: '',
                });
                setIsVisitasiModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              <Plus size={14} />
              <span>Input Visitasi Roadshow</span>
            </button>
          )}
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Master PK di Wilayah</p>
          <p className="text-xl font-black text-[var(--text-main)] mt-0.5">{filteredPks.length}</p>
        </div>
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">PAC di Wilayah</p>
          <p className="text-xl font-black text-[var(--text-main)] mt-0.5">{filteredPacs.length}</p>
        </div>
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Visitasi Roadshow</p>
          <p className="text-xl font-black text-emerald-500 mt-0.5">{filteredVisitasis.length}</p>
        </div>
        <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Evaluasi 5 Pilar CORE</p>
          <p className="text-xl font-black text-sky-500 mt-0.5">{filteredCoreEvals.length}</p>
        </div>
      </div>

      {/* 5 Pilar CORE Cards */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-black text-[var(--text-main)] flex items-center gap-2">
            <Award size={16} className="text-emerald-500" />
            Rapor 5 Pilar, Grade, & Bimbingan CORE
          </h4>
        </div>

        {filteredCoreEvals.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-4">
            Belum ada laporan Evaluasi 5 Pilar CORE untuk wilayah ini.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredCoreEvals.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-black text-[var(--text-main)]">
                      {safeRenderText(ev.entityName)}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {safeRenderText(ev.kecamatan)} · Periode {safeRenderText(ev.period)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-xs font-black">
                      Grade {safeRenderText(ev.grade, '-')} ({Number(ev.finalScore || 0)})
                    </span>
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {safeRenderText(ev.status)}
                    </p>
                  </div>
                </div>

                {ev.catatanBimbingan && (
                  <p className="text-[11px] text-[var(--text-main)]">
                    <strong>Bimbingan:</strong> {safeRenderText(ev.catatanBimbingan)}
                  </p>
                )}
                {ev.rencanaTindakLanjut && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    <strong>RTL:</strong> {safeRenderText(ev.rencanaTindakLanjut)}
                  </p>
                )}

                {capability.canInputVisitasiOrCore && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCoachingEval(ev);
                        setCoachingForm({
                          catatanBimbingan: ev.catatanBimbingan || '',
                          rencanaTindakLanjut: ev.rencanaTindakLanjut || '',
                          status: ev.status || 'Dalam Bimbingan',
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold cursor-pointer"
                    >
                      <Activity size={12} />
                      <span>Isi Catatan Bimbingan & RTL</span>
                    </button>
                    {capability.isDeveloperFullControl && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteItem({
                            collection: 'core_evaluations',
                            id: ev.id,
                            label: ev.entityName || ev.id,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 text-[11px] font-bold cursor-pointer"
                      >
                        <Trash2 size={12} />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Master PK Wilayah & Proposal Update */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <h4 className="text-sm font-black text-[var(--text-main)] flex items-center gap-2">
          <MapPin size={16} className="text-sky-500" />
          Database Master PK Wilayah ({filteredPks.length})
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-main)] text-[10px] uppercase text-[var(--text-muted)]">
                <th className="py-2 pr-3">Nama Komisariat</th>
                <th className="py-2 pr-3">Kecamatan</th>
                <th className="py-2 pr-3">Status / Nilai CORE</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {filteredPks.slice(0, 30).map((pk) => (
                <tr key={pk.id}>
                  <td className="py-2.5 pr-3 font-bold text-[var(--text-main)]">
                    {safeRenderText(pk.namaPK)}
                  </td>
                  <td className="py-2.5 pr-3 text-[var(--text-muted)]">
                    {safeRenderText(pk.kecamatan)}
                  </td>
                  <td className="py-2.5 pr-3">
                    {pk.coreGrade ? `Grade ${safeRenderText(pk.coreGrade)} (${pk.coreScore || 0})` : safeRenderText(pk.statusSK || pk.kategori, 'Terdaftar')}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {capability.isDeveloperFullControl && (
                        <button
                          type="button"
                          onClick={() => {
                            setDirectEditPk(pk);
                            setDirectPkForm({
                              namaPK: pk.namaPK || '',
                              alamat: pk.alamat || '',
                              kecamatan: pk.kecamatan || '',
                              jumlahAnggota: String(pk.jumlahAnggota || 0),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-bold cursor-pointer"
                        >
                          <Edit3 size={11} />
                          <span>Edit Langsung (Dev)</span>
                        </button>
                      )}
                      {capability.canProposeDirectoryUpdate ? (
                        <button
                          type="button"
                          onClick={() => {
                            setProposeTargetPk(pk);
                            setProposeForm({
                              namaPK: pk.namaPK || '',
                              alamat: pk.alamat || '',
                              kecamatan: pk.kecamatan || '',
                              jumlahAnggota: String(pk.jumlahAnggota || 0),
                              reason: '',
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold cursor-pointer"
                        >
                          Ajukan Pembaruan
                        </button>
                      ) : (
                        !capability.isDeveloperFullControl && (
                          <span className="text-[10px] text-[var(--text-muted)]">Hanya Lihat</span>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Visitasi Roadshow History */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <h4 className="text-sm font-black text-[var(--text-main)]">
          Riwayat Visitasi Roadshow ({filteredVisitasis.length})
        </h4>
        {filteredVisitasis.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">Belum ada data visitasi di wilayah ini.</p>
        ) : (
          <div className="space-y-2">
            {filteredVisitasis.slice(0, 15).map((v) => (
              <div
                key={v.id}
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-bold text-[var(--text-main)]">{safeRenderText(v.targetLembaga)}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {toReadableDateString(v.tanggalVisitasi)} · Kec. {safeRenderText(v.kecamatan)} ·{' '}
                    {safeRenderText(v.rekomendasi, 'Tanpa catatan')}
                  </p>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-center">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 text-[10px] font-bold">
                    {safeRenderText(v.status)}
                  </span>
                  {capability.isDeveloperFullControl && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVisitasiId(v.id);
                          setVisitasiForm({
                            targetLembaga: v.targetLembaga || '',
                            kecamatan: v.kecamatan || '',
                            tanggalVisitasi: v.tanggalVisitasi || new Date().toISOString().slice(0, 10),
                            waktu: v.waktu || '09:00',
                            status: v.status || 'Selesai',
                            catatanKaderisasi: v.catatanKaderisasi || '',
                            catatanAdministrasi: v.catatanAdministrasi || '',
                            rekomendasi: v.rekomendasi || '',
                            dokumentasiUrl: v.dokumentasiUrl || '',
                          });
                          setIsVisitasiModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                        title="Edit visitasi"
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteItem({
                            collection: 'visitasis',
                            id: v.id,
                            label: v.targetLembaga || v.id,
                          })
                        }
                        className="p-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                        title="Hapus visitasi"
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Input Visitasi Roadshow */}
      {isVisitasiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveVisitasi}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                {editingVisitasiId ? 'Edit Data Visitasi Roadshow (Developer)' : 'Input Data Visitasi Roadshow'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsVisitasiModalOpen(false);
                  setEditingVisitasiId(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="Target Lembaga (misal: PAC Sumber / PK MA An-Nur)"
              value={visitasiForm.targetLembaga}
              onChange={(e) => setVisitasiForm((p) => ({ ...p, targetLembaga: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Kecamatan"
                value={visitasiForm.kecamatan}
                onChange={(e) => setVisitasiForm((p) => ({ ...p, kecamatan: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={visitasiForm.tanggalVisitasi}
                onChange={(e) => setVisitasiForm((p) => ({ ...p, tanggalVisitasi: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Catatan Kaderisasi & Administrasi..."
              value={visitasiForm.catatanKaderisasi}
              onChange={(e) => setVisitasiForm((p) => ({ ...p, catatanKaderisasi: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <textarea
              rows={2}
              placeholder="Rekomendasi Tindak Lanjut..."
              value={visitasiForm.rekomendasi}
              onChange={(e) => setVisitasiForm((p) => ({ ...p, rekomendasi: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsVisitasiModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingVisitasi}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                {savingVisitasi ? 'Menyimpan...' : 'Simpan Visitasi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: CORE Coaching & RTL */}
      {coachingEval && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCoaching}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Bimbingan & RTL CORE: {safeRenderText(coachingEval.entityName)}
              </h3>
              <button type="button" onClick={() => setCoachingEval(null)}>
                <X size={18} />
              </button>
            </div>
            <select
              value={coachingForm.status}
              onChange={(e) => setCoachingForm((p) => ({ ...p, status: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            >
              <option value="Dalam Bimbingan">Dalam Bimbingan</option>
              <option value="Terverifikasi">Terverifikasi</option>
              <option value="Diajukan">Diajukan</option>
            </select>
            <textarea
              rows={3}
              required
              placeholder="Catatan Bimbingan Koorzon / Tim CORE..."
              value={coachingForm.catatanBimbingan}
              onChange={(e) => setCoachingForm((p) => ({ ...p, catatanBimbingan: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <textarea
              rows={2}
              required
              placeholder="Rencana Tindak Lanjut (RTL)..."
              value={coachingForm.rencanaTindakLanjut}
              onChange={(e) => setCoachingForm((p) => ({ ...p, rencanaTindakLanjut: e.target.value }))}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCoachingEval(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingCoaching}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                <CheckCircle2 size={14} />
                <span>{savingCoaching ? 'Menyimpan...' : 'Simpan Bimbingan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Propose Zone PK Update */}
      {proposeTargetPk && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleProposePkUpdate}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Ajukan Pembaruan Data PK (Moderasi Admin)
              </h3>
              <button type="button" onClick={() => setProposeTargetPk(null)}>
                <X size={18} />
              </button>
            </div>
            <input
              type="text"
              required
              value={proposeForm.namaPK}
              onChange={(e) => setProposeForm((p) => ({ ...p, namaPK: e.target.value }))}
              placeholder="Nama Komisariat"
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={proposeForm.kecamatan}
              onChange={(e) => setProposeForm((p) => ({ ...p, kecamatan: e.target.value }))}
              placeholder="Kecamatan"
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <textarea
              rows={2}
              value={proposeForm.alamat}
              onChange={(e) => setProposeForm((p) => ({ ...p, alamat: e.target.value }))}
              placeholder="Alamat Sekolah / Pesantren"
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <input
              type="text"
              required
              value={proposeForm.reason}
              onChange={(e) => setProposeForm((p) => ({ ...p, reason: e.target.value }))}
              placeholder="Alasan pembaruan data wilayah..."
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProposeTargetPk(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingProposal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                <Send size={13} />
                <span>{submittingProposal ? 'Mengirim...' : 'Kirim Usulan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Direct PK Edit (Developer) */}
      {directEditPk && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDirectPk}
            className="w-full max-w-lg rounded-2xl border border-amber-500/30 bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Edit Langsung Master PK (Developer)
              </h3>
              <button type="button" onClick={() => setDirectEditPk(null)}>
                <X size={18} />
              </button>
            </div>
            <input
              type="text"
              required
              value={directPkForm.namaPK}
              onChange={(e) => setDirectPkForm((p) => ({ ...p, namaPK: e.target.value }))}
              placeholder="Nama Komisariat"
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={directPkForm.kecamatan}
                onChange={(e) => setDirectPkForm((p) => ({ ...p, kecamatan: e.target.value }))}
                placeholder="Kecamatan"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={0}
                value={directPkForm.jumlahAnggota}
                onChange={(e) => setDirectPkForm((p) => ({ ...p, jumlahAnggota: e.target.value }))}
                placeholder="Jumlah Anggota"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>
            <textarea
              rows={2}
              value={directPkForm.alamat}
              onChange={(e) => setDirectPkForm((p) => ({ ...p, alamat: e.target.value }))}
              placeholder="Alamat Sekolah / Pesantren"
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDirectEditPk(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingDirectPk}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {savingDirectPk ? 'Menyimpan...' : 'Simpan Langsung'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Konfirmasi Hapus Data (Developer) */}
      {confirmDeleteItem && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-rose-500">Hapus Data Wilayah?</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Data <span className="font-bold">{safeRenderText(confirmDeleteItem.label)}</span> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingItem}
                onClick={handleConfirmDeleteItem}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingItem ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
