import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Compass, Plus, Search, Calendar, MapPin, CheckCircle, Clock, 
  AlertCircle, Trash2, Edit2, Camera, Download, X, Eye, FileText,
  ExternalLink, Share2, Check, Building2, AlertTriangle
} from 'lucide-react';
import { collection, query, orderBy, addDoc, updateDoc, deleteDoc, doc, where, getDocs, limit, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { fetchFirestorePage, safeGetCountFromServer, DEFAULT_PAGE_SIZE } from '../utils/firestorePagination';
import { commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';
import { PaginationFooter } from '../components/PaginationFooter';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { syncQueue } from '../services/syncQueue';
import { addBrandedHeader } from '../utils/pdfUtils';
import { isAdminOrDeveloper, isPKOrAbove } from '../utils/rbac';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { authFetch } from '../utils/authFetch';
import { sendVisitasiNotification } from '../utils/adminNotificationService';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { MasterPK, pkService } from '../services/pkService';

export interface Visitasi {
  id: string;
  targetLembaga: string;
  zona: string;
  tanggalVisitasi: string;
  waktu: string;
  status: 'Terjadwal' | 'Selesai' | 'Tertunda';
  timVisitasi: string[];
  catatanKaderisasi?: string;
  catatanAdministrasi?: string;
  rekomendasi?: string;
  contactPhone?: string;
  dokumentasiUrl?: string;
  createdBy?: string;
  createdAt?: string;
}

export const getGoogleCalendarUrl = (v: Visitasi) => {
  const title = `Visitasi: ${v.targetLembaga}`;
  const details = `Supervisi & Kunjungan Lapangan PC IPNU IPPNU Kabupaten Cirebon\nSasaran: ${v.targetLembaga}\nZona: ${v.zona}\nTim: ${Array.isArray(v.timVisitasi) ? v.timVisitasi.join(', ') : v.timVisitasi}\nStatus: ${v.status}\nCatatan: ${v.rekomendasi || v.catatanKaderisasi || '-'}`;
  const location = `${v.targetLembaga}, Kabupaten Cirebon`;

  const dateStr = (v.tanggalVisitasi || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const timeClean = (v.waktu || '09:00').replace(':', '');
  const startIso = `${dateStr}T${timeClean}00`;
  const endHour = String(Math.min(23, Number((v.waktu || '09:00').split(':')[0]) + 2)).padStart(2, '0');
  const endMin = (v.waktu || '09:00').split(':')[1] || '00';
  const endIso = `${dateStr}T${endHour}${endMin}00`;

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${startIso}/${endIso}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(location)}`;
};

export const downloadIcsCalendar = (items: Visitasi[], filename = 'Jadwal_Visitasi_IPNU_IPPNU_Cirebon.ics') => {
  if (items.length === 0) return;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PC IPNU IPPNU Kab Cirebon//Caruban Core//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Jadwal Visitasi PC IPNU IPPNU Kab. Cirebon',
    'X-WR-TIMEZONE:Asia/Jakarta'
  ];

  items.forEach(v => {
    const dateStr = (v.tanggalVisitasi || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const timeClean = (v.waktu || '09:00').replace(':', '');
    const startIso = `${dateStr}T${timeClean}00`;
    const endHour = String(Math.min(23, Number((v.waktu || '09:00').split(':')[0]) + 2)).padStart(2, '0');
    const endMin = (v.waktu || '09:00').split(':')[1] || '00';
    const endIso = `${dateStr}T${endHour}${endMin}00`;
    const tim = Array.isArray(v.timVisitasi) ? v.timVisitasi.join(', ') : v.timVisitasi;

    lines.push(
      'BEGIN:VEVENT',
      `UID:visitasi-${v.id}-${dateStr}@carubancore.ipnucirebon.or.id`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `DTSTART:${startIso}`,
      `DTEND:${endIso}`,
      `SUMMARY:Visitasi: ${v.targetLembaga}`,
      `DESCRIPTION:Kunjungan PC IPNU IPPNU Kab Cirebon | Zona: ${v.zona} | Tim: ${tim}`,
      `LOCATION:${v.targetLembaga}, Kabupaten Cirebon`,
      'STATUS:CONFIRMED',
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const DataVisitasi: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, capability, recordWorkspaceAudit } = useWorkspace();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canEditVisitasi = canEditDatabase || (capability.isWorkspaceMode && capability.isKoorzon);
  const [visitasis, setVisitasis] = useState<Visitasi[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastVisitasiDoc, setLastVisitasiDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreVisitasis, setHasMoreVisitasis] = useState(false);
  const [loadingMoreVisitasis, setLoadingMoreVisitasis] = useState(false);
  const [totalVisitasiCount, setTotalVisitasiCount] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('Semua');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [pendingWaVisitasi, setPendingWaVisitasi] = useState<{
    targetLembaga: string;
    waUrl: string;
  } | null>(null);
  const [revitalisasiPks, setRevitalisasiPks] = useState<MasterPK[]>([]);
  const [radarStatusFilter, setRadarStatusFilter] = useState<
    'Semua' | 'Perlu Revitalisasi' | 'Masa Tenggang'
  >('Semua');
  const [radarPriorityFilter, setRadarPriorityFilter] = useState<
    'Semua' | 'Prioritas' | 'Non-Prioritas'
  >('Semua');

  const [formData, setFormData] = useState<{
    targetLembaga: string;
    zona: string;
    tanggalVisitasi: string;
    waktu: string;
    status: Visitasi['status'];
    timVisitasi: string;
    catatanKaderisasi: string;
    catatanAdministrasi: string;
    rekomendasi: string;
    contactPhone: string;
    dokumentasiUrl: string;
  }>({
    targetLembaga: '',
    zona: 'Zona 1',
    tanggalVisitasi: new Date().toISOString().slice(0, 10),
    waktu: '09:00',
    status: 'Terjadwal',
    timVisitasi: 'Departemen Organisasi, Departemen Kaderisasi',
    catatanKaderisasi: '',
    catatanAdministrasi: '',
    rekomendasi: '',
    contactPhone: '',
    dokumentasiUrl: ''
  });

  const buildVisitasiQuery = useCallback(() => {
    const useWorkspaceScopedQuery =
      !isPKOrAbove(role) && capability.isWorkspaceMode && Boolean(activeWorkspace?.id);
    return useWorkspaceScopedQuery && activeWorkspace
      ? query(
          collection(db, 'visitasis'),
          where('workspace_id', '==', activeWorkspace.id),
          orderBy('tanggalVisitasi', 'desc')
        )
      : query(collection(db, 'visitasis'), orderBy('tanggalVisitasi', 'desc'));
  }, [role, capability.isWorkspaceMode, activeWorkspace]);

  const loadVisitasisPage = useCallback(async (reset = false) => {
    if (!user) return;
    if (reset) {
      setLoading(true);
    } else {
      if (!lastVisitasiDoc || loadingMoreVisitasis) return;
      setLoadingMoreVisitasis(true);
    }

    try {
      const baseQuery = buildVisitasiQuery();
      const [page, total] = await Promise.all([
        fetchFirestorePage<Visitasi>(
          baseQuery,
          (d) => ({ id: d.id, ...d.data() } as Visitasi),
          {
            pageSize: DEFAULT_PAGE_SIZE,
            cursor: reset ? null : lastVisitasiDoc,
          }
        ),
        reset ? safeGetCountFromServer(baseQuery) : Promise.resolve(null),
      ]);

      setVisitasis((prev) => {
        if (reset) return page.items;
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of page.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setLastVisitasiDoc(page.lastDoc);
      setHasMoreVisitasis(page.hasMore);
      if (reset && total !== null) {
        setTotalVisitasiCount(total);
      }
    } catch (err) {
      console.error('Error fetching visitasis:', err);
      showToast('Gagal memuat data visitasi', 'error');
    } finally {
      setLoading(false);
      setLoadingMoreVisitasis(false);
    }
  }, [user, buildVisitasiQuery, lastVisitasiDoc, loadingMoreVisitasis, showToast]);

  useEffect(() => {
    if (!user) return;
    void loadVisitasisPage(true);

    const handleOnline = () => {
      setIsOffline(false);
      if (canEditVisitasi) {
        void processSyncQueue();
      }
    };
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial queue check
    void updatePendingCount();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user, role, canEditVisitasi, capability.isWorkspaceMode, activeWorkspace?.id]);

  useEffect(() => {
    if (!user || !isPKOrAbove(role)) return;
    let cancelled = false;
    getDocs(query(collection(db, 'master_pk'), limit(500)))
      .then((snap) => {
        if (cancelled) return;
        const priorityWeight = (priority?: string) =>
          priority === 'High' ? 0 : priority === 'Medium' ? 1 : 2;
        const statusWeight = (s: string) => (s === 'Perlu Revitalisasi' ? 0 : 1);

        const mapped = snap.docs
          .map((d) => pkService.mapDoc(d.id, d.data()))
          .filter((pk) => pk.statusAktif !== 'Aktif' || pk.status !== 'Aktif');

        mapped.sort((a, b) => {
          const sDiff = statusWeight(a.statusAktif) - statusWeight(b.statusAktif);
          if (sDiff !== 0) return sDiff;
          const pDiff = priorityWeight(a.priority) - priorityWeight(b.priority);
          if (pDiff !== 0) return pDiff;
          return a.namaPk.localeCompare(b.namaPk, 'id');
        });
        setRevitalisasiPks(mapped);
      })
      .catch((err) => console.warn('Radar revitalisasi PK notice:', err));
    return () => {
      cancelled = true;
    };
  }, [user, role]);

  const priorityKoorzonPks = useMemo(() => {
    return revitalisasiPks.filter((pk) => {
      if (
        !canEditDatabase &&
        capability.isWorkspaceMode &&
        capability.isKoorzon &&
        capability.assignedZona
      ) {
        return pk.zona.toLowerCase() === capability.assignedZona.toLowerCase();
      }
      return true;
    });
  }, [revitalisasiPks, canEditDatabase, capability.isWorkspaceMode, capability.isKoorzon, capability.assignedZona]);

  const filteredRadarPks = useMemo(() => {
    return priorityKoorzonPks.filter((pk) => {
      if (radarStatusFilter !== 'Semua' && pk.statusAktif !== radarStatusFilter) {
        return false;
      }
      if (radarPriorityFilter === 'Prioritas' && pk.priority !== 'High') {
        return false;
      }
      if (radarPriorityFilter === 'Non-Prioritas' && pk.priority === 'High') {
        return false;
      }
      return true;
    });
  }, [priorityKoorzonPks, radarStatusFilter, radarPriorityFilter]);

  const updatePendingCount = async () => {
    try {
      const queue = await syncQueue.getQueue();
      setPendingSyncCount(queue.filter(i => i.type === 'visitasi').length);
    } catch (err) {
      console.error('Error updating pending count:', err);
    }
  };

  const processSyncQueue = async () => {
    if (!canEditVisitasi) return;
    const queue = await syncQueue.getQueue();
    const visitasiQueue = queue.filter(item => item.type === 'visitasi');
    if (visitasiQueue.length === 0) return;

    showToast(`Sinkronisasi ${visitasiQueue.length} data tertunda...`, 'info');
    try {
      const syncedAt = new Date().toISOString();
      await commitBatchedWrites(
        db,
        visitasiQueue.map((item) => ({
          type: 'set' as const,
          ref: makeDocRef(db, 'visitasis'),
          data: {
            ...item.data,
            ...(capability.isWorkspaceMode && activeWorkspace ? { workspace_id: activeWorkspace.id } : {}),
            createdAt: new Date(item.timestamp).toISOString(),
            syncedAt,
          },
        }))
      );
      for (const item of visitasiQueue) {
        if (item.id !== undefined) {
          await syncQueue.removeFromQueue(item.id);
        }
      }
      await loadVisitasisPage(true);
      showToast('Sinkronisasi visitasi selesai', 'success');
    } catch (err) {
      console.error('Sync error:', err);
      showToast('Sebagian data visitasi gagal disinkronkan', 'error');
    } finally {
      await updatePendingCount();
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditVisitasi) {
      showToast('Akses ditolak: Hanya Admin/Developer atau Koorzon aktif yang dapat mengubah data visitasi.', 'error');
      return;
    }
    if (!formData.targetLembaga.trim()) {
      showToast('Target lembaga wajib diisi', 'error');
      return;
    }

    try {
      const payload: Record<string, any> = {
        ...formData,
        ...(capability.isWorkspaceMode && activeWorkspace ? { workspace_id: activeWorkspace.id } : {}),
        timVisitasi: formData.timVisitasi.split(',').map(s => s.trim()).filter(Boolean)
      };

      let visitasiId = editingId;
      if (editingId) {
        await updateDoc(doc(db, 'visitasis', visitasiId), {
          ...payload,
          updatedAt: new Date().toISOString()
        });
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'UPDATE_VISITASI',
            `Memperbarui jadwal/hasil visitasi "${formData.targetLembaga}" (${formData.zona})`,
            'visitasis',
            visitasiId
          );
        }
        const waRes = await sendVisitasiNotification({
          targetLembaga: formData.targetLembaga,
          tanggalVisitasi: formData.tanggalVisitasi,
          waktu: formData.waktu,
          zona: formData.zona,
          status: formData.status,
          timVisitasi: payload.timVisitasi,
          rekomendasi: formData.rekomendasi,
          contactPhone: formData.contactPhone,
          isUpdate: true,
          createdBy: user?.uid || 'system',
          senderName: userData?.displayName || user?.displayName || user?.email || 'Tim Visitasi PC',
          senderRole: capability.isWorkspaceMode ? 'KOORZON' : (role || 'PC'),
        });
        if (!waRes.whatsappSent && waRes.waUrl) {
          setPendingWaVisitasi({ targetLembaga: formData.targetLembaga, waUrl: waRes.waUrl });
        }
        showToast(
          waRes.whatsappSent
            ? 'Data visitasi diperbarui & notifikasi WhatsApp terkirim'
            : 'Data visitasi diperbarui & notifikasi tersimpan',
          'success'
        );
      } else {
        if (!navigator.onLine) {
          await syncQueue.addToQueue({
            ...payload,
            createdBy: user?.uid || 'system'
          }, 'visitasi');
          updatePendingCount();
          showToast('Mode Offline: Data disimpan di antrean sinkronisasi', 'info');
        } else {
          const docRef = await addDoc(collection(db, 'visitasis'), {
            ...payload,
            createdAt: new Date().toISOString(),
            createdBy: user?.uid || 'system'
          });
          visitasiId = docRef.id;
          if (capability.isWorkspaceMode && activeWorkspace) {
            await recordWorkspaceAudit(
              'CREATE_VISITASI',
              `Menambahkan jadwal/hasil visitasi roadshow "${formData.targetLembaga}" (${formData.zona})`,
              'visitasis',
              docRef.id
            );
          }
          const waRes = await sendVisitasiNotification({
            targetLembaga: formData.targetLembaga,
            tanggalVisitasi: formData.tanggalVisitasi,
            waktu: formData.waktu,
            zona: formData.zona,
            status: formData.status,
            timVisitasi: payload.timVisitasi,
            rekomendasi: formData.rekomendasi,
            contactPhone: formData.contactPhone,
            isUpdate: false,
            createdBy: user?.uid || 'system',
            senderName: userData?.displayName || user?.displayName || user?.email || 'Tim Visitasi PC',
            senderRole: capability.isWorkspaceMode ? 'KOORZON' : (role || 'PC'),
          });
          if (!waRes.whatsappSent && waRes.waUrl) {
            setPendingWaVisitasi({ targetLembaga: formData.targetLembaga, waUrl: waRes.waUrl });
          }
          showToast(
            waRes.whatsappSent
              ? 'Jadwal visitasi dibuat & notifikasi WhatsApp terkirim'
              : 'Jadwal visitasi baru berhasil dibuat & notifikasi dikirim',
            'success'
          );
        }
      }

      // Sync with Google Calendar
      if (user) {
        authFetch('/api/calendar/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid: user.uid,
            event: {
              title: `Visitasi: ${formData.targetLembaga}`,
              description: `Tim: ${formData.timVisitasi}. Zona: ${formData.zona}.`,
              date: `${formData.tanggalVisitasi}T${formData.waktu}:00`
            }
          })
        }).then(res => res.json()).then(data => {
          if (data.success) {
            showToast('Sinkronisasi Google Calendar berhasil', 'success');
          }
        }).catch(err => console.warn('Calendar sync error:', err));
      }

      setIsModalOpen(false);
      setEditingId(null);
      await loadVisitasisPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan: ' + err.message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus data visitasi.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    if (!deleteConfirmId) return;
    try {
      await deleteDoc(doc(db, 'visitasis', deleteConfirmId));
      showToast('Visitasi dihapus', 'success');
      setDeleteConfirmId(null);
      await loadVisitasisPage(true);
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };


  const handleExport = () => {
    const exportData = visitasis.map(v => ({
      'Lembaga / Komisariat': v.targetLembaga,
      'Zona': v.zona,
      'Tanggal': v.tanggalVisitasi,
      'Waktu': v.waktu,
      'Status': v.status,
      'Tim Delegasi': Array.isArray(v.timVisitasi) ? v.timVisitasi.join(', ') : v.timVisitasi,
      'Catatan': v.catatanKaderisasi || v.rekomendasi || '-'
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Visitasi');
    XLSX.writeFile(wb, `Data_Visitasi_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('File Excel visitasi diunduh', 'success');
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    const now = new Date();
    
    const startY = addBrandedHeader(doc, {
      title: 'DAFTAR KUNJUNGAN VISITASI CABANG',
      subtitle: 'PC IPNU Kabupaten Cirebon',
      date: now.toLocaleDateString('id-ID')
    });
    
    const tableData = visitasis.map(v => [
      v.targetLembaga,
      v.zona,
      v.tanggalVisitasi,
      v.status,
      Array.isArray((v as any).timVisitasi)
        ? (v as any).timVisitasi.join(', ')
        : (v.timVisitasi || '-'),
    ]);

    autoTable(doc, {
      startY: startY,
      head: [['Lembaga', 'Zona', 'Tanggal', 'Status', 'Tim Delegasi']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [5, 150, 105] },
      styles: { fontSize: 8 }
    });

    doc.save(`Data_Visitasi_${now.toISOString().slice(0, 10)}.pdf`);
    showToast('File PDF visitasi diunduh', 'success');
  };

  const filteredVisitasis = visitasis.filter(v => {
    const matchZone =
      canEditDatabase ||
      !capability.isWorkspaceMode ||
      !capability.isKoorzon ||
      !capability.assignedZona ||
      v.zona.toLowerCase() === capability.assignedZona.toLowerCase();
    const matchSearch = v.targetLembaga.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        v.zona.toLowerCase().includes(searchTerm.toLowerCase());
    const matchStatus = selectedStatus === 'Semua' || v.status === selectedStatus;
    return matchZone && matchSearch && matchStatus;
  });

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <Compass className="text-amber-400" />
            Data Visitasi &amp; Supervisi Cabang
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Jadwal &amp; laporan visitasi PAC dan PK.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <Download size={16} className="text-amber-400" />
            Excel
          </button>

          <button
            onClick={handleExportPDF}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <FileText size={16} className="text-amber-400" />
            PDF
          </button>

          <button
            onClick={() => setIsCalendarModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-blue-600/10 border border-blue-600/20 text-xs font-bold text-blue-400 hover:bg-blue-600/20 transition-all shadow-sm"
          >
            <Calendar size={16} />
            Hubungkan Kalender
          </button>

          {canEditVisitasi && (
            <button
              onClick={() => {
                setEditingId(null);
                setFormData({
                  targetLembaga: '',
                  zona: capability.assignedZona || 'Zona 1',
                  tanggalVisitasi: new Date().toISOString().slice(0, 10),
                  waktu: '09:00',
                  status: 'Terjadwal',
                  timVisitasi: 'Departemen Organisasi, Departemen Kaderisasi',
                  catatanKaderisasi: '',
                  catatanAdministrasi: '',
                  rekomendasi: '',
                  contactPhone: '',
                  dokumentasiUrl: ''
                });
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-lg shadow-amber-600/20 active:scale-95 transition-all"
            >
              <Plus size={16} /> Jadwalkan Visitasi
            </button>
          )}
        </div>
      </div>

      {pendingWaVisitasi && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-emerald-400">
            Pemberitahuan visitasi untuk <strong>{pendingWaVisitasi.targetLembaga}</strong> siap dikirim via WhatsApp.
          </p>
          <div className="flex items-center gap-2">
            <a
              href={pendingWaVisitasi.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Kirim via WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setPendingWaVisitasi(null)}
              className="p-1 text-zinc-400 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {!canEditDatabase && capability.isWorkspaceMode && capability.isKoorzon ? (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          <strong>Kokpit Koorzon ({capability.assignedZona || 'Zona Aktif'}):</strong> Anda dapat menginput dan memperbarui data Visitasi Roadshow khusus wilayah tugas Anda.
        </div>
      ) : !canEditDatabase ? (
        <ReadOnlyBanner role={role} moduleName="Data Visitasi & Supervisi" />
      ) : null}

      {/* Radar Visitasi PK Non-Aktif (Prioritas maupun Non-Prioritas) */}
      {priorityKoorzonPks.length > 0 && (
        <div className="bg-[var(--bg-card)] border border-rose-500/30 rounded-3xl p-4 sm:p-5 space-y-3 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h2 className="text-sm font-black text-[var(--text-main)]">
                  Daftar Radar Visitasi PK Non-Aktif ({priorityKoorzonPks.length})
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Semua komisariat selain status <strong>Aktif</strong> (Perlu Revitalisasi &amp; Masa Tenggang), baik berstatus prioritas maupun reguler, otomatis masuk daftar radar visitasi.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 border border-rose-500/25">
                {priorityKoorzonPks.filter((p) => p.statusAktif === 'Perlu Revitalisasi').length} Perlu Revitalisasi
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-500 border border-amber-500/25">
                {priorityKoorzonPks.filter((p) => p.statusAktif === 'Masa Tenggang').length} Masa Tenggang
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-teal-500/10 text-teal-500 border border-teal-500/25">
                {priorityKoorzonPks.filter((p) => p.priority === 'High').length} Prioritas
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]">
                {priorityKoorzonPks.filter((p) => p.priority !== 'High').length} Non-Prioritas
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={radarStatusFilter}
              onChange={(e) => setRadarStatusFilter(e.target.value as any)}
              aria-label="Filter Status Radar Visitasi"
              className="min-h-[36px] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-1 text-[11px] font-bold text-[var(--text-main)] focus:outline-none"
            >
              <option value="Semua">Semua Status Non-Aktif ({priorityKoorzonPks.length})</option>
              <option value="Perlu Revitalisasi">Perlu Revitalisasi</option>
              <option value="Masa Tenggang">Masa Tenggang</option>
            </select>

            <select
              value={radarPriorityFilter}
              onChange={(e) => setRadarPriorityFilter(e.target.value as any)}
              aria-label="Filter Prioritas Radar Visitasi"
              className="min-h-[36px] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-1 text-[11px] font-bold text-[var(--text-main)] focus:outline-none"
            >
              <option value="Semua">Semua Prioritas (Prioritas &amp; Reguler)</option>
              <option value="Prioritas">Khusus Prioritas</option>
              <option value="Non-Prioritas">Khusus Non-Prioritas / Reguler</option>
            </select>
          </div>

          {filteredRadarPks.length === 0 ? (
            <div className="p-4 rounded-2xl border border-dashed border-[var(--border-main)] text-center text-xs text-[var(--text-muted)]">
              Tidak ada komisariat non-aktif yang cocok dengan filter radar saat ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
              {filteredRadarPks.map((pk) => {
                const isCritical = pk.statusAktif === 'Perlu Revitalisasi';
                const isHighPriority = pk.priority === 'High';
                return (
                  <div
                    key={pk.id}
                    className={cn(
                      'p-3 rounded-2xl border bg-[var(--bg-app)] flex items-start justify-between gap-2.5',
                      isCritical ? 'border-rose-500/30' : 'border-amber-500/30'
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded text-[9px] font-black uppercase border',
                            isCritical
                              ? 'bg-rose-500/10 text-rose-500 border-rose-500/25'
                              : 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                          )}
                        >
                          {pk.statusAktif}
                        </span>
                        <span
                          className={cn(
                            'px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border',
                            isHighPriority
                              ? 'bg-teal-500/10 text-teal-500 border-teal-500/25'
                              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)]'
                          )}
                        >
                          {isHighPriority ? 'Prioritas' : 'Non-Prioritas'}
                        </span>
                        <span className="text-[10px] font-bold text-[var(--text-muted)]">
                          {pk.zona} · {pk.kecamatan || '-'}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[var(--text-main)] truncate" title={pk.namaPk}>
                        {pk.namaPk}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)] truncate">
                        Periode: {pk.periodeTerakhir || '-'} {pk.tanggalBerakhirTerakhir ? `(s.d. ${pk.tanggalBerakhirTerakhir})` : ''}
                      </p>
                    </div>
                    {canEditVisitasi && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setFormData({
                            targetLembaga: pk.namaPk,
                            zona: pk.zona || capability.assignedZona || 'Zona 1',
                            tanggalVisitasi: new Date().toISOString().slice(0, 10),
                            waktu: '09:00',
                            status: 'Terjadwal',
                            timVisitasi: 'Koorzon, Departemen Organisasi, Departemen Kaderisasi',
                            catatanKaderisasi: '',
                            catatanAdministrasi: '',
                            rekomendasi: `${isHighPriority ? 'Prioritas' : 'Agenda'} ${pk.statusAktif} (${pk.periodeTerakhir || 'SK belum diperpanjang'}) — Pendampingan Raker/RAK & Pengajuan SK baru.`,
                            contactPhone: pk.noHp || '',
                            dokumentasiUrl: '',
                          });
                          setIsModalOpen(true);
                        }}
                        className="shrink-0 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold transition-all active:scale-95"
                      >
                        Jadwalkan
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search and Filters */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari lembaga atau zona..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-amber-500/50"
          />
        </div>

        <div className="flex items-center gap-2">
          {['Semua', 'Terjadwal', 'Selesai', 'Tertunda'].map((st) => (
            <button
              key={st}
              onClick={() => setSelectedStatus(st)}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all",
                selectedStatus === st
                  ? "bg-amber-600 text-white"
                  : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
              )}
            >
              {st}
            </button>
          ))}
        </div>

        {pendingSyncCount > 0 && (
          <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 animate-pulse">
            <Clock size={14} />
            <span className="text-[10px] font-black uppercase tracking-widest">{pendingSyncCount} Data Menunggu Sinkronisasi</span>
          </div>
        )}
      </div>

      {/* Grid of Visitasis */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          <div className="col-span-full py-16 text-center text-xs text-[var(--text-muted)]">
            <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Memuat data visitasi...
          </div>
        ) : filteredVisitasis.length === 0 ? (
          <div className="col-span-full py-16 text-center text-xs text-[var(--text-muted)]">
            Tidak ada agenda visitasi yang ditemukan.
          </div>
        ) : (
          filteredVisitasis.map((item) => (
            <div
              key={item.id}
              className="bg-[var(--bg-card)] p-6 rounded-3xl border border-[var(--border-main)] hover:border-amber-500/30 transition-all shadow-md space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                    <Compass size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-main)] line-clamp-1">{item.targetLembaga}</h3>
                    <span className="text-[11px] text-[var(--text-muted)]">{item.zona}</span>
                  </div>
                </div>

                <span className={cn(
                  "px-2.5 py-1 rounded-xl text-[10px] font-bold uppercase",
                  item.status === 'Selesai' ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                  item.status === 'Terjadwal' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                  "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                )}>
                  {item.status}
                </span>
              </div>

              <div className="space-y-1.5 text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-main)]">
                <div className="flex items-center gap-2">
                  <Calendar size={13} className="text-amber-400" />
                  <span>{item.tanggalVisitasi} ({item.waktu} WIB)</span>
                </div>
                <div className="text-[11px] line-clamp-2">
                  <strong>Tim:</strong> {Array.isArray(item.timVisitasi) ? item.timVisitasi.join(', ') : item.timVisitasi}
                </div>
                {item.rekomendasi && (
                  <p className="text-[11px] text-amber-300/80 bg-amber-500/10 p-2 rounded-xl mt-2">
                    💡 {item.rekomendasi}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)] flex-wrap">
                <a
                  href={getGoogleCalendarUrl(item)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 text-xs font-bold flex items-center gap-1.5 transition-colors"
                  title="Buka & Tambahkan ke Google Calendar"
                >
                  <Calendar size={13} /> Kalender
                </a>
                {canEditVisitasi && (
                  <>
                    <button
                      onClick={() => {
                        setEditingId(item.id);
                        setFormData({
                          targetLembaga: item.targetLembaga,
                          zona: item.zona,
                          tanggalVisitasi: item.tanggalVisitasi,
                          waktu: item.waktu,
                          status: item.status,
                          timVisitasi: Array.isArray(item.timVisitasi) ? item.timVisitasi.join(', ') : item.timVisitasi,
                          catatanKaderisasi: item.catatanKaderisasi || '',
                          catatanAdministrasi: item.catatanAdministrasi || '',
                          rekomendasi: item.rekomendasi || '',
                          contactPhone: item.contactPhone || '',
                          dokumentasiUrl: item.dokumentasiUrl || ''
                        });
                        setIsModalOpen(true);
                      }}
                      className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-amber-400 text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5 transition-colors"
                    >
                      <Edit2 size={14} /> Edit
                    </button>
                    {canEditDatabase && (
                      <button
                        onClick={() => setDeleteConfirmId(item.id)}
                        className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-rose-400 text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 size={14} /> Hapus
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {!loading && visitasis.length > 0 && (
        <div className="rounded-3xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
          <PaginationFooter
            loadedCount={visitasis.length}
            totalCount={totalVisitasiCount}
            hasMore={hasMoreVisitasis}
            loadingMore={loadingMoreVisitasis}
            onLoadMore={() => void loadVisitasisPage(false)}
            entityLabel="data visitasi"
          />
        </div>
      )}

      {/* Modal Add / Edit */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <Compass size={18} className="text-amber-400" />
                  {editingId ? 'Edit Data Visitasi' : 'Jadwalkan Visitasi Baru'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Target Lembaga / PK / PAC</label>
                    <input
                      type="text"
                      required
                      value={formData.targetLembaga}
                      onChange={(e) => setFormData({ ...formData, targetLembaga: e.target.value })}
                      placeholder="Contoh: PK IPNU MAN 1 Cirebon"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tim Delegasi Cabang</label>
                    <input
                      type="text"
                      value={formData.timVisitasi}
                      onChange={(e) => setFormData({ ...formData, timVisitasi: e.target.value })}
                      placeholder="Pisahkan dengan koma"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal</label>
                    <input
                      type="date"
                      required
                      value={formData.tanggalVisitasi}
                      onChange={(e) => setFormData({ ...formData, tanggalVisitasi: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Waktu (WIB)</label>
                    <input
                      type="text"
                      value={formData.waktu}
                      onChange={(e) => setFormData({ ...formData, waktu: e.target.value })}
                      placeholder="09:00"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Zona</label>
                    <input
                      type="text"
                      value={formData.zona}
                      onChange={(e) => setFormData({ ...formData, zona: e.target.value })}
                      placeholder="Zona 1"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      <option value="Terjadwal">Terjadwal</option>
                      <option value="Selesai">Selesai</option>
                      <option value="Tertunda">Tertunda</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">No. WhatsApp Kontak PK/PAC (Opsional)</label>
                    <input
                      type="tel"
                      value={formData.contactPhone}
                      onChange={(e) => setFormData({ ...formData, contactPhone: e.target.value })}
                      placeholder="Contoh: 081234567890"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Catatan & Rekomendasi</label>
                    <textarea
                      rows={2}
                      value={formData.rekomendasi}
                      onChange={(e) => setFormData({ ...formData, rekomendasi: e.target.value })}
                      placeholder="Hasil supervisi dan tindak lanjut..."
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-md shadow-amber-600/20 active:scale-95 whitespace-nowrap shrink-0"
                  >
                    Simpan Visitasi
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal Integrasi Kalender */}
      <AnimatePresence>
        {isCalendarModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
            >
              <div className="px-4 py-3 border-b border-[var(--border-main)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20 shrink-0">
                    <Calendar size={18} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-main)]">Integrasi & Sinkronisasi Kalender</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">Hubungkan jadwal visitasi ke Google Calendar & HP</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsCalendarModalOpen(false)}
                  className="p-1.5 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 custom-scrollbar">
                {/* Opsi 1: Unduh Berkas iCalendar (.ics) */}
                <div className="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/20 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider text-blue-400">Unduh Format Kalender Universal (.ics)</h4>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Dapat dibuka dan disinkronkan langsung dengan Google Calendar, Apple Calendar, Microsoft Outlook, dan kalender bawaan Android.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      downloadIcsCalendar(visitasis);
                      showToast(`Berhasil mengunduh ${visitasis.length} jadwal visitasi (.ics)`, 'success');
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 active:scale-95"
                  >
                    <Download size={14} />
                    <span>Unduh Semua Jadwal Visitasi ({visitasis.length} Kegiatan)</span>
                  </button>
                </div>

                {/* Opsi 2: Buka Jadwal ke Google Calendar Web */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
                      Daftar Jadwal & Tambah ke Google Calendar
                    </h4>
                    <span className="text-[10px] text-[var(--text-muted)]">1-Klik ke Akun Google</span>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                    {visitasis.length === 0 ? (
                      <p className="text-center py-6 text-xs text-[var(--text-muted)]">Belum ada agenda visitasi tercatat.</p>
                    ) : (
                      visitasis.map((v) => (
                        <div 
                          key={v.id} 
                          className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-[var(--text-main)] truncate">{v.targetLembaga}</p>
                            <p className="text-[10px] text-[var(--text-muted)] flex items-center gap-2 mt-0.5">
                              <span>📅 {v.tanggalVisitasi}</span>
                              <span>⏰ {v.waktu} WIB</span>
                              <span className="text-amber-400">{v.zona}</span>
                            </p>
                          </div>
                          <a
                            href={getGoogleCalendarUrl(v)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 px-3 py-1.5 rounded-xl bg-blue-600/10 hover:bg-blue-600 text-blue-400 hover:text-white border border-blue-500/20 text-[11px] font-bold transition-all flex items-center gap-1.5"
                          >
                            <span>Google Calendar</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Petunjuk Penggunaan */}
                <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5 text-[11px] text-[var(--text-muted)]">
                  <p className="font-bold text-[var(--text-main)]">💡 Tips Sinkronisasi Otomatis:</p>
                  <p>1. Buka <strong>Google Calendar</strong> (calendar.google.com) di browser atau aplikasi HP.</p>
                  <p>2. Klik <em>Setelan (Gear)</em> &gt; <em>Impor & Ekspor</em> &gt; Pilih berkas <strong>.ics</strong> yang baru saja Anda unduh.</p>
                  <p>3. Seluruh agenda visitasi akan otomatis terdaftar dan mengingatkan pengurus 30 menit sebelum acara.</p>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Visitasi"
        message="Yakin ingin menghapus catatan visitasi ini?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
    </div>
  );
};

export default DataVisitasi;
