import React, { useState, useEffect, useCallback } from 'react';
import { 
  Calendar as CalendarIcon, Plus, Search, MapPin, Clock, 
  Trash2, Edit2, Users, CheckCircle, X, Share2, QrCode, 
  Bell, BellOff, ExternalLink, CalendarPlus, ClipboardList, Download, RefreshCw, Check,
  ArrowUp, ArrowDown, Copy, AlertTriangle, Navigation, Loader2,
  ShieldCheck, MessageCircle, Link2, Lock, FileSpreadsheet
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, query, orderBy, addDoc, updateDoc, deleteDoc, deleteField, doc, where, getDocs, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { fetchFirestorePage, safeGetCountFromServer, DEFAULT_PAGE_SIZE } from '../utils/firestorePagination';
import { commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';
import { PaginationFooter } from '../components/PaginationFooter';
import { useFirebase } from '../components/FirebaseProvider';
import { safeLocalStorage } from '../utils/safeStorage';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EventQRModal } from '../components/EventQRModal';
import {
  PageHeaderToolbar,
  PageHeaderDivider,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { toJSDate, formatDisplayDate } from '../utils/dateUtils';
import { broadcastAgendaNotification, isWithinQuietHours } from '../utils/adminNotificationService';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { isAdminOrDeveloper, canCreateAgenda, getAllowedOrgTiers, getDefaultOrgTier, type OrgTier } from '../utils/rbac';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { authFetch } from '../utils/authFetch';
import { copyToClipboard } from '../utils/clipboardUtils';
import MapPicker from '../components/MapPicker';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  extractKecamatanFromText,
  geocodeAddress,
  isValidLatLng,
} from '../utils/coordinateSync';
import { PRESET_VENUES, clampRadiusMeters, hasValidVenueCoords } from '../utils/geoUtils';
import { buildAgendaShareData } from '../utils/agendaShareUtils';
import { getAgendaScheduleStatus, isAgendaExpired } from '../utils/agendaScheduleUtils';
import { hasDetailedAddressTokens } from '../utils/geocodeHelpers';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { TorBuilderSection, type ImportableProgramTorOption } from '../components/TorBuilderSection';
import { TorPreviewModal, type TorPreviewTarget } from '../components/TorPreviewModal';
import { createEmptyTor, hasTorContent, sanitizeTorPayload } from '../utils/torTemplates';
import type { ActivityTor } from '../types/workspace';

export interface AgendaItem {
  id: string;
  title: string;
  category: 'Kaderisasi' | 'Rapat' | 'PHBI' | 'Konferensi' | 'Umum';
  tingkat?: OrgTier;
  date: string;
  time: string; // Keep for legacy/compat
  startTime?: string;
  endTime?: string;
  location: string;
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  enforceLocation?: boolean;
  enforceTime?: boolean;
  description?: string;
  organizer: string;
  targetParticipants?: string;
  status: 'Akan Datang' | 'Berlangsung' | 'Selesai';
  tor?: ActivityTor;
  workspace_id?: string;
  unit_bidang?: string;
  createdAt?: string;
  createdBy?: string;
}

export const createGoogleCalendarUrl = (item: AgendaItem) => {
  const title = encodeURIComponent(item.title);
  const details = encodeURIComponent(
    `${item.description || 'Agenda Resmi IPNU-IPPNU'}\n\nKategori: ${item.category}\nPenyelenggara: ${item.organizer}\nLokasi: ${item.location}\nPresensi: ${window.location.origin}/presensi/public/${item.id}`
  );
  const loc = encodeURIComponent(item.location);

  const dateClean = (item.date || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const startParts = (item.startTime || item.time?.split(' - ')[0] || '08:00').replace(':', '').trim();
  const endParts = (item.endTime || item.time?.split(' - ')[1] || '10:00').replace(':', '').trim();

  const startStr = `${dateClean}T${startParts.padEnd(4, '0')}00`;
  const endStr = `${dateClean}T${endParts.padEnd(4, '0')}00`;

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startStr}/${endStr}&details=${details}&location=${loc}`;
};

export const downloadCalendarIcs = (items: AgendaItem[], filename = 'agenda_ipnu_ippnu.ics') => {
  if (items.length === 0) return;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Caruban CORE//IPNU IPPNU Kabupaten Cirebon//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];

  items.forEach((item, index) => {
    const dateClean = (item.date || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const startParts = (item.startTime || item.time?.split(' - ')[0] || '08:00').replace(':', '').trim();
    const endParts = (item.endTime || item.time?.split(' - ')[1] || '10:00').replace(':', '').trim();
    const startStr = `${dateClean}T${startParts.padEnd(4, '0')}00`;
    const endStr = `${dateClean}T${endParts.padEnd(4, '0')}00`;
    const uid = `${item.id || index}-${Date.now()}@carubancore.or.id`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`);
    lines.push(`DTSTART:${startStr}`);
    lines.push(`DTEND:${endStr}`);
    lines.push(`SUMMARY:${item.title.replace(/\n/g, ' ')}`);
    lines.push(`DESCRIPTION:${(item.description || 'Agenda Resmi IPNU-IPPNU').replace(/\n/g, '\\n')}`);
    lines.push(`LOCATION:${item.location.replace(/\n/g, ' ')}`);
    lines.push(`STATUS:CONFIRMED`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const link = document.createElement('a');
  link.href = window.URL.createObjectURL(blob);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const Agenda: React.FC = () => {
  const { user, role, userData } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, capability, recordWorkspaceAudit } = useWorkspace();
  const workspaceTier: OrgTier | null = activeWorkspace
    ? (activeWorkspace.tingkatan === 'PAR' ? 'PR' : activeWorkspace.tingkatan)
    : null;
  const canEditDatabase = isAdminOrDeveloper(role);
  const canCreateAgendaData = canCreateAgenda(role) || capability.canCreateAgendaOrProgram;
  const allowedTiers = !canEditDatabase && capability.isWorkspaceMode && workspaceTier
    ? [workspaceTier]
    : getAllowedOrgTiers(role);
  const defaultTier = workspaceTier || getDefaultOrgTier(role);
  const selectableTiers: OrgTier[] = canEditDatabase
    ? ['PC', 'PAC', 'PK', 'PR']
    : capability.isWorkspaceMode && workspaceTier
      ? [workspaceTier]
      : allowedTiers.length > 0
        ? allowedTiers
        : ['PR'];
  const [agendas, setAgendas] = useState<AgendaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastAgendaDoc, setLastAgendaDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreAgendas, setHasMoreAgendas] = useState(false);
  const [loadingMoreAgendas, setLoadingMoreAgendas] = useState(false);
  const [totalAgendaCount, setTotalAgendaCount] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [reminders, setReminders] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(safeLocalStorage.getItem('agenda_reminders') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [selectedQRItem, setSelectedQRItem] = useState<AgendaItem | null>(null);
  const [linkedNotulensiByAgenda, setLinkedNotulensiByAgenda] = useState<
    Record<string, { id: string; attendeeCount: number; status: string }>
  >({});
  const [importablePrograms, setImportablePrograms] = useState<ImportableProgramTorOption[]>([]);
  const [previewTorTarget, setPreviewTorTarget] = useState<TorPreviewTarget | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const handleOpenQR = (item: AgendaItem) => {
    const schedule = getAgendaScheduleStatus(item, new Date(nowMs));
    if (schedule.isExpired) {
      showToast(
        schedule.lockReason || 'Agenda sudah melewati jadwal sehingga otomatis tidak dapat dibuka untuk presensi.',
        'error'
      );
      return;
    }
    setSelectedQRItem(item);
  };

  useEffect(() => {
    safeLocalStorage.setItem('agenda_reminders', JSON.stringify(reminders));
    
    // Simple scheduling for active reminders if they are within today's range
    const timers: any[] = [];
    reminders.forEach(id => {
      const agenda = agendas.find(a => a.id === id);
      if (!agenda) return;

      const eventTime = new Date(`${agenda.date}T${agenda.startTime || '00:00'}:00`).getTime();
      const remindTime = eventTime - (30 * 60 * 1000); // 30 minutes before
      const now = Date.now();

      if (remindTime > now) {
        const timeout = setTimeout(() => {
          if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            !isWithinQuietHours(userData?.notificationPreferences)
          ) {
            new Notification(`Pengingat Agenda: ${agenda.title}`, {
              body: `Kegiatan akan dimulai dalam 30 menit di ${agenda.location}.`,
              icon: '/icon.png'
            });
          }
        }, remindTime - now);
        timers.push(timeout);
      }
    });

    return () => timers.forEach(clearTimeout);
  }, [reminders, agendas, userData?.notificationPreferences]);

  const toggleReminder = async (id: string) => {
    if (typeof Notification === 'undefined') {
      showToast('Notifikasi browser tidak didukung pada perangkat ini', 'info');
      return;
    }
    if (Notification.permission !== 'granted') {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          showToast('Izin notifikasi ditolak', 'error');
          return;
        }
      } catch {
        showToast('Gagal meminta izin notifikasi', 'error');
        return;
      }
    }

    setReminders(prev => {
      const isReminded = prev.includes(id);
      if (isReminded) {
        showToast('Pengingat dihapus', 'info');
        return prev.filter(r => r !== id);
      } else {
        showToast('Pengingat 30 menit sebelum acara aktif', 'success');
        return [...prev, id];
      }
    });
  };

  const [shareAgendaTarget, setShareAgendaTarget] = useState<AgendaItem | null>(null);
  const [shareCopiedKey, setShareCopiedKey] = useState<string | null>(null);

  const handleShare = (item: AgendaItem) => {
    setShareCopiedKey(null);
    setShareAgendaTarget(item);
  };

  const handleNativeShare = async (item: AgendaItem) => {
    const sharePayload = buildAgendaShareData(item);
    if (navigator.share) {
      try {
        await navigator.share({
          title: sharePayload.title,
          text: sharePayload.shareText,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    const ok = await copyToClipboard(sharePayload.shareText);
    if (ok) {
      setShareCopiedKey('full');
      showToast('Ringkasan agenda, peta & link presensi disalin ke clipboard', 'success');
      setTimeout(() => setShareCopiedKey(null), 2000);
    } else {
      showToast('Gagal menyalin ringkasan agenda', 'error');
    }
  };

  const handleCopyShareItem = async (key: string, value: string, successMessage: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setShareCopiedKey(key);
      showToast(successMessage, 'success');
      setTimeout(() => setShareCopiedKey(null), 2000);
    } else {
      showToast('Gagal menyalin ke clipboard', 'error');
    }
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showVenueMap, setShowVenueMap] = useState(true);
  const [isGeocodingVenue, setIsGeocodingVenue] = useState(false);
  const [showAIVenueMap, setShowAIVenueMap] = useState(false);
  const [isGeocodingAIVenue, setIsGeocodingAIVenue] = useState(false);

  const [formData, setFormData] = useState<{
    title: string;
    category: AgendaItem['category'];
    tingkat: OrgTier;
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    enforceLocation: boolean;
    enforceTime: boolean;
    description: string;
    organizer: string;
    targetParticipants: string;
    status: AgendaItem['status'];
    tor: ActivityTor;
  }>({
    title: '',
    category: 'Rapat',
    tingkat: defaultTier,
    date: new Date().toISOString().slice(0, 10),
    startTime: '19:30',
    endTime: '22:00',
    location: PRESET_VENUES[0].name,
    latitude: PRESET_VENUES[0].lat,
    longitude: PRESET_VENUES[0].lng,
    radiusMeters: 100,
    enforceLocation: true,
    enforceTime: true,
    description: '',
    organizer: `${defaultTier} IPNU Kab. Cirebon`,
    targetParticipants: 'Pengurus Harian & Lembaga',
    status: 'Akan Datang',
    tor: createEmptyTor(),
  });

  useEffect(() => {
    if (capability.isWorkspaceMode && workspaceTier && activeWorkspace) {
      setFormData(prev =>
        prev.tingkat === workspaceTier && prev.organizer === activeWorkspace.nama_lembaga
          ? prev
          : { ...prev, tingkat: workspaceTier, organizer: activeWorkspace.nama_lembaga }
      );
      setAiForm(prev =>
        prev.tingkat === workspaceTier
          ? prev
          : { ...prev, tingkat: workspaceTier }
      );
      return;
    }
    if (!canEditDatabase && allowedTiers.length > 0) {
      setFormData(prev =>
        allowedTiers.includes(prev.tingkat)
          ? prev
          : { ...prev, tingkat: defaultTier, organizer: `${defaultTier} IPNU Kab. Cirebon` }
      );
      setAiForm(prev =>
        allowedTiers.includes(prev.tingkat as OrgTier)
          ? prev
          : { ...prev, tingkat: defaultTier }
      );
    }
  }, [role, defaultTier, canEditDatabase, capability.isWorkspaceMode, workspaceTier, activeWorkspace]);

  const loadAgendasPage = useCallback(async (reset = false) => {
    if (!user) return;
    if (reset) {
      setLoading(true);
    } else {
      if (!lastAgendaDoc || loadingMoreAgendas) return;
      setLoadingMoreAgendas(true);
    }

    try {
      const baseQuery = query(collection(db, 'agendas'), orderBy('date', 'asc'));
      const [page, total] = await Promise.all([
        fetchFirestorePage<AgendaItem>(
          baseQuery,
          (d) => ({ id: d.id, ...d.data() } as AgendaItem),
          {
            pageSize: DEFAULT_PAGE_SIZE,
            cursor: reset ? null : lastAgendaDoc,
          }
        ),
        reset ? safeGetCountFromServer(baseQuery) : Promise.resolve(null),
      ]);

      setAgendas((prev) => {
        if (reset) return page.items;
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of page.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setLastAgendaDoc(page.lastDoc);
      setHasMoreAgendas(page.hasMore);
      if (reset && total !== null) {
        setTotalAgendaCount(total);
      }
    } catch (err) {
      console.error('Error fetching agendas:', err);
      showToast('Gagal memuat agenda', 'error');
    } finally {
      setLoading(false);
      setLoadingMoreAgendas(false);
    }
  }, [user, lastAgendaDoc, loadingMoreAgendas, showToast]);

  useEffect(() => {
    if (!user) return;
    void loadAgendasPage(true);
  }, [user]);

  useEffect(() => {
    if (!user?.uid || !activeWorkspace?.id) {
      setLinkedNotulensiByAgenda({});
      return;
    }
    const q = query(
      collection(db, 'workspace_notulensi'),
      where('workspace_id', '==', activeWorkspace.id),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, { id: string; attendeeCount: number; status: string }> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as any;
          if (!data.linked_agenda_id) return;
          map[data.linked_agenda_id] = {
            id: d.id,
            attendeeCount: Array.isArray(data.peserta_hadir) ? data.peserta_hadir.length : 0,
            status: data.status || 'Draft',
          };
        });
        setLinkedNotulensiByAgenda(map);
      },
      (err) => {
        console.warn('Agenda notulensi link notice:', err?.message || err);
      }
    );
    return () => unsub();
  }, [user?.uid, activeWorkspace?.id]);

  useEffect(() => {
    if (!user?.uid || !activeWorkspace?.id) {
      setImportablePrograms([]);
      return;
    }
    const q = query(
      collection(db, 'workspace_programs'),
      where('workspace_id', '==', activeWorkspace.id),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ImportableProgramTorOption[] = [];
        snap.docs.forEach((d) => {
          const data = d.data() as any;
          if (!hasTorContent(data.tor)) return;
          list.push({
            id: d.id,
            nama_program: data.nama_program || 'Program Kerja',
            unit_bidang: data.unit_bidang,
            target_output: data.target_output,
            estimasi_biaya: typeof data.estimasi_biaya === 'number' ? data.estimasi_biaya : undefined,
            tor: data.tor as ActivityTor,
          });
        });
        setImportablePrograms(list);
      },
      (err) => {
        console.warn('Workspace program TOR listener notice:', err?.message || err);
      }
    );
    return () => unsub();
  }, [user?.uid, activeWorkspace?.id]);

  const extractFriendlyFirestoreMessage = (err: unknown, op: OperationType, path: string): string => {
    try {
      handleFirestoreError(err, op, path, auth);
    } catch (fErr: any) {
      if (fErr?.message?.startsWith('{')) {
        try {
          const parsed = JSON.parse(fErr.message);
          return parsed.userFriendlyMessage || parsed.error || 'Terjadi kesalahan database.';
        } catch {
          // Ignore parse error
        }
      }
    }
    return err instanceof Error ? err.message : 'Terjadi kesalahan tidak terduga.';
  };

  const editingAgendaItem = editingId ? agendas.find(a => a.id === editingId) : null;
  const canEditAgendaItem = (item: AgendaItem) =>
    canEditDatabase || Boolean(canCreateAgendaData && user?.uid && item.createdBy === user.uid);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const isCreatorEditing = Boolean(editingAgendaItem && canEditAgendaItem(editingAgendaItem));
    if (editingId && !canEditDatabase && !isCreatorEditing) {
      showToast('Akses ditolak: Anda hanya dapat mengedit agenda yang Anda buat atau melalui Admin.', 'error');
      return;
    }
    if (!editingId && !canCreateAgendaData) {
      showToast('Akses ditolak: Akun Anda hanya memiliki mode baca untuk agenda.', 'error');
      return;
    }
    if (!editingId && !canEditDatabase && capability.isWorkspaceMode && workspaceTier && formData.tingkat !== workspaceTier) {
      showToast(`Di Ruang Kerja ${activeWorkspace?.nama_lembaga}, tingkatan agenda terkunci pada ${workspaceTier}.`, 'error');
      return;
    }
    if (!editingId && !canEditDatabase && !capability.isWorkspaceMode && !allowedTiers.includes(formData.tingkat)) {
      showToast(`Akses ditolak: Tingkatan ${role} hanya berwenang membuat agenda tingkat ${allowedTiers.join(', ')}.`, 'error');
      return;
    }
    if (!formData.title.trim()) {
      showToast('Judul agenda wajib diisi', 'error');
      return;
    }

    const opPath = editingId ? `agendas/${editingId}` : 'agendas';
    try {
      const hasValidCoords = isValidLatLng(formData.latitude, formData.longitude);
      const safeRadius = clampRadiusMeters(formData.radiusMeters, 100);
      const { tor: rawTor, ...restFormData } = formData;
      const sanitizedTor = sanitizeTorPayload(rawTor);
      const submissionData: Record<string, any> = {
        ...restFormData,
        radiusMeters: safeRadius,
        enforceLocation: Boolean(formData.enforceLocation),
        enforceTime: Boolean(formData.enforceTime),
        ...(hasValidCoords
          ? {
              latitude: Number(Number(formData.latitude).toFixed(6)),
              longitude: Number(Number(formData.longitude).toFixed(6)),
            }
          : {}),
        time: `${formData.startTime} - ${formData.endTime}`,
        updatedAt: new Date().toISOString()
      };
      if (sanitizedTor) {
        submissionData.tor = sanitizedTor;
      } else if (editingId && editingAgendaItem?.tor) {
        submissionData.tor = deleteField();
      }
      if (!hasValidCoords) {
        delete submissionData.latitude;
        delete submissionData.longitude;
      }

      if (editingId) {
        await updateDoc(doc(db, 'agendas', editingId), submissionData);
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'UPDATE_AGENDA',
            `Memperbarui agenda "${submissionData.title}" (${capability.unitBidang || 'Pengurus Harian'})`,
            'agendas',
            editingId
          );
        }
        showToast('Agenda berhasil diperbarui', 'success');
      } else {
        const docRef = await addDoc(collection(db, 'agendas'), {
          ...submissionData,
          ...(capability.isWorkspaceMode && activeWorkspace
            ? {
                workspace_id: activeWorkspace.id,
                unit_bidang: capability.unitBidang || 'Pengurus Harian',
              }
            : {}),
          tingkat: formData.tingkat,
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || 'system'
        });

        await broadcastAgendaNotification({
          agendaId: docRef.id,
          title: submissionData.title,
          date: formatDisplayDate(submissionData.date),
          timeRange: submissionData.time,
          location: submissionData.location,
          category: submissionData.category,
          tingkat: formData.tingkat,
          organizer: submissionData.organizer || 'PC IPNU Kab. Cirebon',
          senderName: userData?.displayName || user?.displayName || user?.email || 'Pengurus',
          senderRole: capability.isWorkspaceMode ? `${capability.roleWorkspace} (${capability.unitBidang})` : (role || 'Pengurus'),
          createdBy: user?.uid || 'system'
        });
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'CREATE_AGENDA',
            `Membuat agenda "${submissionData.title}" untuk bidang ${submissionData.unit_bidang || 'Pengurus Harian'}`,
            'agendas',
            docRef.id
          );
        }

        showToast('Agenda baru berhasil ditambahkan & notifikasi dikirim ke semua pengguna', 'success');
      }
      setIsModalOpen(false);
      setEditingId(null);
      await loadAgendasPage(true);
    } catch (err: any) {
      const msg = extractFriendlyFirestoreMessage(err, editingId ? OperationType.UPDATE : OperationType.CREATE, opPath);
      showToast('Gagal menyimpan: ' + msg, 'error');
    }
  };

  const handleDelete = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus agenda.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    const targetId = deleteConfirmId;
    if (!targetId) return;
    try {
      await deleteDoc(doc(db, 'agendas', targetId));
      // Bersihkan juga log presensi yatim yang terhubung ke agenda yang dihapus
      try {
        const orphanAttSnap = await getDocs(
          query(collection(db, 'attendances'), where('meetingId', '==', targetId), limit(200))
        );
        if (!orphanAttSnap.empty) {
          await commitBatchedWrites(
            db,
            orphanAttSnap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref }))
          );
        }
      } catch (cleanupErr) {
        console.warn('Agenda attendance cleanup notice:', cleanupErr);
      }
      setReminders(prev => prev.filter(id => id !== targetId));
      if (selectedQRItem?.id === targetId) {
        setSelectedQRItem(null);
      }
      showToast('Agenda dan data presensi terkait berhasil dihapus', 'success');
      setDeleteConfirmId(null);
      await loadAgendasPage(true);
    } catch (err: any) {
      const msg = extractFriendlyFirestoreMessage(err, OperationType.DELETE, `agendas/${targetId}`);
      showToast('Gagal menghapus agenda: ' + msg, 'error');
      setDeleteConfirmId(null);
    }
  };

  // AI & Panitia Rundown Builder States
  type RundownDraftItem = {
    id: string;
    title: string;
    category: AgendaItem['category'];
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    organizer: string;
    description: string;
    targetParticipants: string;
  };

  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isAIGenerating, setIsAIGenerating] = useState(false);
  const [isSavingAISchedule, setIsSavingAISchedule] = useState(false);
  const [aiError, setAiError] = useState<{ message: string; code?: string } | null>(null);
  const [editingSessionIdx, setEditingSessionIdx] = useState<number | null>(null);
  const [aiForm, setAiForm] = useState({
    templatePreset: 'MAKESTA',
    namaKegiatan: 'Masa Kesetiaan Anggota (MAKESTA)',
    tingkat: 'PAC' as 'PC' | 'PAC' | 'PR' | 'PK',
    wilayah: 'Kecamatan Palimanan',
    organisasi: 'BERSAMA' as 'IPNU' | 'IPPNU' | 'BERSAMA',
    tanggalMulai: new Date().toISOString().slice(0, 10),
    durasiHari: 2,
    lokasi: 'Gedung MWC NU Palimanan',
    lokasiLat: -6.7045,
    lokasiLng: 108.4255,
    radiusMeters: 100,
    enforceLocation: true,
    enforceTime: true,
    targetPeserta: 'Calon Anggota Pelajar & Santri',
    catatanKhusus: 'Mencakup materi Ke-Aswaja-an, Ke-NU-an, Ke-IPNU-IPPNU-an, Pembaiatan, dan RTL'
  });
  const [aiGeneratedSchedule, setAiGeneratedSchedule] = useState<{
    ringkasanAcara?: string;
    totalSesi?: number;
    items: RundownDraftItem[];
  } | null>(null);

  const addDaysToIsoDate = (baseIso: string, offsetDays: number): string => {
    const parts = (baseIso || '').split('-').map(Number);
    const d =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    d.setDate(d.getDate() + Math.max(0, offsetDays));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const normalizeAgendaCategory = (raw?: string): AgendaItem['category'] => {
    const lower = (raw || '').toLowerCase();
    if (lower.includes('rapat') || lower.includes('raker') || lower.includes('sidang') || lower.includes('pleno')) return 'Rapat';
    if (lower.includes('phbi') || lower.includes('sholawat') || lower.includes('harlah')) return 'PHBI';
    if (lower.includes('konferensi') || lower.includes('kongres')) return 'Konferensi';
    if (lower.includes('umum') || lower.includes('istirahat') || lower.includes('ishoma') || lower.includes('registrasi')) return 'Umum';
    return 'Kaderisasi';
  };

  const applyAIPreset = (preset: string) => {
    if (preset === 'MAKESTA') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'MAKESTA',
        namaKegiatan: 'Masa Kesetiaan Anggota (MAKESTA)',
        durasiHari: 2,
        lokasi: 'Gedung MWC NU / Madrasah',
        targetPeserta: 'Calon Anggota Pelajar & Santri',
        catatanKhusus: 'Wajib mencakup Ke-Aswaja-an, Ke-NU-an, Ke-IPNU-IPPNU-an, Kepemimpinan, Sholat Berjamaah, Pembaiatan, dan RTL'
      }));
    } else if (preset === 'LAKMUD') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'LAKMUD',
        namaKegiatan: 'Latihan Kader Muda (LAKMUD)',
        durasiHari: 3,
        lokasi: 'Pondok Pesantren / Balai Diklat',
        targetPeserta: 'Alumni Makesta yang aktif',
        catatanKhusus: 'Materi Analisis Sosial (Ansos), Manajemen Konflik, Komunikasi Efektif, Scientific Problem Solving, Sidang Pleno, RTL'
      }));
    } else if (preset === 'DIKLATAMA') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'DIKLATAMA',
        namaKegiatan: 'Pendidikan dan Pelatihan Pertama (DIKLATAMA CBP-KPP)',
        durasiHari: 3,
        lokasi: 'Bumi Perkemahan / Lapangan Terbuka',
        targetPeserta: 'Anggota CBP & KPP',
        catatanKhusus: 'Materi Kepanduan, SAR Dasar, Kedisiplinan PBB, Survival, Pengamanan Acara, Baiat Komando'
      }));
    } else if (preset === 'KONFERANCAB') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'KONFERANCAB',
        namaKegiatan: 'Konferensi Anak Cabang (KONFERANCAB)',
        durasiHari: 1,
        lokasi: 'Aula Kecamatan / MWC NU',
        targetPeserta: 'Delegasi Resmi PR & PK se-Kecamatan',
        catatanKhusus: 'Sidang Tatib, Laporan Pertanggungjawaban (LPJ), Sidang Komisi Organisasi, Pemilihan Ketua IPNU & IPPNU'
      }));
    } else if (preset === 'RAKER') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'RAKER',
        namaKegiatan: 'Rapat Kerja Pengurus (RAKER)',
        durasiHari: 1,
        lokasi: 'Sekretariat Pimpinan',
        targetPeserta: 'Seluruh Pengurus Harian & Departemen',
        catatanKhusus: 'Penyusunan Program Kerja Tahunan, Anggaran, Kalender Kegiatan, dan Target Capaian'
      }));
    } else if (preset === 'PELANTIKAN') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'PELANTIKAN',
        namaKegiatan: 'Pelantikan & Upgrading Pengurus',
        durasiHari: 1,
        lokasi: 'Gedung Serbaguna',
        targetPeserta: 'Pengurus Terpilih, Banom NU & Tamu Undangan',
        catatanKhusus: 'Prosesi Baiat Pelantikan, Sambutan-sambutan, Materi Upgrading Tata Kelola Organisasi'
      }));
    } else if (preset === 'HARLAH') {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'HARLAH',
        namaKegiatan: 'Peringatan Harlah IPNU-IPPNU & Cirebon Bersholawat',
        durasiHari: 1,
        lokasi: 'Halaman Gedung PCNU / Masjid Agung',
        targetPeserta: 'Kader, Alumni, dan Masyarakat Umum',
        catatanKhusus: 'Khatmil Quran, Istighotsah, Santunan Yatim, Tausiyah Kebangsaan, Mahalul Qiyam'
      }));
    } else {
      setAiForm(prev => ({
        ...prev,
        templatePreset: 'CUSTOM'
      }));
    }
  };

  const normalizeHHMM = (raw: any, fallback: string): string => {
    const cleaned = String(raw || '').replace(/\./g, ':').trim();
    const match = cleaned.match(/(\d{1,2}):(\d{2})/);
    if (!match) return fallback;
    const hh = Math.min(23, Math.max(0, Number(match[1]))).toString().padStart(2, '0');
    const mm = Math.min(59, Math.max(0, Number(match[2]))).toString().padStart(2, '0');
    return `${hh}:${mm}`;
  };

  const handleGenerateAISchedule = async () => {
    if (!aiForm.namaKegiatan.trim()) {
      const msg = 'Nama kegiatan wajib diisi sebelum menyusun jadwal otomatis.';
      setAiError({ message: msg });
      showToast(msg, 'error');
      return;
    }

    setAiError(null);
    setIsAIGenerating(true);
    try {
      const res = await authFetch('/api/gemini/generate-agenda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aiForm)
      });

      const payload = await res.json().catch(() => null);

      if (!res.ok) {
        const errMsg = payload?.message || payload?.error || `Server mengembalikan status ${res.status}`;
        const err: any = new Error(errMsg);
        err.code = payload?.error;
        err.status = res.status;
        throw err;
      }

      if (!payload?.items || !Array.isArray(payload.items) || payload.items.length === 0) {
        throw new Error('Draf jadwal tidak berhasil dihasilkan oleh AI. Silakan coba lagi.');
      }

      const defaultOrganizer = `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`.trim();
      const normalizedItems: RundownDraftItem[] = payload.items.map((rawItem: any, idx: number) => {
        const dayNum = Number(rawItem.dayNumber);
        const computedDate =
          typeof rawItem.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawItem.date)
            ? rawItem.date
            : addDaysToIsoDate(aiForm.tanggalMulai, Number.isFinite(dayNum) && dayNum > 0 ? dayNum - 1 : 0);

        return {
          id: `sesi-${Date.now()}-${idx}`,
          title: String(rawItem.title || `Sesi ${idx + 1}`),
          category: normalizeAgendaCategory(rawItem.category),
          date: computedDate,
          startTime: normalizeHHMM(rawItem.startTime, '08:00'),
          endTime: normalizeHHMM(rawItem.endTime, '09:30'),
          location: String(rawItem.location || aiForm.lokasi || 'Venue Kegiatan'),
          organizer: String(rawItem.organizer || defaultOrganizer),
          description: String(rawItem.description || ''),
          targetParticipants: String(rawItem.targetParticipants || aiForm.targetPeserta || ''),
        };
      });

      setAiGeneratedSchedule({
        ringkasanAcara: String(payload.ringkasanAcara || payload.summary || `Rundown ${aiForm.namaKegiatan}`),
        totalSesi: normalizedItems.length,
        items: normalizedItems,
      });
      setEditingSessionIdx(null);
      showToast(`Berhasil menyusun draf jadwal (${normalizedItems.length} sesi) — silakan sesuaikan bila perlu`, 'success');
    } catch (err: any) {
      console.error('Error generate AI schedule:', err);
      const errMessage = err?.message || 'Terjadi gangguan saat menghubungi layanan AI.';
      setAiError({ message: errMessage, code: err?.code });
      showToast('Gagal menghasilkan jadwal AI: ' + errMessage, 'error');
    } finally {
      setIsAIGenerating(false);
    }
  };

  const handleInitManualRundown = () => {
    const defaultOrganizer = `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`.trim();
    const initialSessions: RundownDraftItem[] = [
      {
        id: `sesi-${Date.now()}-0`,
        title: `Registrasi & Check-in Peserta ${aiForm.namaKegiatan || 'Kegiatan'}`,
        category: 'Umum',
        date: aiForm.tanggalMulai || new Date().toISOString().slice(0, 10),
        startTime: '08:00',
        endTime: '08:30',
        location: aiForm.lokasi || 'Meja Registrasi',
        organizer: `Panitia Pelaksana ${defaultOrganizer}`,
        description: 'Pendataan peserta, pembagian kit/ID card, dan persiapan pembukaan.',
        targetParticipants: aiForm.targetPeserta || 'Seluruh Peserta',
      },
      {
        id: `sesi-${Date.now()}-1`,
        title: `Seremonial Pembukaan ${aiForm.namaKegiatan || 'Kegiatan'}`,
        category: 'Kaderisasi',
        date: aiForm.tanggalMulai || new Date().toISOString().slice(0, 10),
        startTime: '08:30',
        endTime: '10:00',
        location: aiForm.lokasi || 'Aula Utama',
        organizer: defaultOrganizer,
        description: 'Pembacaan ayat suci Al-Quran, menyanyikan Indonesia Raya, Mars IPNU-IPPNU, sambutan-sambutan, dan doa.',
        targetParticipants: aiForm.targetPeserta || 'Peserta & Tamu Undangan',
      },
    ];
    setAiGeneratedSchedule({
      ringkasanAcara: `Rencana susunan kegiatan ${aiForm.namaKegiatan || 'Panitia Pelaksana'} (${defaultOrganizer})`,
      totalSesi: initialSessions.length,
      items: initialSessions,
    });
    setEditingSessionIdx(0);
    showToast('Draf manual siap disusun dan diedit sesuai rencana panitia.', 'info');
  };

  const updateDraftSession = (index: number, patch: Partial<RundownDraftItem>) => {
    setAiGeneratedSchedule((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
      return { ...prev, items: nextItems, totalSesi: nextItems.length };
    });
  };

  const addDraftSession = () => {
    setAiGeneratedSchedule((prev) => {
      if (!prev) return prev;
      const lastItem = prev.items[prev.items.length - 1];
      const defaultOrganizer = `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`.trim();
      const newSession: RundownDraftItem = {
        id: `sesi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: 'Sesi Kegiatan Baru',
        category: lastItem?.category || 'Kaderisasi',
        date: lastItem?.date || aiForm.tanggalMulai || new Date().toISOString().slice(0, 10),
        startTime: lastItem?.endTime || '10:00',
        endTime: '11:30',
        location: lastItem?.location || aiForm.lokasi || 'Venue Kegiatan',
        organizer: lastItem?.organizer || defaultOrganizer,
        description: '',
        targetParticipants: lastItem?.targetParticipants || aiForm.targetPeserta || '',
      };
      const nextItems = [...prev.items, newSession];
      setEditingSessionIdx(nextItems.length - 1);
      return { ...prev, items: nextItems, totalSesi: nextItems.length };
    });
  };

  const duplicateDraftSession = (index: number) => {
    setAiGeneratedSchedule((prev) => {
      if (!prev || !prev.items[index]) return prev;
      const source = prev.items[index];
      const copyItem: RundownDraftItem = {
        ...source,
        id: `sesi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `${source.title} (Salinan)`,
      };
      const nextItems = [
        ...prev.items.slice(0, index + 1),
        copyItem,
        ...prev.items.slice(index + 1),
      ];
      setEditingSessionIdx(index + 1);
      return { ...prev, items: nextItems, totalSesi: nextItems.length };
    });
  };

  const moveDraftSession = (index: number, direction: -1 | 1) => {
    setAiGeneratedSchedule((prev) => {
      if (!prev) return prev;
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.items.length) return prev;
      const nextItems = [...prev.items];
      const [moved] = nextItems.splice(index, 1);
      nextItems.splice(targetIdx, 0, moved);
      if (editingSessionIdx === index) setEditingSessionIdx(targetIdx);
      else if (editingSessionIdx === targetIdx) setEditingSessionIdx(index);
      return { ...prev, items: nextItems };
    });
  };

  const removeDraftSession = (index: number) => {
    setAiGeneratedSchedule((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.filter((_, idx) => idx !== index);
      setEditingSessionIdx((curr) => (curr === index ? null : curr !== null && curr > index ? curr - 1 : curr));
      return { ...prev, items: nextItems, totalSesi: nextItems.length };
    });
  };

  const sortDraftSessionsByTime = () => {
    setAiGeneratedSchedule((prev) => {
      if (!prev) return prev;
      const sorted = [...prev.items].sort((a, b) => {
        const dCmp = (a.date || '').localeCompare(b.date || '');
        if (dCmp !== 0) return dCmp;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
      setEditingSessionIdx(null);
      return { ...prev, items: sorted };
    });
    showToast('Susunan sesi diurutkan berdasarkan tanggal dan jam mulai', 'success');
  };

  const copyRundownText = async () => {
    if (!aiGeneratedSchedule?.items?.length) return;
    const lines: string[] = [
      `*SUSUNAN KEGIATAN: ${aiForm.namaKegiatan.toUpperCase()}*`,
      `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`,
      `Lokasi: ${aiForm.lokasi}`,
      '',
    ];
    aiGeneratedSchedule.items.forEach((s, idx) => {
      lines.push(`${idx + 1}. *${s.title}*`);
      lines.push(`   Tanggal: ${formatDisplayDate(s.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`);
      lines.push(`   Waktu  : ${s.startTime} - ${s.endTime} WIB`);
      lines.push(`   Tempat : ${s.location}`);
      if (s.organizer) lines.push(`   PJ/Pemateri: ${s.organizer}`);
      if (s.description) lines.push(`   Ket    : ${s.description}`);
      lines.push('');
    });
    const ok = await copyToClipboard(lines.join('\n'));
    if (ok) {
      showToast('Teks susunan kegiatan disalin ke clipboard', 'success');
    } else {
      showToast('Gagal menyalin teks susunan kegiatan', 'error');
    }
  };

  const handleSaveAllAIToAgenda = async () => {
    if (isSavingAISchedule) return;
    if (!canCreateAgendaData) {
      showToast('Akses ditolak: Role Anda hanya memiliki akses baca pada agenda.', 'error');
      return;
    }
    if (!canEditDatabase && capability.isWorkspaceMode && workspaceTier && aiForm.tingkat !== workspaceTier) {
      showToast(`Di Ruang Kerja ${activeWorkspace?.nama_lembaga}, tingkatan agenda terkunci pada ${workspaceTier}.`, 'error');
      return;
    }
    if (!canEditDatabase && !capability.isWorkspaceMode && !allowedTiers.includes(aiForm.tingkat as OrgTier)) {
      showToast(`Akses ditolak: Role ${role} tidak berwenang membuat agenda tingkat ${aiForm.tingkat}.`, 'error');
      return;
    }
    if (!aiGeneratedSchedule?.items || aiGeneratedSchedule.items.length === 0) return;

    setIsSavingAISchedule(true);
    try {
      const nowIso = new Date().toISOString();
      const batchOps = aiGeneratedSchedule.items.map((item) => {
        const safeDate = item.date || aiForm.tanggalMulai || new Date().toISOString().slice(0, 10);
        const startT = normalizeHHMM(item.startTime, '08:00');
        const endT = normalizeHHMM(item.endTime, '10:00');
        const ref = makeDocRef(db, 'agendas');
        return {
          type: 'set' as const,
          ref,
          data: {
            title: item.title.trim() || 'Sesi Kegiatan',
            category: item.category || 'Kaderisasi',
            tingkat: aiForm.tingkat,
            ...(capability.isWorkspaceMode && activeWorkspace
              ? {
                  workspace_id: activeWorkspace.id,
                  unit_bidang: capability.unitBidang || 'Pengurus Harian',
                }
              : {}),
            date: safeDate,
            startTime: startT,
            endTime: endT,
            time: `${startT} - ${endT}`,
            location: item.location || aiForm.lokasi,
            ...(isValidLatLng(aiForm.lokasiLat, aiForm.lokasiLng)
              ? {
                  latitude: Number(Number(aiForm.lokasiLat).toFixed(6)),
                  longitude: Number(Number(aiForm.lokasiLng).toFixed(6)),
                }
              : {}),
            radiusMeters: clampRadiusMeters(aiForm.radiusMeters, 100),
            enforceLocation: Boolean(aiForm.enforceLocation),
            enforceTime: Boolean(aiForm.enforceTime),
            description: item.description || '',
            organizer: capability.isWorkspaceMode && activeWorkspace
              ? activeWorkspace.nama_lembaga
              : (item.organizer || `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`),
            targetParticipants: item.targetParticipants || aiForm.targetPeserta,
            status: 'Akan Datang',
            createdAt: nowIso,
            createdBy: user?.uid || 'ai-system',
          },
        };
      });

      const savedCount = await commitBatchedWrites(db, batchOps);
      const firstAgendaId = batchOps[0]?.ref.id || '';

      if (savedCount > 0) {
        await broadcastAgendaNotification({
          agendaId: firstAgendaId,
          title: aiForm.namaKegiatan,
          date: formatDisplayDate(aiForm.tanggalMulai),
          timeRange: 'Sesuai Rundown',
          location: aiForm.lokasi,
          category: aiGeneratedSchedule.items[0]?.category || 'Kaderisasi',
          tingkat: aiForm.tingkat,
          organisasi: aiForm.organisasi,
          organizer: capability.isWorkspaceMode && activeWorkspace
            ? activeWorkspace.nama_lembaga
            : `${aiForm.tingkat} ${aiForm.organisasi} ${aiForm.wilayah}`,
          senderName: userData?.displayName || user?.displayName || user?.email || 'Pengurus',
          senderRole: capability.isWorkspaceMode ? `${capability.roleWorkspace} (${capability.unitBidang})` : (role || 'Pengurus'),
          createdBy: user?.uid || 'ai-system',
          sessionCount: savedCount
        });
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'CREATE_AGENDA_BATCH',
            `Menyimpan ${savedCount} sesi rundown "${aiForm.namaKegiatan}" (${capability.unitBidang || 'Pengurus Harian'})`,
            'agendas',
            firstAgendaId
          );
        }
      }

      await loadAgendasPage(true);
      showToast(`Sukses! ${savedCount} sesi agenda tersimpan & notifikasi dikirim ke semua pengguna`, 'success');
      setIsAIModalOpen(false);
      setAiGeneratedSchedule(null);
      setAiError(null);
    } catch (err: any) {
      const msg = extractFriendlyFirestoreMessage(err, OperationType.CREATE, 'agendas');
      showToast('Gagal menyimpan sebagian agenda: ' + msg, 'error');
    } finally {
      setIsSavingAISchedule(false);
    }
  };

  const filteredAgendas = agendas.filter(a => {
    const matchSearch = a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        a.location.toLowerCase().includes(searchTerm.toLowerCase());
    const matchCat = selectedCategory === 'Semua' || a.category === selectedCategory;
    return matchSearch && matchCat;
  });

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <CalendarIcon className="text-orange-400" />
            Agenda &amp; Kalender Kegiatan
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Jadwal kegiatan kaderisasi &amp; rapat cabang.
          </p>
        </div>

        <PageHeaderToolbar label="Aksi Agenda & Kalender">
          {canCreateAgendaData && (
            <HeaderIconButton
              icon={<ClipboardList size={17} />}
              label="Susun Draf Rundown (AI)"
              tone="amber"
              onClick={() => {
                applyAIPreset('MAKESTA');
                setAiError(null);
                setAiForm(prev => ({
                  ...prev,
                  tingkat: selectableTiers.includes(prev.tingkat as OrgTier) ? prev.tingkat : defaultTier
                }));
                setIsAIModalOpen(true);
              }}
            />
          )}

          <HeaderIconButton
            icon={<CalendarIcon size={17} />}
            label="Ekspor Kalender (.ics)"
            tone="orange"
            onClick={() => {
              downloadCalendarIcs(filteredAgendas, `agenda_ipnu_ippnu_cirebon_${new Date().toISOString().slice(0, 10)}.ics`);
              showToast(`File kalender .ics (${filteredAgendas.length} agenda) berhasil diunduh`, 'success');
            }}
          />

          {canCreateAgendaData && (
            <>
              <PageHeaderDivider />
              <HeaderIconButton
                icon={<Plus size={18} />}
                label="Tambah Agenda Manual"
                tone="primary-orange"
                onClick={() => {
                  setEditingId(null);
                  setShowVenueMap(true);
                  setFormData({
                    title: '',
                    category: 'Rapat',
                    tingkat: defaultTier,
                    date: new Date().toISOString().slice(0, 10),
                    startTime: '19:30',
                    endTime: '22:00',
                    location: PRESET_VENUES[0].name,
                    latitude: PRESET_VENUES[0].lat,
                    longitude: PRESET_VENUES[0].lng,
                    radiusMeters: 100,
                    enforceLocation: true,
                    enforceTime: true,
                    description: '',
                    organizer: `${defaultTier} IPNU Kab. Cirebon`,
                    targetParticipants: 'Pengurus Harian & Lembaga',
                    status: 'Akan Datang',
                    tor: createEmptyTor(),
                  });
                  setIsModalOpen(true);
                }}
              />
            </>
          )}
        </PageHeaderToolbar>
      </div>

      {!canEditDatabase && !capability.isWorkspaceMode && (
        <ReadOnlyBanner
          role={role}
          moduleName="Agenda & Kalender Kegiatan"
          allowedTiers={canCreateAgendaData ? allowedTiers : undefined}
          actionLabel="agenda kegiatan & notifikasi siaran"
        />
      )}

      {/* Filter & Category Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-1">
        <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
          {['Semua', 'Kaderisasi', 'Rapat', 'PHBI', 'Konferensi'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setSelectedCategory(c)}
              className={cn(
                'pb-2.5 text-xs font-bold transition-colors whitespace-nowrap border-b-2 -mb-[5px] cursor-pointer',
                selectedCategory === c
                  ? 'border-orange-500 text-[var(--text-main)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72 pb-2 sm:pb-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari agenda atau lokasi..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-orange-500"
          />
        </div>
      </div>

      {/* Agendas Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          <div className="col-span-full py-16 text-center text-xs text-[var(--text-muted)]">
            <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Memuat agenda kegiatan...
          </div>
        ) : filteredAgendas.length === 0 ? (
          <div className="col-span-full py-16 text-center text-xs text-[var(--text-muted)]">
            Tidak ada agenda kegiatan yang ditemukan.
          </div>
        ) : (
          filteredAgendas.map((item) => {
            const schedule = getAgendaScheduleStatus(item, new Date(nowMs));
            const isExpired = schedule.isExpired;
            return (
            <div
              key={item.id}
              className={cn(
                "bg-[var(--bg-card)] p-6 rounded-3xl border transition-all shadow-md space-y-4",
                isExpired
                  ? "border-rose-500/20 opacity-85"
                  : "border-[var(--border-main)] hover:border-orange-500/30"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/20">
                  {item.category}
                </span>

                <span className={cn(
                  "text-[10px] font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1",
                  schedule.effectiveStatus === 'Berlangsung'
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25"
                    : isExpired
                      ? "bg-rose-500/15 text-rose-500 border border-rose-500/25"
                      : "bg-orange-500/10 text-orange-400"
                )}>
                  {isExpired && <Lock size={10} />}
                  {isExpired && item.status !== 'Selesai' ? 'Selesai (Terlewat)' : schedule.effectiveStatus}
                </span>
              </div>

              <div>
                <h3 className="font-bold text-base text-[var(--text-main)]">{item.title}</h3>
                <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">{item.description || 'Tidak ada deskripsi rinci.'}</p>
              </div>

              <div className="space-y-1.5 text-xs text-[var(--text-muted)] pt-3 border-t border-[var(--border-main)]">
                <div className="flex items-center gap-2">
                  <CalendarIcon size={13} className="text-orange-400" />
                  <span>{formatDisplayDate(item.date)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock size={13} className="text-orange-400" />
                  <span>{item.startTime || item.time.split(' - ')[0] || item.time} - {item.endTime || item.time.split(' - ')[1] || ''} WIB</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin size={13} className="text-orange-400 shrink-0" />
                    <span className="font-bold text-orange-400/90 truncate">Venue: {item.location}</span>
                  </div>
                  {isValidLatLng(item.latitude, item.longitude) && (
                    <a
                      href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[10px] font-bold shrink-0 hover:bg-emerald-500/20 transition-colors"
                      title={`Koordinat Venue: ${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)}`}
                    >
                      <Navigation size={10} />
                      <span>Peta</span>
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {item.enforceLocation === false ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 text-[10px] font-bold">
                      <ShieldCheck size={10} /> Bebas Lokasi
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                      <ShieldCheck size={10} /> Radius {clampRadiusMeters(item.radiusMeters, 100)}m
                    </span>
                  )}
                  {item.enforceLocation !== false && !hasValidVenueCoords(item.latitude, item.longitude) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 text-[10px] font-bold">
                      Titik Peta Belum Diset
                    </span>
                  )}
                  {hasTorContent(item.tor) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[10px] font-bold tabular-nums">
                      <FileSpreadsheet size={10} /> TOR ({item.tor?.susunan_acara?.length || 0} sesi)
                    </span>
                  )}
                </div>
                {item.description && (
                  <p className="text-[11px] bg-zinc-950/50 p-2.5 rounded-xl border border-zinc-800/50 mt-2 italic line-clamp-3">
                    {item.description}
                  </p>
                )}
                {isExpired && (
                  <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-[11px] font-bold flex items-center gap-1.5 mt-2">
                    <Lock size={12} className="shrink-0" />
                    <span>Jadwal terlewat · Presensi otomatis ditutup</span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-main)]">
                <div className="flex items-center gap-1.5">
                  <a
                    href={createGoogleCalendarUrl(item)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 text-[10px] font-black uppercase tracking-wider transition-all border border-blue-500/20 active:scale-95"
                    title="Buka langsung di Google Calendar"
                  >
                    <CalendarIcon size={12} className="text-blue-400" />
                    <span>+ Google Calendar</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      downloadCalendarIcs([item], `${item.title.toLowerCase().replace(/[^a-z0-9]/g, '_')}.ics`);
                      showToast('File kalender (.ics) berhasil diunduh', 'success');
                    }}
                    className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-all text-[10px] font-bold"
                    title="Unduh file .ics"
                  >
                    <Download size={12} />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleReminder(item.id)}
                    disabled={isExpired}
                    className={cn(
                      "p-2 rounded-xl transition-all flex items-center gap-1.5 text-[10px] font-bold disabled:opacity-40 disabled:cursor-not-allowed",
                      reminders.includes(item.id) 
                        ? "bg-amber-500/20 text-amber-500 border border-amber-500/30" 
                        : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-amber-400"
                    )}
                    title={isExpired ? 'Agenda sudah terlewat' : 'Ingatkan saya 30 menit sebelum'}
                  >
                    {reminders.includes(item.id) ? <Bell size={14} /> : <BellOff size={14} />}
                    {reminders.includes(item.id) ? 'Aktif' : 'Ingatkan'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenQR(item)}
                    className={cn(
                      "p-2 rounded-xl border transition-all flex items-center gap-1",
                      isExpired
                        ? "bg-rose-500/10 border-rose-500/25 text-rose-500/80 cursor-not-allowed opacity-75"
                        : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/25 active:scale-95"
                    )}
                    title={isExpired ? 'Agenda sudah melewati jadwal — tidak dapat dibuka untuk presensi' : 'Tampilkan Kode QR Dinamis Presensi Agenda'}
                  >
                    {isExpired ? <Lock size={14} /> : <QrCode size={14} />}
                    <span className="text-[10px] font-bold hidden sm:inline">
                      {isExpired ? 'Ditutup' : 'QR Dinamis'}
                    </span>
                  </button>

                  {activeWorkspace?.id && (!item.workspace_id || item.workspace_id === activeWorkspace.id) && (
                    <Link
                      to={`/ruang-kerja?workspaceId=${encodeURIComponent(activeWorkspace.id)}&tab=kesekretariatan&subtab=notulensi&agendaId=${encodeURIComponent(item.id)}`}
                      className={cn(
                        'p-2 rounded-xl border transition-all flex items-center gap-1 text-[10px] font-bold',
                        linkedNotulensiByAgenda[item.id]
                          ? 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border-sky-500/25'
                          : 'bg-[var(--bg-app)] hover:text-emerald-500 text-[var(--text-muted)] border-[var(--border-main)]'
                      )}
                      title={
                        linkedNotulensiByAgenda[item.id]
                          ? `Buka Notulensi (${linkedNotulensiByAgenda[item.id].attendeeCount} hadir)`
                          : 'Catat Notulensi & Sinkronkan Daftar Hadir Agenda Ini'
                      }
                    >
                      <ClipboardList size={14} />
                      <span className="hidden sm:inline tabular-nums">
                        {linkedNotulensiByAgenda[item.id]
                          ? `Notulensi (${linkedNotulensiByAgenda[item.id].attendeeCount})`
                          : 'Notulensi'}
                      </span>
                    </Link>
                  )}

                  {hasTorContent(item.tor) && item.tor && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTorTarget({
                          title: item.title,
                          categoryLabel: item.category,
                          organizer: item.organizer,
                          unitBidang: item.unit_bidang,
                          tanggalLabel: formatDisplayDate(item.date),
                          waktuLabel: `${item.startTime || item.time?.split(' - ')[0] || ''} - ${item.endTime || item.time?.split(' - ')[1] || ''} WIB`,
                          tempat: item.location,
                          tor: item.tor!,
                        })
                      }
                      className="p-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 transition-all flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                      title="Lihat Kerangka Kegiatan (TOR) & Unduh PDF"
                    >
                      <FileSpreadsheet size={14} />
                      <span className="hidden sm:inline">TOR</span>
                    </button>
                  )}

                  <button
                    onClick={() => handleShare(item)}
                    className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-emerald-400 text-[var(--text-muted)] transition-colors"
                    title="Bagikan Agenda"
                  >
                    <Share2 size={14} />
                  </button>
                  
                  <Link
                    to={`/event-summary/${item.id}`}
                    className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-blue-400 text-[var(--text-muted)] transition-colors"
                    title="Lihat Summary"
                  >
                    <ExternalLink size={14} />
                  </Link>
                </div>
              </div>

              {(canEditAgendaItem(item) || canEditDatabase) && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
                  {canEditAgendaItem(item) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(item.id);
                        setShowVenueMap(true);
                        setFormData({
                          title: item.title,
                          category: item.category,
                          tingkat: item.tingkat || defaultTier,
                          date: item.date,
                          startTime: item.startTime || item.time.split(' - ')[0] || '19:30',
                          endTime: item.endTime || item.time.split(' - ')[1] || '21:00',
                          location: item.location,
                          latitude: isValidLatLng(item.latitude, item.longitude)
                            ? Number(item.latitude)
                            : PRESET_VENUES[0].lat,
                          longitude: isValidLatLng(item.latitude, item.longitude)
                            ? Number(item.longitude)
                            : PRESET_VENUES[0].lng,
                          radiusMeters: clampRadiusMeters(item.radiusMeters, 100),
                          enforceLocation: item.enforceLocation !== false,
                          enforceTime: item.enforceTime !== false,
                          description: item.description || '',
                          organizer: item.organizer || `${defaultTier} IPNU`,
                          targetParticipants: item.targetParticipants || '',
                          status: item.status,
                          tor: item.tor
                            ? {
                                ...createEmptyTor(),
                                ...item.tor,
                                susunan_acara: Array.isArray(item.tor.susunan_acara)
                                  ? item.tor.susunan_acara.map((r) => ({ ...r }))
                                  : [],
                                rincian_anggaran: Array.isArray(item.tor.rincian_anggaran)
                                  ? item.tor.rincian_anggaran.map((r) => ({ ...r }))
                                  : [],
                              }
                            : createEmptyTor(),
                        });
                        setIsModalOpen(true);
                      }}
                      className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-orange-400 text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5 transition-colors"
                    >
                      <Edit2 size={13} /> Edit
                    </button>
                  )}
                  {canEditDatabase && (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmId(item.id)}
                      className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-rose-400 text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 size={13} /> Hapus
                    </button>
                  )}
                </div>
              )}
            </div>
            );
          })
        )}
      </div>

      {!loading && agendas.length > 0 && (
        <div className="rounded-3xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
          <PaginationFooter
            loadedCount={agendas.length}
            totalCount={totalAgendaCount}
            hasMore={hasMoreAgendas}
            loadingMore={loadingMoreAgendas}
            onLoadMore={() => void loadAgendasPage(false)}
            entityLabel="agenda"
          />
        </div>
      )}

      {/* Modal Add / Edit */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-2 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="text-base sm:text-lg font-black text-[var(--text-main)] flex items-center gap-2">
                  <CalendarIcon size={18} className="text-orange-400" />
                  {editingId ? 'Edit Agenda' : 'Tambah Agenda Baru'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="space-y-2.5">
                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Nama / Judul Agenda</label>
                    <input
                      type="text"
                      required
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      placeholder="Contoh: Rapat Pleno Cabang I"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>

                  {/* Venue / Tempat Pelaksanaan dengan Pencarian & Penandaan Peta */}
                  <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                        <MapPin size={14} className="text-orange-500" />
                        <span>Venue / Tempat Pelaksanaan</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isGeocodingVenue}
                          onClick={async () => {
                            if (!formData.location.trim()) {
                              showToast('Ketik nama venue atau alamat terlebih dahulu', 'error');
                              return;
                            }
                            setIsGeocodingVenue(true);
                            setShowVenueMap(true);
                            try {
                              const res = await geocodeAddress({
                                address: formData.location,
                                kecamatan:
                                  extractKecamatanFromText(formData.location) ||
                                  extractKecamatanFromText(formData.organizer) ||
                                  undefined,
                                namaLembaga: formData.organizer || undefined,
                              });
                              setFormData((prev) => ({
                                ...prev,
                                latitude: res.lat,
                                longitude: res.lng,
                              }));
                              if (res.precision === 'address' || res.precision === 'village') {
                                showToast(`Titik venue ditemukan: ${res.shortName || res.displayName}`, 'success');
                              } else {
                                showToast('Lokasi detail belum ditemukan, gunakan kolom pencarian di peta atau geser pin', 'info');
                              }
                            } finally {
                              setIsGeocodingVenue(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
                        >
                          {isGeocodingVenue ? <Loader2 size={11} className="animate-spin" /> : <Navigation size={11} />}
                          <span>Cari di Peta</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowVenueMap((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:border-orange-500/40 text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold transition-all cursor-pointer"
                        >
                          <MapPin size={11} className="text-orange-500" />
                          <span>{showVenueMap ? 'Tutup Peta' : 'Pilih Lewat Peta'}</span>
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      required
                      value={formData.location}
                      onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                      placeholder="Contoh: Gedung PCNU / Jl. Pengayoman No. 9, Blok, RT/RW, Desa, Kec. Weru, Patokan..."
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />

                    {/* Preset Lokasi Cepat */}
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-semibold text-[var(--text-muted)] mr-1">Cepat:</span>
                      {PRESET_VENUES.slice(0, 5).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              location: `${preset.name} (${preset.address})`,
                              latitude: preset.lat,
                              longitude: preset.lng,
                            }));
                            setShowVenueMap(true);
                          }}
                          className={cn(
                            'px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer',
                            formData.location.includes(preset.name)
                              ? 'bg-orange-500/15 text-orange-600 dark:text-orange-300 border-orange-500/35'
                              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]'
                          )}
                        >
                          {preset.name.replace('Kabupaten Cirebon', 'Kab. Cirebon').replace('PC IPNU–IPPNU Kab. Cirebon', 'PC')}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                      <span>
                        Koordinat presensi:{' '}
                        <strong className="font-mono text-[var(--text-main)]">
                          {Number(formData.latitude ?? DEFAULT_CIREBON_LAT).toFixed(5)}, {Number(formData.longitude ?? DEFAULT_CIREBON_LNG).toFixed(5)}
                        </strong>
                      </span>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                        Digunakan untuk verifikasi lokasi presensi &amp; peta acara
                      </span>
                    </div>

                    {showVenueMap && (
                      <MapPicker
                        lat={formData.latitude}
                        lng={formData.longitude}
                        heightClassName="h-48"
                        initialQuery={formData.location || ''}
                        radiusMeters={formData.enforceLocation ? clampRadiusMeters(formData.radiusMeters, 100) : undefined}
                        contextKecamatan={
                          extractKecamatanFromText(formData.location) ||
                          extractKecamatanFromText(formData.organizer) ||
                          undefined
                        }
                        searchPlaceholder="Cari alamat lengkap venue (Jl, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                        onChange={(newLat, newLng, resolvedAddr) => {
                          setFormData((prev) => ({
                            ...prev,
                            latitude: newLat,
                            longitude: newLng,
                            ...(resolvedAddr && !hasDetailedAddressTokens(prev.location)
                              ? { location: resolvedAddr }
                              : {}),
                          }));
                        }}
                      />
                    )}

                    {/* Pengaturan Radius Geofence & Ketentuan Presensi */}
                    <div className="pt-2.5 border-t border-[var(--border-main)] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-[11px] font-bold text-[var(--text-main)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={formData.enforceLocation}
                            onChange={(e) => setFormData((prev) => ({ ...prev, enforceLocation: e.target.checked }))}
                            className="accent-emerald-500 w-3.5 h-3.5 rounded"
                          />
                          <span>Batasi Radius Lokasi Presensi (Geofence)</span>
                        </label>
                        <label className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text-muted)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={formData.enforceTime}
                            onChange={(e) => setFormData((prev) => ({ ...prev, enforceTime: e.target.checked }))}
                            className="accent-orange-500 w-3.5 h-3.5 rounded"
                          />
                          <span>Batasi Jam Jadwal</span>
                        </label>
                      </div>

                      {formData.enforceLocation ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] mr-1">Radius:</span>
                            {[50, 100, 200, 500, 1000].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => setFormData((prev) => ({ ...prev, radiusMeters: r }))}
                                className={cn(
                                  'px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer',
                                  formData.radiusMeters === r
                                    ? 'bg-emerald-600 text-white border-emerald-500'
                                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]'
                                )}
                              >
                                {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-[var(--text-muted)]">Kustom:</span>
                            <input
                              type="number"
                              min={10}
                              max={50000}
                              step={10}
                              value={formData.radiusMeters}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  radiusMeters: Math.max(10, Math.min(50000, Number(e.target.value) || 100)),
                                }))
                              }
                              className="w-20 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 text-[11px] font-mono font-bold text-[var(--text-main)] text-right focus:outline-none focus:border-emerald-500"
                            />
                            <span className="text-[10px] font-semibold text-[var(--text-muted)]">meter</span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10.5px] text-sky-600 dark:text-sky-400 font-medium">
                          Mode Bebas Lokasi aktif: peserta dapat mengisi presensi dari lokasi mana saja (cocok untuk rapat daring / hybrid).
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Kategori</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    >
                      <option value="Rapat">Rapat</option>
                      <option value="Kaderisasi">Kaderisasi</option>
                      <option value="PHBI">PHBI</option>
                      <option value="Konferensi">Konferensi</option>
                      <option value="Umum">Umum</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Status</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    >
                      <option value="Akan Datang">Akan Datang</option>
                      <option value="Berlangsung">Berlangsung</option>
                      <option value="Selesai">Selesai</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Tingkatan</label>
                    <select
                      value={formData.tingkat}
                      onChange={(e) => {
                        const newTier = e.target.value as OrgTier;
                        setFormData(prev => ({
                          ...prev,
                          tingkat: newTier,
                          organizer: prev.organizer.match(/^(PC|PAC|PK|PR)\s/)
                            ? prev.organizer.replace(/^(PC|PAC|PK|PR)/, newTier)
                            : `${newTier} IPNU Kab. Cirebon`
                        }));
                      }}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    >
                      {selectableTiers.map(tier => (
                        <option key={tier} value={tier}>
                          {tier === 'PC' ? 'PC (Cabang)' :
                           tier === 'PAC' ? 'PAC (Kec.)' :
                           tier === 'PK' ? 'PK (Sekolah)' :
                           'PR (Desa)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Penyelenggara</label>
                    <input
                      type="text"
                      required
                      value={formData.organizer}
                      onChange={(e) => setFormData({ ...formData, organizer: e.target.value })}
                      placeholder={`Contoh: ${formData.tingkat} IPNU-IPPNU`}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Tanggal</label>
                    <input
                      type="date"
                      required
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Jam Mulai</label>
                    <input
                      type="time"
                      required
                      value={formData.startTime}
                      onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Jam Selesai</label>
                    <input
                      type="time"
                      required
                      value={formData.endTime}
                      onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-[var(--text-muted)] block mb-1">Deskripsi &amp; Detail Acara</label>
                  <textarea
                    rows={3}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Agenda pembahasan, dresscode, dan perlengkapan yang wajib dibawa..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-orange-500"
                  />
                </div>

                <TorBuilderSection
                  accent="orange"
                  value={formData.tor}
                  onChange={(nextTor) => setFormData((prev) => ({ ...prev, tor: nextTor }))}
                  aiContext={{
                    namaKegiatan: formData.title,
                    kategori: formData.category,
                    penyelenggara: formData.organizer,
                    unitBidang: capability.unitBidang || undefined,
                    tingkat: formData.tingkat,
                    banom: activeWorkspace?.banom || undefined,
                    tanggal: formData.date ? formatDisplayDate(formData.date) : undefined,
                    waktu:
                      formData.startTime && formData.endTime
                        ? `${formData.startTime} - ${formData.endTime} WIB`
                        : undefined,
                    lokasi: formData.location,
                    targetPeserta: formData.targetParticipants,
                    deskripsi: formData.description,
                  }}
                  importablePrograms={activeWorkspace?.id ? importablePrograms : []}
                  onImportProgramTor={(prog) => {
                    setFormData((prev) => ({
                      ...prev,
                      title: prev.title.trim() ? prev.title : prog.nama_program,
                      targetParticipants:
                        prog.tor.sasaran_peserta || prev.targetParticipants,
                    }));
                    showToast(`Kerangka TOR dari "${prog.nama_program}" diterapkan.`, 'success');
                  }}
                  onPreviewDraft={() =>
                    setPreviewTorTarget({
                      title: formData.title || 'Draf Kegiatan / Agenda',
                      categoryLabel: formData.category,
                      organizer: formData.organizer,
                      unitBidang: capability.unitBidang || undefined,
                      tanggalLabel: formatDisplayDate(formData.date),
                      waktuLabel: `${formData.startTime} - ${formData.endTime} WIB`,
                      tempat: formData.location,
                      tor: formData.tor,
                    })
                  }
                />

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
                    className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold shadow-md shadow-orange-600/20 active:scale-95 whitespace-nowrap shrink-0"
                  >
                    Simpan Agenda
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <TorPreviewModal
        target={previewTorTarget}
        onClose={() => setPreviewTorTarget(null)}
      />

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Agenda"
        message="Yakin ingin menghapus agenda kegiatan ini?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />

      {/* QR Code Presensi Acara Modal */}
      <EventQRModal
        isOpen={!!selectedQRItem}
        onClose={() => setSelectedQRItem(null)}
        agendaId={selectedQRItem?.id || ''}
        agendaTitle={selectedQRItem?.title || ''}
        agendaDate={selectedQRItem?.date}
        agendaLocation={selectedQRItem?.location}
        agendaTime={
          selectedQRItem
            ? `${selectedQRItem.startTime || selectedQRItem.time?.split(' - ')[0] || ''} - ${selectedQRItem.endTime || selectedQRItem.time?.split(' - ')[1] || ''}`.replace(/^\s*-\s*|\s*-\s*$/g, '')
            : undefined
        }
        agendaStatus={selectedQRItem?.status}
        agendaOrganizer={selectedQRItem?.organizer}
        agendaCategory={selectedQRItem?.category}
        agendaRadiusMeters={selectedQRItem?.radiusMeters}
        agendaEnforceLocation={selectedQRItem?.enforceLocation}
        agendaLatitude={selectedQRItem?.latitude}
        agendaLongitude={selectedQRItem?.longitude}
      />

      {/* Modal Bagikan Agenda */}
      <AnimatePresence>
        {shareAgendaTarget && (() => {
          const shareData = buildAgendaShareData(shareAgendaTarget);
          const shareExpired = isAgendaExpired(shareAgendaTarget, new Date(nowMs));
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 flex items-center justify-center shrink-0">
                      <Share2 size={17} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-black text-[var(--text-main)] truncate">
                        Bagikan Informasi Agenda
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {shareAgendaTarget.title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShareAgendaTarget(null)}
                    className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  {shareExpired && (
                    <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-[11px] font-bold flex items-center gap-2">
                      <Lock size={14} className="shrink-0" />
                      <span>Agenda sudah melewati jadwal sehingga tautan presensi otomatis tertutup dan tidak dapat digunakan.</span>
                    </div>
                  )}
                  <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--text-main)]">
                      <span>{shareData.dateLabel}</span>
                      <span className="font-mono text-emerald-500">{shareData.timeLabel}</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                      <MapPin size={12} className="text-orange-500 shrink-0" />
                      <span className="truncate">{shareData.venueLabel}</span>
                    </p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                      <ShieldCheck size={12} className="shrink-0" />
                      <span>{shareData.radiusLabel}</span>
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                      Pratinjau Pesan Undangan / Share
                    </label>
                    <pre className="p-3 rounded-2xl bg-zinc-950 text-zinc-200 border border-zinc-800 text-[11px] font-sans whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto custom-scrollbar">
                      {shareData.shareText}
                    </pre>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <a
                      href={shareData.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md transition-all"
                    >
                      <MessageCircle size={15} />
                      <span>Bagikan ke WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleNativeShare(shareAgendaTarget)}
                      className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-black shadow-md transition-all cursor-pointer"
                    >
                      <Share2 size={15} />
                      <span>Bagikan / Salin Teks</span>
                    </button>

                    <button
                      type="button"
                      disabled={shareExpired}
                      onClick={() =>
                        void handleCopyShareItem(
                          'presensi',
                          shareData.attendanceUrl,
                          'Tautan form presensi publik disalin'
                        )
                      }
                      className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl bg-[var(--bg-app)] hover:bg-emerald-500/10 disabled:opacity-45 disabled:cursor-not-allowed border border-[var(--border-main)] text-[var(--text-main)] text-xs font-bold transition-all cursor-pointer"
                    >
                      {shareExpired ? (
                        <Lock size={14} className="text-rose-500" />
                      ) : shareCopiedKey === 'presensi' ? (
                        <Check size={14} className="text-emerald-500" />
                      ) : (
                        <QrCode size={14} className="text-emerald-500" />
                      )}
                      <span>
                        {shareExpired
                          ? 'Presensi Ditutup'
                          : shareCopiedKey === 'presensi'
                            ? 'Link Presensi Disalin'
                            : 'Salin Link Presensi'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyShareItem(
                          'summary',
                          shareData.summaryUrl,
                          'Tautan ringkasan kegiatan disalin'
                        )
                      }
                      className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl bg-[var(--bg-app)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] text-xs font-bold transition-all cursor-pointer"
                    >
                      {shareCopiedKey === 'summary' ? <Check size={14} className="text-emerald-500" /> : <Link2 size={14} className="text-sky-500" />}
                      <span>{shareCopiedKey === 'summary' ? 'Link Ringkasan Disalin' : 'Salin Link Ringkasan'}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* Modal Otomatisasi AI Jadwal Kegiatan Organisasi */}
      <AnimatePresence>
        {isAIModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-4xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
            >
              {/* Header */}
              <div className="px-4 py-3 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                    <CalendarPlus size={18} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                      Penyusun Draf Jadwal Kegiatan
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Rundown terstandarisasi siap ekspor ke Google Calendar
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAIModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-orange-500/40 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-all cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Form & Result Body */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 custom-scrollbar text-xs">
                {/* 1. Pilih Template Acara Resmi */}
                <div>
                  <label className="text-[11px] font-bold text-[var(--text-main)] block mb-1.5">
                    Pilih Template Acara Resmi IPNU &amp; IPPNU:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'MAKESTA', label: 'MAKESTA (2 Hari)' },
                      { id: 'LAKMUD', label: 'LAKMUD (3 Hari)' },
                      { id: 'DIKLATAMA', label: 'DIKLATAMA (3 Hari)' },
                      { id: 'KONFERANCAB', label: 'KONFERANCAB' },
                      { id: 'RAKER', label: 'RAPAT KERJA' },
                      { id: 'PELANTIKAN', label: 'PELANTIKAN' },
                      { id: 'HARLAH', label: 'HARLAH & SHOLAWAT' },
                      { id: 'CUSTOM', label: 'KUSTOM / LAINNYA' }
                    ].map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAiError(null);
                          applyAIPreset(preset.id);
                        }}
                        className={cn(
                          "px-2.5 py-2 rounded-xl border text-[11px] font-bold text-center transition-all cursor-pointer",
                          aiForm.templatePreset === preset.id
                            ? "bg-orange-600 border-orange-500 text-white shadow-sm"
                            : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-orange-500/40"
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Form Konfigurasi Acara */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                  <div>
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Nama Kegiatan</label>
                    <input
                      type="text"
                      value={aiForm.namaKegiatan}
                      onChange={(e) => setAiForm({ ...aiForm, namaKegiatan: e.target.value })}
                      placeholder="Masa Kesetiaan Anggota (MAKESTA)"
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-bold text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Tingkatan &amp; Organisasi</label>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={aiForm.tingkat}
                        onChange={(e) => setAiForm({ ...aiForm, tingkat: e.target.value as any })}
                        className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--text-main)]"
                      >
                        {selectableTiers.map(tier => (
                          <option key={tier} value={tier}>
                            {tier === 'PAC' ? 'PAC (Kecamatan)' :
                             tier === 'PR' ? 'PR (Ranting Desa)' :
                             tier === 'PK' ? 'PK (Sekolah/Pesantren)' :
                             'PC (Cabang)'}
                          </option>
                        ))}
                      </select>
                      <select
                        value={aiForm.organisasi}
                        onChange={(e) => setAiForm({ ...aiForm, organisasi: e.target.value as any })}
                        className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--text-main)]"
                      >
                        <option value="BERSAMA">BERSAMA (IPNU &amp; IPPNU)</option>
                        <option value="IPNU">IPNU Saja</option>
                        <option value="IPPNU">IPPNU Saja</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Nama Wilayah / Lembaga</label>
                    <input
                      type="text"
                      value={aiForm.wilayah}
                      onChange={(e) => setAiForm({ ...aiForm, wilayah: e.target.value })}
                      placeholder="Kecamatan Palimanan / SMK Bina Insan Mulia"
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Mulai &amp; Durasi</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={aiForm.tanggalMulai}
                        onChange={(e) => setAiForm({ ...aiForm, tanggalMulai: e.target.value })}
                        className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs font-mono text-[var(--text-main)]"
                      />
                      <select
                        value={aiForm.durasiHari}
                        onChange={(e) => setAiForm({ ...aiForm, durasiHari: Number(e.target.value) })}
                        className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--text-main)]"
                      >
                        <option value={1}>1 Hari</option>
                        <option value={2}>2 Hari (1 Malam)</option>
                        <option value={3}>3 Hari (2 Malam)</option>
                        <option value={4}>4 Hari</option>
                        <option value={5}>5 Hari</option>
                        <option value={6}>6 Hari</option>
                        <option value={7}>7 Hari</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[10px] font-bold text-[var(--text-muted)]">Lokasi Venue Kegiatan</label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isGeocodingAIVenue}
                          onClick={async () => {
                            if (!aiForm.lokasi.trim()) return;
                            setIsGeocodingAIVenue(true);
                            setShowAIVenueMap(true);
                            try {
                              const res = await geocodeAddress({
                                address: aiForm.lokasi,
                                kecamatan: extractKecamatanFromText(aiForm.lokasi) || undefined,
                              });
                              setAiForm((prev) => ({
                                ...prev,
                                lokasiLat: res.lat,
                                lokasiLng: res.lng,
                              }));
                            } finally {
                              setIsGeocodingAIVenue(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isGeocodingAIVenue ? <Loader2 size={10} className="animate-spin" /> : <Navigation size={10} />}
                          <span>Cari Peta</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAIVenueMap((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold cursor-pointer"
                        >
                          <MapPin size={10} className="text-orange-500" />
                          <span>{showAIVenueMap ? 'Tutup Peta' : 'Pilih di Peta'}</span>
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={aiForm.lokasi}
                      onChange={(e) => setAiForm({ ...aiForm, lokasi: e.target.value })}
                      placeholder="Contoh: Gedung MWC NU / Jl, No, Blok, RT/RW, Desa, Kec, Patokan..."
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                    />
                    {showAIVenueMap && (
                      <div className="pt-1">
                        <MapPicker
                          lat={aiForm.lokasiLat}
                          lng={aiForm.lokasiLng}
                          heightClassName="h-44"
                          initialQuery={aiForm.lokasi || ''}
                          contextKecamatan={extractKecamatanFromText(aiForm.lokasi) || undefined}
                          radiusMeters={aiForm.enforceLocation ? clampRadiusMeters(aiForm.radiusMeters, 100) : undefined}
                          searchPlaceholder="Cari alamat lengkap venue (Jl, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                          onChange={(newLat, newLng, resolvedAddr) => {
                            setAiForm((prev) => ({
                              ...prev,
                              lokasiLat: newLat,
                              lokasiLng: newLng,
                              ...(resolvedAddr && !hasDetailedAddressTokens(prev.lokasi)
                                ? { lokasi: resolvedAddr }
                                : {}),
                            }));
                          }}
                        />
                      </div>
                    )}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <label className="flex items-center gap-1.5 font-bold text-[var(--text-main)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={aiForm.enforceLocation}
                          onChange={(e) => setAiForm((prev) => ({ ...prev, enforceLocation: e.target.checked }))}
                          className="accent-emerald-500 w-3.5 h-3.5 rounded"
                        />
                        <span>Geofence Radius</span>
                      </label>
                      {aiForm.enforceLocation ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {[50, 100, 200, 500, 1000].map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setAiForm((prev) => ({ ...prev, radiusMeters: r }))}
                              className={cn(
                                'px-1.5 py-0.5 rounded border font-bold cursor-pointer',
                                aiForm.radiusMeters === r
                                  ? 'bg-emerald-600 text-white border-emerald-500'
                                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)]'
                              )}
                            >
                              {r >= 1000 ? `${r / 1000}km` : `${r}m`}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-sky-500 font-semibold">Bebas Lokasi</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Sasaran / Target Peserta</label>
                    <input
                      type="text"
                      value={aiForm.targetPeserta}
                      onChange={(e) => setAiForm({ ...aiForm, targetPeserta: e.target.value })}
                      placeholder="Pelajar SLTP/SLTA, Santri, dan Pemuda Desa"
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">
                      Catatan / Rencana Khusus Panitia (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      value={aiForm.catatanKhusus}
                      onChange={(e) => setAiForm({ ...aiForm, catatanKhusus: e.target.value })}
                      placeholder="Contoh: Hari 1 mulai pukul 13.00 WIB, ada sesi malam keakraban, hari 2 penutupan pukul 15.00 WIB..."
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                {aiError && (
                  <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                          Penyusunan Jadwal AI Tidak Dapat Dilanjutkan
                        </p>
                        <p className="text-[11px] text-[var(--text-main)] leading-relaxed">
                          {aiError.message}
                        </p>
                        {aiError.code === 'MISSING_GEMINI_API_KEY' && (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Tambahkan kunci <code className="font-mono font-semibold">GEMINI_API_KEY</code> pada panel Settings &rarr; Secrets, atau klik <strong>Susun Manual Sendiri</strong> di bawah untuk langsung menulis rundown tanpa AI.
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAiError(null)}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0 cursor-pointer"
                      aria-label="Tutup pesan kesalahan"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAiError(null);
                      handleInitManualRundown();
                    }}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-orange-500/40 text-[var(--text-main)] text-xs font-bold transition-all cursor-pointer"
                  >
                    <Plus size={15} className="text-orange-500" />
                    <span>Susun Manual Sendiri</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGenerateAISchedule}
                    disabled={isAIGenerating}
                    className={cn(
                      "flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-black shadow-lg transition-all cursor-pointer",
                      isAIGenerating
                        ? "bg-zinc-500/20 text-[var(--text-muted)] cursor-not-allowed"
                        : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-md active:scale-95"
                    )}
                  >
                    {isAIGenerating ? <RefreshCw size={16} className="animate-spin" /> : <CalendarPlus size={16} />}
                    <span>{isAIGenerating ? 'Sedang Menyusun Jadwal AI...' : 'Susun Draf Rundown (AI)'}</span>
                  </button>
                </div>

                {/* Hasil Rundown AI — Dapat Diedit Penuh oleh Panitia Pelaksana */}
                {aiGeneratedSchedule && (
                  <div className="space-y-4 pt-4 border-t border-[var(--border-main)]">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 bg-orange-500/10 border border-orange-500/25 rounded-2xl">
                      <div className="flex-1 min-w-0 space-y-1">
                        <h4 className="font-black text-xs text-orange-600 dark:text-orange-400">
                          {aiGeneratedSchedule.items?.length || 0} Sesi Kegiatan (Dapat Diedit Sesuai Rencana Panitia)
                        </h4>
                        <input
                          type="text"
                          value={aiGeneratedSchedule.ringkasanAcara || ''}
                          onChange={(e) =>
                            setAiGeneratedSchedule((prev) => (prev ? { ...prev, ringkasanAcara: e.target.value } : prev))
                          }
                          placeholder="Ringkasan susunan kegiatan panitia..."
                          className="w-full bg-[var(--bg-card)] border border-orange-500/25 rounded-lg px-2.5 py-1 text-[11px] text-[var(--text-main)] focus:outline-none focus:border-orange-500"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={sortDraftSessionsByTime}
                          className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] hover:border-orange-500/40 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
                          title="Urutkan sesi berdasarkan tanggal dan jam mulai"
                        >
                          <Clock size={12} className="text-orange-500" /> Urutkan
                        </button>

                        <button
                          type="button"
                          onClick={copyRundownText}
                          className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
                          title="Salin susunan acara ke WhatsApp atau Surat"
                        >
                          <Copy size={12} className="text-emerald-500" /> Salin Teks
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            downloadCalendarIcs(
                              aiGeneratedSchedule.items.map((item) => ({
                                id: item.id,
                                title: item.title,
                                category: item.category,
                                date: item.date,
                                time: `${item.startTime} - ${item.endTime}`,
                                startTime: item.startTime,
                                endTime: item.endTime,
                                location: item.location,
                                description: item.description,
                                organizer: item.organizer,
                                status: 'Akan Datang',
                              })),
                              `jadwal_${aiForm.namaKegiatan.toLowerCase().replace(/[^a-z0-9]/g, '_')}.ics`
                            );
                            showToast('File Google Calendar (.ics) berhasil diunduh', 'success');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 border border-blue-500/25 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <CalendarIcon size={12} /> .ICS
                        </button>

                        <button
                          type="button"
                          onClick={handleSaveAllAIToAgenda}
                          disabled={aiGeneratedSchedule.items.length === 0 || isSavingAISchedule}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-black shadow flex items-center gap-1.5 transition-all cursor-pointer"
                        >
                          {isSavingAISchedule ? <RefreshCw size={13} className="animate-spin" /> : <Check size={13} />}
                          <span>{isSavingAISchedule ? 'Menyimpan...' : `Simpan Semua (${aiGeneratedSchedule.items.length})`}</span>
                        </button>
                      </div>
                    </div>

                    {/* Sesi List (Editable) */}
                    <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
                      {aiGeneratedSchedule.items?.map((sesi, sIdx) => {
                        const isEditingRow = editingSessionIdx === sIdx;
                        return (
                          <div
                            key={sesi.id || sIdx}
                            className={cn(
                              "p-3 bg-[var(--bg-app)] border rounded-xl space-y-2.5 transition-all",
                              isEditingRow ? "border-orange-500/70 ring-1 ring-orange-500/30" : "border-[var(--border-main)]"
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/25">
                                    #{sIdx + 1} · {sesi.startTime} - {sesi.endTime} WIB
                                  </span>
                                  <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                    {sesi.date}
                                  </span>
                                  <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                                    · {sesi.category}
                                  </span>
                                </div>
                                <h5 className="font-bold text-xs text-[var(--text-main)]">
                                  {sesi.title}
                                </h5>
                                <p className="text-[10.5px] text-[var(--text-muted)]">
                                  Lokasi: <span className="text-[var(--text-main)] font-medium">{sesi.location}</span>
                                  {sesi.organizer ? ` · PJ/Pemateri: ${sesi.organizer}` : ''}
                                </p>
                                {sesi.description && !isEditingRow && (
                                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                                    {sesi.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => moveDraftSession(sIdx, -1)}
                                  disabled={sIdx === 0}
                                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-30 cursor-pointer"
                                  title="Geser ke atas"
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveDraftSession(sIdx, 1)}
                                  disabled={sIdx === aiGeneratedSchedule.items.length - 1}
                                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-30 cursor-pointer"
                                  title="Geser ke bawah"
                                >
                                  <ArrowDown size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSessionIdx(isEditingRow ? null : sIdx)}
                                  className={cn(
                                    "px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer",
                                    isEditingRow
                                      ? "bg-orange-600 text-white border-orange-500"
                                      : "bg-[var(--bg-card)] border-[var(--border-main)] text-orange-600 dark:text-orange-400 hover:border-orange-500/50"
                                  )}
                                  title="Edit sesi kegiatan"
                                >
                                  <Edit2 size={12} />
                                  <span>{isEditingRow ? 'Tutup' : 'Edit'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => duplicateDraftSession(sIdx)}
                                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-emerald-500 cursor-pointer"
                                  title="Duplikat sesi"
                                >
                                  <Copy size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeDraftSession(sIdx)}
                                  className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                                  title="Hapus sesi"
                                >
                                  <Trash2 size={13} />
                                </button>
                                <a
                                  href={createGoogleCalendarUrl({
                                    id: sesi.id,
                                    title: sesi.title,
                                    category: sesi.category,
                                    date: sesi.date,
                                    time: `${sesi.startTime} - ${sesi.endTime}`,
                                    startTime: sesi.startTime,
                                    endTime: sesi.endTime,
                                    location: sesi.location,
                                    description: sesi.description,
                                    organizer: sesi.organizer,
                                    status: 'Akan Datang',
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0"
                                  title="Tambahkan sesi ini ke Google Calendar"
                                >
                                  <CalendarIcon size={13} />
                                </a>
                              </div>
                            </div>

                            {isEditingRow && (
                              <div className="pt-2.5 border-t border-[var(--border-main)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <div className="sm:col-span-2">
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Judul Sesi / Materi</label>
                                  <input
                                    type="text"
                                    value={sesi.title}
                                    onChange={(e) => updateDraftSession(sIdx, { title: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Tanggal</label>
                                  <input
                                    type="date"
                                    value={sesi.date}
                                    onChange={(e) => updateDraftSession(sIdx, { date: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text-main)]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Kategori</label>
                                  <select
                                    value={sesi.category}
                                    onChange={(e) => updateDraftSession(sIdx, { category: e.target.value as AgendaItem['category'] })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                                  >
                                    <option value="Kaderisasi">Kaderisasi</option>
                                    <option value="Rapat">Rapat</option>
                                    <option value="PHBI">PHBI</option>
                                    <option value="Konferensi">Konferensi</option>
                                    <option value="Umum">Umum</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Jam Mulai</label>
                                  <input
                                    type="time"
                                    value={sesi.startTime}
                                    onChange={(e) => updateDraftSession(sIdx, { startTime: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text-main)]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Jam Selesai</label>
                                  <input
                                    type="time"
                                    value={sesi.endTime}
                                    onChange={(e) => updateDraftSession(sIdx, { endTime: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text-main)]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Lokasi / Ruang</label>
                                  <input
                                    type="text"
                                    value={sesi.location}
                                    onChange={(e) => updateDraftSession(sIdx, { location: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">PJ / Pemateri</label>
                                  <input
                                    type="text"
                                    value={sesi.organizer}
                                    onChange={(e) => updateDraftSession(sIdx, { organizer: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                                  />
                                </div>
                                <div className="sm:col-span-2 lg:col-span-4">
                                  <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-1">Deskripsi / Teknis Pelaksanaan</label>
                                  <textarea
                                    rows={2}
                                    value={sesi.description}
                                    onChange={(e) => updateDraftSession(sIdx, { description: e.target.value })}
                                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={addDraftSession}
                        className="px-3.5 py-2 rounded-xl bg-orange-600/15 hover:bg-orange-600/25 text-orange-400 border border-orange-500/30 text-xs font-bold flex items-center gap-1.5 transition-all"
                      >
                        <Plus size={14} /> Tambah Sesi Kegiatan
                      </button>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Klik <strong>Edit</strong> pada sesi mana saja sebelum klik <strong>Simpan Semua</strong>.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Agenda;
