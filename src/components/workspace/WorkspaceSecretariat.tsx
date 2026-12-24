import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../../firebase';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Inbox,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import { OFFICIAL_LETTER_CLASSIFICATIONS } from '../../utils/letterNumbering';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import { copyToClipboard } from '../../utils/clipboardUtils';
import { downloadNotulensiPdf } from '../../utils/letterPdfExport';
import { isValidSkStructureEntry } from '../../utils/skParser';
import {
  type AgendaAttendanceLike,
  buildAgendaAttendanceMatchMap,
  diffUnsyncedAgendaAttendees,
  extractAttendeesFromAgendaRecords,
  formatAttendeeLabel,
  isAttendeePresentInList,
  isPengurusHarianMember,
  MAX_NOTULENSI_ATTENDEES,
  mergeUniqueAttendees,
  normalizeAttendeeNameKey,
  parseAgendaTimeRange,
  parseAttendeeLabel,
  toggleAttendeeInList,
} from '../../utils/notulensiAttendance';
import {
  createWorkspaceNotulensi,
  deleteWorkspaceNotulensi,
  updateWorkspaceNotulensi,
} from '../../services/workspaceService';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceNotulensi,
  WorkspaceNotulensiFollowUp,
  WorkspaceNotulensiStatus,
  WorkspacePolicy,
} from '../../types/workspace';

interface SimpleLetter {
  id: string;
  nomorSurat: string;
  perihal: string;
  tujuan?: string;
  tanggal: string;
  status?: string;
}

interface SimpleAgenda {
  id: string;
  title: string;
  date: string;
  unit_bidang?: string;
  location?: string;
  time?: string;
  startTime?: string;
  endTime?: string;
  category?: string;
}

interface WorkspaceSecretariatProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
  lettersOut: SimpleLetter[];
  lettersInCount: number;
  agendas: SimpleAgenda[];
  attendances?: AgendaAttendanceLike[];
  policies: WorkspacePolicy[];
  notulensiList: WorkspaceNotulensi[];
  wsMembers: WorkspaceMember[];
  initialSubTab?: 'persuratan' | 'notulensi';
  initialAgendaId?: string;
  onConsumeAgendaDeepLink?: () => void;
}

const JENIS_RAPAT_OPTIONS = [
  'Rapat Pleno',
  'Rapat BPH',
  'Rapat Panitia',
  'Diskusi Departemen / Lembaga',
  'Koordinasi Zona',
  'Rapat Evaluasi / LPJ',
  'Lainnya',
];

interface NotulensiFormState {
  judul_rapat: string;
  jenis_rapat: string;
  tanggal: string;
  waktu_mulai: string;
  waktu_selesai: string;
  tempat: string;
  pimpinan_rapat: string;
  notulis_nama: string;
  linked_agenda_id: string;
  linked_agenda_title: string;
  pesertaList: string[];
  pembahasan: string;
  keputusanText: string;
  tindak_lanjut: WorkspaceNotulensiFollowUp[];
  status: WorkspaceNotulensiStatus;
}

function buildInitialNotulensiForm(
  defaultNotulis: string,
  defaultPimpinan?: string
): NotulensiFormState {
  return {
    judul_rapat: '',
    jenis_rapat: 'Rapat BPH',
    tanggal: new Date().toISOString().slice(0, 10),
    waktu_mulai: '13:00',
    waktu_selesai: '15:00',
    tempat: 'Sekretariat',
    pimpinan_rapat: defaultPimpinan || '',
    notulis_nama: defaultNotulis || '',
    linked_agenda_id: '',
    linked_agenda_title: '',
    pesertaList: [],
    pembahasan: '',
    keputusanText: '',
    tindak_lanjut: [],
    status: 'Draft',
  };
}

export const WorkspaceSecretariat: React.FC<WorkspaceSecretariatProps> = ({
  workspace,
  capability,
  lettersOut,
  lettersInCount,
  agendas,
  attendances = [],
  policies,
  notulensiList,
  wsMembers,
  initialSubTab,
  initialAgendaId,
  onConsumeAgendaDeepLink,
}) => {
  const navigate = useNavigate();
  const { user, userData } = useFirebase();
  const { showToast } = useToast();

  const [subTab, setSubTab] = useState<'persuratan' | 'notulensi'>(initialSubTab || 'persuratan');
  const [searchLetter, setSearchLetter] = useState('');

  // Notulensi state
  const [searchNotulensi, setSearchNotulensi] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | WorkspaceNotulensiStatus>('Semua');
  const [viewingNotulensi, setViewingNotulensi] = useState<WorkspaceNotulensi | null>(null);
  const [editingNotulensi, setEditingNotulensi] = useState<WorkspaceNotulensi | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [syncingNotulensiId, setSyncingNotulensiId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formState, setFormState] = useState<NotulensiFormState>(() =>
    buildInitialNotulensiForm(userData?.displayName || '')
  );
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterUnitFilter, setRosterUnitFilter] = useState('Semua');
  const [externalName, setExternalName] = useState('');
  const [externalRole, setExternalRole] = useState('');
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [autoSyncAgenda, setAutoSyncAgenda] = useState(true);
  const [targetedAgendaAttendances, setTargetedAgendaAttendances] = useState<
    Record<string, AgendaAttendanceLike[]>
  >({});
  const [extraAgendas, setExtraAgendas] = useState<SimpleAgenda[]>([]);
  const dismissedAgendaKeysRef = useRef<Set<string>>(new Set());

  const allAvailableAgendas = useMemo(() => {
    const map = new Map<string, SimpleAgenda>();
    agendas.forEach((ag) => map.set(ag.id, ag));
    extraAgendas.forEach((ag) => {
      if (!map.has(ag.id)) map.set(ag.id, ag);
    });
    return Array.from(map.values()).sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || ''))
    );
  }, [agendas, extraAgendas]);

  const activeLinkedAgendaId = isFormOpen
    ? formState.linked_agenda_id
    : viewingNotulensi?.linked_agenda_id || '';

  // Targeted real-time subscription to attendances for the active linked agenda
  useEffect(() => {
    if (!activeLinkedAgendaId || !user?.uid) return;
    const q = query(
      collection(db, 'attendances'),
      where('meetingId', '==', activeLinkedAgendaId),
      limit(300)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as AgendaAttendanceLike)
        );
        setTargetedAgendaAttendances((prev) => ({
          ...prev,
          [activeLinkedAgendaId]: list,
        }));
      },
      (err) => {
        console.warn('Agenda attendance live sync notice:', err?.message || err);
      }
    );
    return () => unsub();
  }, [activeLinkedAgendaId, user?.uid]);

  const getCombinedAgendaAttendances = (agendaId?: string): AgendaAttendanceLike[] => {
    if (!agendaId) return [];
    const byKey = new Map<string, AgendaAttendanceLike>();
    const pushAll = (items: AgendaAttendanceLike[]) => {
      items.forEach((rec) => {
        if (rec.meetingId !== agendaId) return;
        const dedupKey =
          rec.id ||
          `${rec.memberName || rec.name || ''}_${rec.memberNia || ''}_${rec.scannedAt || ''}`;
        if (!byKey.has(dedupKey)) byKey.set(dedupKey, rec);
      });
    };
    pushAll(targetedAgendaAttendances[agendaId] || []);
    pushAll(attendances);
    return Array.from(byKey.values());
  };

  const pedoman = useMemo(
    () => getPedomanBanomProfile(workspace.banom, workspace.tingkatan),
    [workspace.banom, workspace.tingkatan]
  );

  const defaultKetuaName = useMemo(() => {
    const ketua = wsMembers.find(
      (m) => m.is_active !== false && m.role_workspace === 'VALIDATOR_KETUA'
    );
    return ketua?.nama || '';
  }, [wsMembers]);

  const activeRosterMembers = useMemo(
    () =>
      wsMembers.filter(
        (m) =>
          m.is_active !== false &&
          String(m.nama || '').trim() &&
          isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
      ),
    [wsMembers]
  );

  const activeRosterNameKeys = useMemo(
    () => new Set(activeRosterMembers.map((m) => normalizeAttendeeNameKey(m.nama))),
    [activeRosterMembers]
  );

  const rosterUnitOptions = useMemo(() => {
    const seen = new Set<string>();
    const units: string[] = [];
    activeRosterMembers.forEach((m) => {
      const u = String(m.unit_bidang || 'Pengurus').trim();
      if (u && !seen.has(u)) {
        seen.add(u);
        units.push(u);
      }
    });
    return ['Semua', ...units];
  }, [activeRosterMembers]);

  const filteredRosterMembers = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return activeRosterMembers.filter((m) => {
      const unit = String(m.unit_bidang || 'Pengurus').trim();
      if (rosterUnitFilter !== 'Semua' && unit !== rosterUnitFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(m.nama || '').toLowerCase().includes(q) ||
        String(m.jabatan || '').toLowerCase().includes(q) ||
        unit.toLowerCase().includes(q)
      );
    });
  }, [activeRosterMembers, rosterSearch, rosterUnitFilter]);

  const checkedSkCount = useMemo(
    () =>
      activeRosterMembers.filter((m) =>
        isAttendeePresentInList(formState.pesertaList, m.nama)
      ).length,
    [activeRosterMembers, formState.pesertaList]
  );

  const liveFormAgendaRecords = useMemo(() => {
    if (!formState.linked_agenda_id) return [];
    return getCombinedAgendaAttendances(formState.linked_agenda_id);
  }, [formState.linked_agenda_id, targetedAgendaAttendances, attendances]);

  const linkedAgendaAttendanceLabels = useMemo(() => {
    if (!formState.linked_agenda_id) return [];
    return extractAttendeesFromAgendaRecords(liveFormAgendaRecords, activeRosterMembers);
  }, [formState.linked_agenda_id, liveFormAgendaRecords, activeRosterMembers]);

  const formAgendaMatchMap = useMemo(
    () => buildAgendaAttendanceMatchMap(liveFormAgendaRecords, activeRosterMembers),
    [liveFormAgendaRecords, activeRosterMembers]
  );

  const detailAgendaRecords = useMemo(() => {
    if (!viewingNotulensi?.linked_agenda_id) return [];
    return getCombinedAgendaAttendances(viewingNotulensi.linked_agenda_id);
  }, [viewingNotulensi?.linked_agenda_id, targetedAgendaAttendances, attendances]);

  const detailAgendaMatchMap = useMemo(
    () => buildAgendaAttendanceMatchMap(detailAgendaRecords, activeRosterMembers),
    [detailAgendaRecords, activeRosterMembers]
  );

  const detailUnsyncedAttendees = useMemo(() => {
    if (!viewingNotulensi?.linked_agenda_id) return [];
    return diffUnsyncedAgendaAttendees(
      viewingNotulensi.peserta_hadir || [],
      detailAgendaRecords,
      activeRosterMembers
    );
  }, [viewingNotulensi, detailAgendaRecords, activeRosterMembers]);

  // Live auto-sync new check-ins when Notulensi form is linked to an Agenda
  useEffect(() => {
    if (!isFormOpen || !formState.linked_agenda_id || !autoSyncAgenda) return;
    if (liveFormAgendaRecords.length === 0) return;

    setFormState((prev) => {
      if (!prev.linked_agenda_id) return prev;
      const additions = diffUnsyncedAgendaAttendees(
        prev.pesertaList,
        liveFormAgendaRecords,
        activeRosterMembers,
        dismissedAgendaKeysRef.current
      );
      if (additions.length === 0) return prev;
      return {
        ...prev,
        pesertaList: mergeUniqueAttendees(prev.pesertaList, additions),
      };
    });
  }, [
    isFormOpen,
    formState.linked_agenda_id,
    autoSyncAgenda,
    liveFormAgendaRecords,
    activeRosterMembers,
  ]);

  const filteredLettersOut = useMemo(() => {
    const q = searchLetter.trim().toLowerCase();
    const sorted = [...lettersOut].sort((a, b) =>
      String(b.tanggal || '').localeCompare(String(a.tanggal || ''))
    );
    if (!q) return sorted;
    return sorted.filter(
      (l) =>
        (l.nomorSurat || '').toLowerCase().includes(q) ||
        (l.perihal || '').toLowerCase().includes(q) ||
        (l.tujuan || '').toLowerCase().includes(q)
    );
  }, [lettersOut, searchLetter]);

  const recentAgendas = useMemo(
    () =>
      [...agendas]
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        .slice(0, 5),
    [agendas]
  );

  const filteredNotulensi = useMemo(() => {
    const q = searchNotulensi.trim().toLowerCase();
    return [...notulensiList]
      .filter((n) => (statusFilter === 'Semua' ? true : n.status === statusFilter))
      .filter((n) => {
        if (!q) return true;
        return (
          (n.judul_rapat || '').toLowerCase().includes(q) ||
          (n.jenis_rapat || '').toLowerCase().includes(q) ||
          (n.pimpinan_rapat || '').toLowerCase().includes(q) ||
          (n.notulis_nama || '').toLowerCase().includes(q) ||
          (n.pembahasan || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')));
  }, [notulensiList, searchNotulensi, statusFilter]);

  const canCreateNotulensi = Boolean(
    user?.uid && (capability.isWorkspaceMode || capability.isDeveloperFullControl)
  );

  const canModifyNotulensi = (item: WorkspaceNotulensi): boolean => {
    if (!user?.uid) return false;
    return (
      capability.isDeveloperFullControl ||
      capability.isWakilAdmin ||
      capability.isKetuaValidator ||
      item.created_by === user.uid
    );
  };

  const resetAttendanceControls = () => {
    setRosterSearch('');
    setRosterUnitFilter('Semua');
    setExternalName('');
    setExternalRole('');
    setShowBulkPaste(false);
    setBulkPasteText('');
    setAutoSyncAgenda(true);
    dismissedAgendaKeysRef.current = new Set();
  };

  const applyAgendaSelection = (agendaId: string, overrideAgenda?: SimpleAgenda) => {
    if (!agendaId) {
      dismissedAgendaKeysRef.current = new Set();
      setFormState((prev) => ({
        ...prev,
        linked_agenda_id: '',
        linked_agenda_title: '',
      }));
      return;
    }

    const found = overrideAgenda || allAvailableAgendas.find((a) => a.id === agendaId);
    dismissedAgendaKeysRef.current = new Set();
    setAutoSyncAgenda(true);

    const parsedTime = found ? parseAgendaTimeRange(found) : { start: '', end: '' };
    const agendaRecords = getCombinedAgendaAttendances(agendaId);
    const agendaLabels = extractAttendeesFromAgendaRecords(agendaRecords, activeRosterMembers);

    setFormState((prev) => {
      const shouldReplaceTitle =
        !prev.judul_rapat.trim() ||
        (prev.linked_agenda_title && prev.judul_rapat.trim() === prev.linked_agenda_title.trim());
      const shouldReplacePlace =
        !prev.tempat.trim() || prev.tempat.trim().toLowerCase() === 'sekretariat';
      const mergedPeserta = mergeUniqueAttendees(prev.pesertaList, agendaLabels);

      return {
        ...prev,
        linked_agenda_id: agendaId,
        linked_agenda_title: found?.title || '',
        judul_rapat: shouldReplaceTitle ? found?.title || prev.judul_rapat : prev.judul_rapat,
        tanggal: found?.date ? found.date.slice(0, 10) : prev.tanggal,
        waktu_mulai: parsedTime.start || prev.waktu_mulai,
        waktu_selesai: parsedTime.end || prev.waktu_selesai,
        tempat: shouldReplacePlace && found?.location ? found.location : prev.tempat,
        pesertaList: mergedPeserta,
      };
    });

    if (agendaLabels.length > 0) {
      showToast(
        `Terhubung ke Agenda "${found?.title || 'Rapat'}" · ${agendaLabels.length} peserta presensi otomatis disinkronkan.`,
        'success'
      );
    }
  };

  // Handle deep-link from Agenda page (?subtab=notulensi&agendaId=...)
  useEffect(() => {
    if (initialSubTab === 'notulensi') {
      setSubTab('notulensi');
    }
    if (!initialAgendaId) return;

    let cancelled = false;
    setSubTab('notulensi');

    const resolveDeepLink = async () => {
      const existingLocal = notulensiList.find(
        (n) => n.linked_agenda_id === initialAgendaId
      );
      if (existingLocal) {
        if (!cancelled) {
          setViewingNotulensi(existingLocal);
          onConsumeAgendaDeepLink?.();
        }
        return;
      }

      try {
        const existingSnap = await getDocs(
          query(
            collection(db, 'workspace_notulensi'),
            where('workspace_id', '==', workspace.id),
            where('linked_agenda_id', '==', initialAgendaId),
            limit(1)
          )
        );
        if (cancelled) return;
        if (!existingSnap.empty) {
          const docSnap = existingSnap.docs[0];
          setViewingNotulensi({
            id: docSnap.id,
            ...docSnap.data(),
          } as WorkspaceNotulensi);
          onConsumeAgendaDeepLink?.();
          return;
        }
      } catch {
        // Fallback to creating if query unavailable
      }

      if (cancelled) return;
      const localAgenda = allAvailableAgendas.find((a) => a.id === initialAgendaId);
      const openForAgenda = (ag?: SimpleAgenda) => {
        if (cancelled) return;
        if (ag) {
          setExtraAgendas((prev) => (prev.some((x) => x.id === ag.id) ? prev : [...prev, ag]));
        }
        setEditingNotulensi(null);
        setFormState(buildInitialNotulensiForm(userData?.displayName || '', defaultKetuaName));
        resetAttendanceControls();
        setIsFormOpen(true);
        applyAgendaSelection(initialAgendaId, ag);
        onConsumeAgendaDeepLink?.();
      };

      if (localAgenda) {
        openForAgenda(localAgenda);
      } else {
        try {
          const snap = await getDoc(doc(db, 'agendas', initialAgendaId));
          if (cancelled) return;
          if (snap.exists()) {
            const data = snap.data() as any;
            openForAgenda({
              id: snap.id,
              title: data.title || 'Agenda Rapat',
              date: data.date || '',
              unit_bidang: data.unit_bidang,
              location: data.location,
              time: data.time,
              startTime: data.startTime,
              endTime: data.endTime,
              category: data.category,
            });
          } else {
            openForAgenda(undefined);
          }
        } catch {
          openForAgenda(undefined);
        }
      }
    };

    void resolveDeepLink();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSubTab, initialAgendaId, workspace.id]);

  const openCreateModal = () => {
    setEditingNotulensi(null);
    setFormState(buildInitialNotulensiForm(userData?.displayName || '', defaultKetuaName));
    resetAttendanceControls();
    setIsFormOpen(true);
  };

  const openEditModal = (item: WorkspaceNotulensi) => {
    setEditingNotulensi(item);
    setFormState({
      judul_rapat: item.judul_rapat || '',
      jenis_rapat: item.jenis_rapat || 'Rapat BPH',
      tanggal: item.tanggal || new Date().toISOString().slice(0, 10),
      waktu_mulai: item.waktu_mulai || '',
      waktu_selesai: item.waktu_selesai || '',
      tempat: item.tempat || '',
      pimpinan_rapat: item.pimpinan_rapat || '',
      notulis_nama: item.notulis_nama || userData?.displayName || '',
      linked_agenda_id: item.linked_agenda_id || '',
      linked_agenda_title: item.linked_agenda_title || '',
      pesertaList: Array.isArray(item.peserta_hadir)
        ? mergeUniqueAttendees([], item.peserta_hadir)
        : [],
      pembahasan: item.pembahasan || '',
      keputusanText: (item.keputusan_rapat || []).join('\n'),
      tindak_lanjut: Array.isArray(item.tindak_lanjut) ? item.tindak_lanjut : [],
      status: item.status || 'Draft',
    });
    resetAttendanceControls();
    setIsFormOpen(true);
  };

  const handleAgendaSelect = (agendaId: string) => {
    applyAgendaSelection(agendaId);
  };

  const handleToggleRosterMember = (member: WorkspaceMember) => {
    const currentlyChecked = isAttendeePresentInList(formState.pesertaList, member.nama);
    const key = normalizeAttendeeNameKey(member.nama);
    if (currentlyChecked) {
      if (key) dismissedAgendaKeysRef.current.add(key);
    } else if (key) {
      dismissedAgendaKeysRef.current.delete(key);
    }
    setFormState((prev) => ({
      ...prev,
      pesertaList: toggleAttendeeInList(prev.pesertaList, member.nama, member.jabatan),
    }));
  };

  const handleMarkPengurusHarian = () => {
    const harianLabels = activeRosterMembers
      .filter((m) => isPengurusHarianMember(m))
      .map((m) => formatAttendeeLabel(m.nama, m.jabatan))
      .filter(Boolean);
    if (harianLabels.length === 0) {
      showToast('Data Pengurus Harian belum ditemukan pada struktur SP.', 'info');
      return;
    }
    harianLabels.forEach((lbl) => {
      const k = normalizeAttendeeNameKey(lbl);
      if (k) dismissedAgendaKeysRef.current.delete(k);
    });
    setFormState((prev) => ({
      ...prev,
      pesertaList: mergeUniqueAttendees(prev.pesertaList, harianLabels),
    }));
  };

  const handleMarkAllSkMembers = () => {
    const allLabels = activeRosterMembers
      .map((m) => formatAttendeeLabel(m.nama, m.jabatan))
      .filter(Boolean);
    if (allLabels.length === 0) return;
    allLabels.forEach((lbl) => {
      const k = normalizeAttendeeNameKey(lbl);
      if (k) dismissedAgendaKeysRef.current.delete(k);
    });
    setFormState((prev) => ({
      ...prev,
      pesertaList: mergeUniqueAttendees(prev.pesertaList, allLabels),
    }));
  };

  const handleImportFromAgendaAttendance = () => {
    dismissedAgendaKeysRef.current = new Set();
    if (linkedAgendaAttendanceLabels.length === 0) {
      showToast('Belum ada data presensi tercatat pada agenda ini.', 'info');
      return;
    }
    const beforeCount = formState.pesertaList.length;
    const merged = mergeUniqueAttendees(formState.pesertaList, linkedAgendaAttendanceLabels);
    const addedCount = merged.length - beforeCount;
    setFormState((prev) => ({
      ...prev,
      pesertaList: merged,
    }));
    showToast(
      addedCount > 0
        ? `${addedCount} peserta dari presensi agenda disinkronkan ke daftar hadir.`
        : 'Seluruh peserta dari presensi agenda sudah tercatat dalam daftar hadir.',
      addedCount > 0 ? 'success' : 'info'
    );
  };

  const handleAddExternalAttendee = () => {
    const cleanName = externalName.trim();
    if (!cleanName) {
      showToast('Masukkan nama tamu atau peserta terlebih dahulu.', 'error');
      return;
    }
    if (formState.pesertaList.length >= MAX_NOTULENSI_ATTENDEES) {
      showToast(`Maksimal ${MAX_NOTULENSI_ATTENDEES} peserta hadir per notulensi.`, 'error');
      return;
    }
    const formatted = formatAttendeeLabel(cleanName, externalRole);
    if (isAttendeePresentInList(formState.pesertaList, formatted)) {
      showToast(`${cleanName} sudah tercantum dalam daftar hadir.`, 'info');
      return;
    }
    const key = normalizeAttendeeNameKey(formatted);
    if (key) dismissedAgendaKeysRef.current.delete(key);
    setFormState((prev) => ({
      ...prev,
      pesertaList: mergeUniqueAttendees(prev.pesertaList, [formatted]),
    }));
    setExternalName('');
    setExternalRole('');
  };

  const handleApplyBulkPaste = () => {
    const lines = bulkPasteText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setShowBulkPaste(false);
      return;
    }
    lines.forEach((l) => {
      const k = normalizeAttendeeNameKey(l);
      if (k) dismissedAgendaKeysRef.current.delete(k);
    });
    const beforeCount = formState.pesertaList.length;
    const merged = mergeUniqueAttendees(formState.pesertaList, lines);
    const added = merged.length - beforeCount;
    setFormState((prev) => ({
      ...prev,
      pesertaList: merged,
    }));
    setBulkPasteText('');
    setShowBulkPaste(false);
    showToast(`${added} nama peserta ditambahkan ke daftar hadir.`, 'success');
  };

  const handleRemoveAttendee = (idx: number) => {
    setFormState((prev) => {
      const target = prev.pesertaList[idx];
      if (target) {
        const key = normalizeAttendeeNameKey(target);
        if (key) dismissedAgendaKeysRef.current.add(key);
      }
      return {
        ...prev,
        pesertaList: prev.pesertaList.filter((_, i) => i !== idx),
      };
    });
  };

  const handleSyncSavedNotulensiAttendance = async (item: WorkspaceNotulensi) => {
    if (!user?.uid || !item.linked_agenda_id) return;
    const records = getCombinedAgendaAttendances(item.linked_agenda_id);
    const unsynced = diffUnsyncedAgendaAttendees(
      item.peserta_hadir || [],
      records,
      activeRosterMembers
    );
    if (unsynced.length === 0) {
      showToast('Daftar hadir notulensi sudah sinkron dengan presensi agenda.', 'info');
      return;
    }
    const merged = mergeUniqueAttendees(item.peserta_hadir || [], unsynced);
    setSyncingNotulensiId(item.id);
    try {
      await updateWorkspaceNotulensi({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        notulensiId: item.id,
        data: {
          ...item,
          peserta_hadir: merged,
        },
      });
      if (viewingNotulensi?.id === item.id) {
        setViewingNotulensi({ ...viewingNotulensi, peserta_hadir: merged });
      }
      showToast(
        `${unsynced.length} peserta baru dari presensi agenda disinkronkan ke notulensi.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan presensi agenda.', 'error');
    } finally {
      setSyncingNotulensiId(null);
    }
  };

  const handleAddRtlRow = () => {
    setFormState((prev) => ({
      ...prev,
      tindak_lanjut: [
        ...prev.tindak_lanjut,
        { tugas: '', penanggung_jawab: '', tenggat: '', status: 'Belum' },
      ],
    }));
  };

  const handleUpdateRtlRow = (
    idx: number,
    patch: Partial<WorkspaceNotulensiFollowUp>
  ) => {
    setFormState((prev) => ({
      ...prev,
      tindak_lanjut: prev.tindak_lanjut.map((row, i) =>
        i === idx ? { ...row, ...patch } : row
      ),
    }));
  };

  const handleRemoveRtlRow = (idx: number) => {
    setFormState((prev) => ({
      ...prev,
      tindak_lanjut: prev.tindak_lanjut.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveNotulensi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) {
      showToast('Sesi pengguna tidak ditemukan. Silakan masuk ulang.', 'error');
      return;
    }
    if (
      !formState.judul_rapat.trim() ||
      !formState.pimpinan_rapat.trim() ||
      !formState.notulis_nama.trim() ||
      !formState.pembahasan.trim()
    ) {
      showToast(
        'Judul rapat, pimpinan rapat, notulis, dan isi pembahasan wajib diisi.',
        'error'
      );
      return;
    }

    const peserta_hadir = mergeUniqueAttendees([], formState.pesertaList);
    const keputusan_rapat = formState.keputusanText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      judul_rapat: formState.judul_rapat.trim(),
      jenis_rapat: formState.jenis_rapat.trim() || 'Rapat Harian',
      tanggal: formState.tanggal || new Date().toISOString().slice(0, 10),
      waktu_mulai: formState.waktu_mulai.trim(),
      waktu_selesai: formState.waktu_selesai.trim(),
      tempat: formState.tempat.trim(),
      pimpinan_rapat: formState.pimpinan_rapat.trim(),
      notulis_nama: formState.notulis_nama.trim(),
      linked_agenda_id: formState.linked_agenda_id.trim(),
      linked_agenda_title: formState.linked_agenda_title.trim(),
      peserta_hadir,
      pembahasan: formState.pembahasan.trim(),
      keputusan_rapat,
      tindak_lanjut: formState.tindak_lanjut.filter((r) => r.tugas.trim()),
      status: formState.status,
    };

    const actor = {
      uid: user.uid,
      actorName: userData?.displayName || user.email || 'Pengurus',
      actorEmail: user.email,
    };
    const roleWorkspace = capability.roleWorkspace || 'SEKRETARIS';

    setIsSaving(true);
    try {
      if (editingNotulensi) {
        await updateWorkspaceNotulensi({
          workspace,
          roleWorkspace,
          actor,
          notulensiId: editingNotulensi.id,
          data: payload,
        });
        showToast('Notulensi rapat berhasil diperbarui.', 'success');
      } else {
        await createWorkspaceNotulensi({
          workspace,
          roleWorkspace,
          actor,
          data: payload,
        });
        showToast('Notulensi rapat berhasil dicatat ke arsip Sekretaris.', 'success');
      }
      setIsFormOpen(false);
      setEditingNotulensi(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan notulensi rapat.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyWaSummary = async (item: WorkspaceNotulensi) => {
    const keputusanLines =
      item.keputusan_rapat && item.keputusan_rapat.length > 0
        ? item.keputusan_rapat.map((k, idx) => `${idx + 1}. ${k}`).join('\n')
        : '-';
    const rtlLines =
      item.tindak_lanjut && item.tindak_lanjut.length > 0
        ? item.tindak_lanjut
            .map(
              (r, idx) =>
                `${idx + 1}. ${r.tugas} (PJ: ${r.penanggung_jawab || '-'}${
                  r.tenggat ? `, Tenggat: ${r.tenggat}` : ''
                } · ${r.status})`
            )
            .join('\n')
        : '-';

    const attendeeLines =
      item.peserta_hadir && item.peserta_hadir.length > 0
        ? item.peserta_hadir.map((p, idx) => `${idx + 1}. ${p}`).join('\n')
        : '-';

    const text = [
      `*NOTULENSI ${item.jenis_rapat.toUpperCase()}*`,
      `*${workspace.tingkatan} ${workspace.banom} ${workspace.nama_lembaga}*`,
      ``,
      `Judul: *${item.judul_rapat}*`,
      `Tanggal: ${toReadableDateString(item.tanggal)}${
        item.waktu_mulai ? ` (${item.waktu_mulai}${item.waktu_selesai ? ` - ${item.waktu_selesai}` : ''} WIB)` : ''
      }`,
      `Tempat: ${item.tempat || '-'}`,
      `Pimpinan Rapat: ${item.pimpinan_rapat}`,
      `Notulis: ${item.notulis_nama}`,
      `Total Hadir: ${item.peserta_hadir?.length || 0} orang`,
      ``,
      `*Daftar Hadir:*`,
      attendeeLines,
      ``,
      `*Pokok Pembahasan:*`,
      item.pembahasan,
      ``,
      `*Keputusan Rapat:*`,
      keputusanLines,
      ``,
      `*Rencana Tindak Lanjut:*`,
      rtlLines,
    ].join('\n');

    const ok = await copyToClipboard(text);
    if (ok) {
      showToast('Ringkasan notulensi berhasil disalin untuk WhatsApp.', 'success');
    } else {
      showToast('Gagal menyalin ke clipboard browser.', 'error');
    }
  };

  const handleExportPdf = (item: WorkspaceNotulensi) => {
    try {
      const filename = downloadNotulensiPdf({ workspace, notulensi: item });
      showToast(`Mengunduh ${filename}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengekspor PDF notulensi.', 'error');
    }
  };

  const handleConfirmDelete = async (item: WorkspaceNotulensi) => {
    if (!user?.uid) return;
    try {
      await deleteWorkspaceNotulensi({
        workspace,
        roleWorkspace: capability.roleWorkspace || 'SEKRETARIS',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        notulensi: item,
      });
      setConfirmDeleteId(null);
      if (viewingNotulensi?.id === item.id) {
        setViewingNotulensi(null);
      }
      showToast('Notulensi rapat dihapus dari arsip.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus notulensi.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Switcher inside Sekretaris */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('persuratan')}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer',
              subTab === 'persuratan'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]'
            )}
          >
            <BookOpen size={14} />
            <span>Persuratan &amp; Agenda</span>
            <span className="tabular-nums opacity-85">
              ({lettersOut.length + lettersInCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('notulensi')}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer',
              subTab === 'notulensi'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]'
            )}
          >
            <ClipboardList size={14} />
            <span>Notulensi Rapat &amp; Diskusi</span>
            <span className="tabular-nums opacity-85">({notulensiList.length})</span>
          </button>
        </div>

        {canCreateNotulensi && (
          <button
            type="button"
            onClick={() => {
              setSubTab('notulensi');
              openCreateModal();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            <Plus size={14} />
            <span>Catat Notulensi Rapat</span>
          </button>
        )}
      </div>

      {subTab === 'persuratan' ? (
        <>
          {/* Pedoman Kesekretariatan & Akses Persuratan Terkunci Tingkatan */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-[var(--border-main)] pb-4">
              <div className="space-y-1.5 min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <Lock size={12} />
                  <span>
                    {capability.isDeveloperFullControl
                      ? `Kendali Penuh Developer · Kode Organisasi ${pedoman.kodeOrganisasi}`
                      : `Kewenangan Sekretaris Induk · ${pedoman.pedomanTitle}`}
                  </span>
                </p>
                <h3 className="text-base sm:text-lg font-black text-[var(--text-main)]">
                  Kesekretariatan &amp; Tata Persuratan Resmi ({workspace.tingkatan} {workspace.banom})
                </h3>
                <p className="text-xs text-[var(--text-muted)] max-w-2xl">
                  {capability.isDeveloperFullControl
                    ? 'Developer memiliki kendali penuh pembuatan, pengesahan, notulensi, dan arsip persuratan sesuai pedoman resmi PP IPNU/IPPNU.'
                    : capability.canManageLettersLockedTier
                      ? pedoman.tupoksiSekretaris
                      : 'Mode Hanya Lihat pada arsip kesekretariatan. Penerbitan surat resmi dikelola Sekretaris Induk dan disahkan Ketua.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {capability.canManageLettersLockedTier && (
                  <button
                    type="button"
                    onClick={() => navigate('/templates')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <FileText size={14} />
                    <span>
                      {capability.isDeveloperFullControl
                        ? `Buat Surat (${workspace.tingkatan})`
                        : `Buat Surat (${workspace.tingkatan} Terkunci)`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/surat-keluar')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] whitespace-nowrap cursor-pointer"
                >
                  <Send size={13} />
                  <span className="tabular-nums">Surat Keluar ({lettersOut.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/surat-masuk')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] whitespace-nowrap cursor-pointer"
                >
                  <Inbox size={13} />
                  <span className="tabular-nums">Surat Masuk ({lettersInCount})</span>
                </button>
              </div>
            </div>

            {/* Standar Administrasi PP IPNU / IPPNU */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Format Penomoran Surat Baku ({workspace.banom})
                </p>
                <p className="text-xs font-mono font-bold text-[var(--text-main)] break-all">
                  {pedoman.letterFormatFormula}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Kode Indeks Organisasi {workspace.banom}:{' '}
                  <strong className="font-mono text-[var(--text-main)]">{pedoman.kodeOrganisasi}</strong>
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Standar Ukuran Kertas Administrasi ({workspace.banom})
                </p>
                <p className="text-xs font-semibold text-[var(--text-main)] leading-relaxed">
                  {pedoman.paperRuleSummary}
                </p>
              </div>
            </div>

            {/* Klasifikasi Surat Resmi (A, B, C) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {OFFICIAL_LETTER_CLASSIFICATIONS.map((cls) => (
                <div
                  key={cls.code}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1"
                >
                  <p className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                    {cls.label}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    {cls.description}
                  </p>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-[var(--text-muted)] pt-1">
              <span className="font-bold text-[var(--text-main)]">
                Kode Indeks Khusus ({workspace.banom}):{' '}
              </span>
              {pedoman.specialLetterCodes.map((c) => c.code).join(' · ')}
            </div>
          </div>

          {/* Buku Agenda Surat Keluar Ruang Kerja */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <BookOpen size={17} className="text-emerald-500" />
                  <span>Buku Agenda Surat Keluar Pimpinan</span>
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Terintegrasi otomatis dengan lampiran Bab IV Kompilasi LPJ Akhir Masa Khidmat.
                </p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  value={searchLetter}
                  onChange={(e) => setSearchLetter(e.target.value)}
                  placeholder="Cari nomor surat, perihal, atau tujuan..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Nomor Surat</th>
                    <th className="py-2.5 px-3">Perihal</th>
                    <th className="py-2.5 px-3">Tujuan</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  {filteredLettersOut.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                        Belum ada surat keluar yang tercatat untuk ruang kerja ini.
                      </td>
                    </tr>
                  ) : (
                    filteredLettersOut.map((l) => (
                      <tr key={l.id} className="hover:bg-[var(--bg-app)]/60 transition-colors">
                        <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                          {toReadableDateString(l.tanggal)}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[var(--text-main)] whitespace-nowrap">
                          {safeRenderText(l.nomorSurat)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[var(--text-main)]">
                          {safeRenderText(l.perihal)}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-muted)]">
                          {safeRenderText(l.tujuan, '-')}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          {safeRenderText(l.status, 'Tercatat')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ringkasan Administrasi Rapat & Notulensi */}
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <Calendar size={17} className="text-sky-500" />
                  <span>Agenda Rapat &amp; Ketetapan Administrasi Terbaru</span>
                </h3>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {agendas.length} agenda kegiatan · {policies.length} ketetapan rapat · {notulensiList.length} notulensi tercatat.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('notulensi')}
                  className="px-3.5 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-bold cursor-pointer"
                >
                  Buka Buku Notulensi
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/agenda')}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold cursor-pointer"
                >
                  Buka Modul Agenda
                </button>
              </div>
            </div>

            {recentAgendas.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-3">
                Belum ada agenda kegiatan atau rapat yang tertaut ke ruang kerja ini.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-main)] rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)]">
                {recentAgendas.map((ag) => (
                  <div
                    key={ag.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--text-main)] truncate">
                        {safeRenderText(ag.title)}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Pelaksana: {safeRenderText(ag.unit_bidang, 'Pengurus Harian')}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {toReadableDateString(ag.date)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* NOTULENSI RAPAT & DISKUSI PANEL */
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
            <div className="space-y-1">
              <h3 className="text-base sm:text-lg font-black text-[var(--text-main)] flex items-center gap-2">
                <ClipboardList size={18} className="text-emerald-500" />
                <span>Buku Notulensi Rapat &amp; Diskusi Pimpinan</span>
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Catat setiap hasil rapat, forum diskusi bidang, peserta hadir, keputusan rapat, serta Rencana Tindak Lanjut (RTL).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  value={searchNotulensi}
                  onChange={(e) => setSearchNotulensi(e.target.value)}
                  placeholder="Cari judul, notulis, pembahasan..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)]"
              >
                <option value="Semua">Semua Status</option>
                <option value="Draft">Draft</option>
                <option value="Final">Final</option>
              </select>

              {canCreateNotulensi && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Catat Notulensi</span>
                </button>
              )}
            </div>
          </div>

          {filteredNotulensi.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-main)] bg-[var(--bg-app)] p-8 text-center space-y-2">
              <ClipboardList size={28} className="mx-auto text-[var(--text-muted)] opacity-60" />
              <p className="text-sm font-bold text-[var(--text-main)]">
                Belum Ada Notulensi Tercatat
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                Dokumentasikan jalannya rapat pleno, BPH, maupun diskusi departemen agar setiap keputusan dan tugas tindak lanjut tersimpan rapi.
              </p>
              {canCreateNotulensi && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Mulai Catat Notulensi</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNotulensi.map((item) => {
                const rtlTotal = item.tindak_lanjut?.length || 0;
                const rtlDone =
                  item.tindak_lanjut?.filter((r) => r.status === 'Selesai').length || 0;
                const isConfirming = confirmDeleteId === item.id;
                const cardAgendaRecords = item.linked_agenda_id
                  ? getCombinedAgendaAttendances(item.linked_agenda_id)
                  : [];
                const cardUnsynced = item.linked_agenda_id
                  ? diffUnsyncedAgendaAttendees(
                      item.peserta_hadir || [],
                      cardAgendaRecords,
                      activeRosterMembers
                    )
                  : [];

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3 hover:border-emerald-500/40 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-md font-bold',
                              item.status === 'Final'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            )}
                          >
                            {item.status}
                          </span>
                          <span className="font-semibold text-sky-600 dark:text-sky-400">
                            {item.jenis_rapat}
                          </span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {toReadableDateString(item.tanggal)}
                            {item.waktu_mulai
                              ? ` · ${item.waktu_mulai}${item.waktu_selesai ? `–${item.waktu_selesai}` : ''} WIB`
                              : ''}
                          </span>
                        </div>
                        <h4 className="text-sm sm:text-base font-black text-[var(--text-main)]">
                          {safeRenderText(item.judul_rapat)}
                        </h4>
                        <p className="text-xs text-[var(--text-muted)]">
                          Pimpinan: <strong className="text-[var(--text-main)]">{item.pimpinan_rapat}</strong> · Notulis:{' '}
                          <strong className="text-[var(--text-main)]">{item.notulis_nama}</strong>
                          {item.tempat ? ` · ${item.tempat}` : ''}
                        </p>
                        {item.linked_agenda_title && (
                          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                            Agenda Tertaut: {item.linked_agenda_title}
                            {cardAgendaRecords.length > 0
                              ? ` · ${cardAgendaRecords.length} presensi agenda`
                              : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)]">
                          <Users size={12} />
                          {item.peserta_hadir?.length || 0} hadir
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)]">
                          <CheckCircle2 size={12} />
                          {item.keputusan_rapat?.length || 0} keputusan
                        </span>
                        {rtlTotal > 0 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)]">
                            RTL {rtlDone}/{rtlTotal}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-muted)] line-clamp-2 whitespace-pre-line">
                      {item.pembahasan}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setViewingNotulensi(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-emerald-500/10 text-xs font-semibold text-[var(--text-main)] cursor-pointer"
                        >
                          <Eye size={13} />
                          <span>Detail</span>
                        </button>
                        {cardUnsynced.length > 0 && canModifyNotulensi(item) && (
                          <button
                            type="button"
                            disabled={syncingNotulensiId === item.id}
                            onClick={() => handleSyncSavedNotulensiAttendance(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw
                              size={12}
                              className={syncingNotulensiId === item.id ? 'animate-spin' : ''}
                            />
                            <span className="tabular-nums">
                              Sinkron Presensi (+{cardUnsynced.length})
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExportPdf(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-emerald-500/10 text-xs font-semibold text-[var(--text-main)] cursor-pointer"
                        >
                          <Download size={13} />
                          <span>Unduh PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyWaSummary(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-emerald-500/10 text-xs font-semibold text-[var(--text-main)] cursor-pointer"
                        >
                          <Copy size={13} />
                          <span>Salin WA</span>
                        </button>
                      </div>

                      {canModifyNotulensi(item) && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:text-emerald-600 text-xs font-semibold cursor-pointer"
                          >
                            <Edit3 size={13} />
                            <span>Edit</span>
                          </button>

                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 size={13} />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Detail Notulensi Modal */}
      {viewingNotulensi && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 max-h-[90dvh] overflow-y-auto shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-md font-bold',
                      viewingNotulensi.status === 'Final'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    )}
                  >
                    {viewingNotulensi.status}
                  </span>
                  <span className="font-bold text-sky-600 dark:text-sky-400">
                    {viewingNotulensi.jenis_rapat}
                  </span>
                </div>
                <h4 className="text-lg font-black text-[var(--text-main)]">
                  {viewingNotulensi.judul_rapat}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setViewingNotulensi(null)}
                className="p-2 rounded-xl border border-[var(--border-main)] hover:bg-[var(--bg-app)] cursor-pointer"
                aria-label="Tutup detail notulensi"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4">
              <div>
                <p className="text-[var(--text-muted)]">Hari / Tanggal &amp; Waktu</p>
                <p className="font-bold text-[var(--text-main)] tabular-nums">
                  {toReadableDateString(viewingNotulensi.tanggal)}
                  {viewingNotulensi.waktu_mulai
                    ? ` · ${viewingNotulensi.waktu_mulai}${
                        viewingNotulensi.waktu_selesai ? ` - ${viewingNotulensi.waktu_selesai}` : ''
                      } WIB`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Tempat / Media</p>
                <p className="font-bold text-[var(--text-main)]">{viewingNotulensi.tempat || '-'}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Pimpinan Rapat</p>
                <p className="font-bold text-[var(--text-main)]">{viewingNotulensi.pimpinan_rapat}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Notulis</p>
                <p className="font-bold text-[var(--text-main)]">{viewingNotulensi.notulis_nama}</p>
              </div>
              {viewingNotulensi.linked_agenda_title && (
                <div className="sm:col-span-2">
                  <p className="text-[var(--text-muted)]">Agenda Tertaut</p>
                  <p className="font-bold text-emerald-600 dark:text-emerald-400">
                    {viewingNotulensi.linked_agenda_title}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
                  Daftar Hadir Peserta Rapat
                </h5>
                <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {viewingNotulensi.peserta_hadir?.length || 0} orang hadir
                </span>
              </div>

              {viewingNotulensi.linked_agenda_id && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                      <UserCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
                      <span>Integrasi Presensi Agenda</span>
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {detailAgendaMatchMap.size} peserta tercatat di presensi Agenda
                      {detailUnsyncedAttendees.length > 0
                        ? ` · ${detailUnsyncedAttendees.length} peserta baru belum masuk notulensi`
                        : ' · Sudah sinkron dengan daftar hadir notulensi'}
                    </p>
                  </div>
                  {detailUnsyncedAttendees.length > 0 && canModifyNotulensi(viewingNotulensi) && (
                    <button
                      type="button"
                      disabled={syncingNotulensiId === viewingNotulensi.id}
                      onClick={() => handleSyncSavedNotulensiAttendance(viewingNotulensi)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        size={12}
                        className={syncingNotulensiId === viewingNotulensi.id ? 'animate-spin' : ''}
                      />
                      <span>Sinkronkan +{detailUnsyncedAttendees.length} Presensi</span>
                    </button>
                  )}
                </div>
              )}

              {viewingNotulensi.peserta_hadir && viewingNotulensi.peserta_hadir.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 px-3 w-12">No</th>
                        <th className="py-2 px-3">Nama Peserta</th>
                        <th className="py-2 px-3">Jabatan / Unsur</th>
                        <th className="py-2 px-3">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {viewingNotulensi.peserta_hadir.map((p, i) => {
                        const parsed = parseAttendeeLabel(p);
                        const agendaMeta = detailAgendaMatchMap.get(
                          normalizeAttendeeNameKey(p)
                        );
                        return (
                          <tr key={`${p}-${i}`}>
                            <td className="py-2 px-3 tabular-nums text-[var(--text-muted)]">
                              {i + 1}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[var(--text-main)]">
                              {parsed.nama}
                            </td>
                            <td className="py-2 px-3 text-[var(--text-muted)]">
                              {parsed.unsur || '-'}
                            </td>
                            <td className="py-2 px-3 font-semibold text-emerald-600 dark:text-emerald-400">
                              {agendaMeta ? `Hadir · ${agendaMeta.methodLabel}` : 'Hadir'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Tidak ada daftar hadir tercatat.</p>
              )}
            </div>

            <div className="space-y-1.5">
              <h5 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
                Pokok Pembahasan &amp; Diskusi
              </h5>
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 text-xs leading-relaxed whitespace-pre-line text-[var(--text-main)]">
                {viewingNotulensi.pembahasan}
              </div>
            </div>

            <div className="space-y-1.5">
              <h5 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
                Poin Keputusan Rapat ({viewingNotulensi.keputusan_rapat?.length || 0})
              </h5>
              {viewingNotulensi.keputusan_rapat && viewingNotulensi.keputusan_rapat.length > 0 ? (
                <ol className="list-decimal pl-5 space-y-1 text-xs text-[var(--text-main)]">
                  {viewingNotulensi.keputusan_rapat.map((k, idx) => (
                    <li key={idx}>{k}</li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Belum ada poin keputusan terpisah.</p>
              )}
            </div>

            {viewingNotulensi.tindak_lanjut && viewingNotulensi.tindak_lanjut.length > 0 && (
              <div className="space-y-1.5">
                <h5 className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
                  Rencana Tindak Lanjut (RTL)
                </h5>
                <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 px-3">Tugas / Tindak Lanjut</th>
                        <th className="py-2 px-3">Penanggung Jawab</th>
                        <th className="py-2 px-3">Tenggat</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {viewingNotulensi.tindak_lanjut.map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-semibold">{r.tugas}</td>
                          <td className="py-2 px-3">{r.penanggung_jawab || '-'}</td>
                          <td className="py-2 px-3 tabular-nums">{r.tenggat || '-'}</td>
                          <td className="py-2 px-3 font-bold text-emerald-600 dark:text-emerald-400">
                            {r.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => handleCopyWaSummary(viewingNotulensi)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold cursor-pointer"
              >
                <Copy size={14} />
                <span>Salin Ringkasan WA</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportPdf(viewingNotulensi)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Download size={14} />
                <span>Unduh PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Notulensi Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveNotulensi}
            className="w-full max-w-3xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-main)] pb-3">
              <div>
                <h4 className="text-base sm:text-lg font-black text-[var(--text-main)]">
                  {editingNotulensi ? 'Edit Notulensi Rapat / Diskusi' : 'Catat Notulensi Rapat / Diskusi'}
                </h4>
                <p className="text-xs text-[var(--text-muted)]">
                  {workspace.tingkatan} {workspace.banom} {workspace.nama_lembaga}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-2 rounded-xl border border-[var(--border-main)] hover:bg-[var(--bg-app)] cursor-pointer"
                aria-label="Tutup form notulensi"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2 space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Tautkan Agenda Rapat (Opsional · Otomatis Sinkron Presensi)
                </label>
                <select
                  value={formState.linked_agenda_id}
                  onChange={(e) => handleAgendaSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                >
                  <option value="">-- Tidak tertaut ke agenda tertentu --</option>
                  {allAvailableAgendas.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.date ? `${toReadableDateString(ag.date)} · ` : ''}
                      {ag.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Judul Rapat / Diskusi <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formState.judul_rapat}
                  onChange={(e) => setFormState({ ...formState, judul_rapat: e.target.value })}
                  placeholder="Contoh: Rapat BPH Persiapan Konferensi & Makesta Raya"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">Jenis Forum</label>
                <select
                  value={formState.jenis_rapat}
                  onChange={(e) => setFormState({ ...formState, jenis_rapat: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                >
                  {JENIS_RAPAT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">Tanggal Rapat</label>
                <input
                  type="date"
                  required
                  value={formState.tanggal}
                  onChange={(e) => setFormState({ ...formState, tanggal: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">Waktu Mulai – Selesai</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="time"
                    value={formState.waktu_mulai}
                    onChange={(e) => setFormState({ ...formState, waktu_mulai: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                  />
                  <input
                    type="time"
                    value={formState.waktu_selesai}
                    onChange={(e) => setFormState({ ...formState, waktu_selesai: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">Tempat / Media Rapat</label>
                <input
                  type="text"
                  value={formState.tempat}
                  onChange={(e) => setFormState({ ...formState, tempat: e.target.value })}
                  placeholder="Kantor PC / Aula Sekolah / Google Meet"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              <datalist id="notulensi-roster-names">
                {activeRosterMembers.map((m) => (
                  <option key={m.id} value={m.nama}>
                    {m.jabatan ? `${m.nama} — ${m.jabatan}` : m.nama}
                  </option>
                ))}
              </datalist>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Pimpinan Rapat <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  list="notulensi-roster-names"
                  value={formState.pimpinan_rapat}
                  onChange={(e) => setFormState({ ...formState, pimpinan_rapat: e.target.value })}
                  placeholder="Nama pemimpin rapat"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Notulis <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  list="notulensi-roster-names"
                  value={formState.notulis_nama}
                  onChange={(e) => setFormState({ ...formState, notulis_nama: e.target.value })}
                  placeholder="Nama pencatat notulensi"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              {/* Daftar Hadir Rapat Terstruktur */}
              <div className="sm:col-span-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] divide-y divide-[var(--border-main)] overflow-hidden">
                {/* Header & Batch Actions */}
                <div className="p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-[var(--text-main)]">
                          Daftar Hadir Rapat
                        </span>
                        <span className="text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formState.pesertaList.length} hadir
                        </span>
                        {activeRosterMembers.length > 0 && (
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            ({checkedSkCount}/{activeRosterMembers.length} pengurus SP)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Centang pengurus SP yang hadir, impor presensi QR agenda, atau tambahkan peserta eksternal.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeRosterMembers.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={handleMarkPengurusHarian}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] cursor-pointer"
                        >
                          Tandai Pengurus Harian
                        </button>
                        <button
                          type="button"
                          onClick={handleMarkAllSkMembers}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] cursor-pointer"
                        >
                          Tandai Semua SP
                        </button>
                      </>
                    )}
                    {formState.pesertaList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          formState.pesertaList.forEach((p) => {
                            const k = normalizeAttendeeNameKey(p);
                            if (k) dismissedAgendaKeysRef.current.add(k);
                          });
                          setFormState((prev) => ({ ...prev, pesertaList: [] }));
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer ml-auto"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  {formState.linked_agenda_id && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          <UserCheck size={13} />
                          <span>
                            Terhubung ke Presensi Agenda · {linkedAgendaAttendanceLabels.length} presensi tercatat
                          </span>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={autoSyncAgenda}
                            onChange={(e) => setAutoSyncAgenda(e.target.checked)}
                            className="h-3.5 w-3.5 rounded accent-emerald-600"
                          />
                          <span>Sinkron otomatis peserta yang baru presensi di Agenda</span>
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={handleImportFromAgendaAttendance}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <RefreshCw size={12} />
                        <span>Sinkronkan Sekarang</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Checklist Pengurus SP */}
                {activeRosterMembers.length > 0 && (
                  <div className="divide-y divide-[var(--border-main)]">
                    <div className="p-2.5 grid grid-cols-1 sm:grid-cols-[1fr_190px] gap-2 bg-[var(--bg-card)]/40">
                      <div className="relative">
                        <Search
                          size={13}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        />
                        <input
                          type="text"
                          value={rosterSearch}
                          onChange={(e) => setRosterSearch(e.target.value)}
                          placeholder="Cari nama atau jabatan pengurus SP..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                        />
                      </div>
                      <select
                        value={rosterUnitFilter}
                        onChange={(e) => setRosterUnitFilter(e.target.value)}
                        aria-label="Filter unit bidang pengurus SP"
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)]"
                      >
                        {rosterUnitOptions.map((unit) => (
                          <option key={unit} value={unit}>
                            {unit === 'Semua' ? 'Semua Unit / Bidang' : unit}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="max-h-52 overflow-y-auto divide-y divide-[var(--border-main)]">
                      {filteredRosterMembers.length === 0 ? (
                        <p className="px-3.5 py-4 text-center text-[11px] text-[var(--text-muted)]">
                          Tidak ada pengurus SP yang cocok dengan pencarian atau filter bidang.
                        </p>
                      ) : (
                        filteredRosterMembers.map((member) => {
                          const isChecked = isAttendeePresentInList(
                            formState.pesertaList,
                            member.nama
                          );
                          return (
                            <label
                              key={member.id}
                              className={cn(
                                'flex items-center gap-3 px-3.5 py-2 cursor-pointer transition-colors hover:bg-[var(--bg-card)]/60',
                                isChecked && 'bg-emerald-500/8'
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleRosterMember(member)}
                                className="h-4 w-4 rounded accent-emerald-600 shrink-0 cursor-pointer"
                              />
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-[var(--text-main)]">
                                  {member.nama}
                                </span>
                                {member.jabatan && (
                                  <span className="text-[var(--text-muted)]">
                                    {' '}
                                    · {member.jabatan}
                                  </span>
                                )}
                              </div>
                              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)] shrink-0 max-w-[170px] truncate">
                                {member.unit_bidang || 'Pengurus'}
                              </span>
                              <span
                                className={cn(
                                  'text-[11px] font-bold w-10 text-right shrink-0',
                                  isChecked
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-[var(--text-muted)] opacity-50'
                                )}
                              >
                                {isChecked ? 'Hadir' : '—'}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Tambah Tamu / Peserta Non-SP */}
                <div className="p-3 space-y-2 bg-[var(--bg-card)]/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[var(--text-main)]">
                      Tambah Peserta Eksternal / Tamu Undangan
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowBulkPaste((v) => !v)}
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {showBulkPaste ? 'Tutup input massal' : 'Tempel banyak nama'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                    <input
                      type="text"
                      value={externalName}
                      onChange={(e) => setExternalName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddExternalAttendee();
                        }
                      }}
                      placeholder="Nama tamu / peserta non-SP..."
                      className="px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                    />
                    <input
                      type="text"
                      value={externalRole}
                      onChange={(e) => setExternalRole(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddExternalAttendee();
                        }
                      }}
                      placeholder="Jabatan / Unsur (mis. Pembina, PAC, Tamu)"
                      className="px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                    />
                    <button
                      type="button"
                      onClick={handleAddExternalAttendee}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <UserPlus size={13} />
                      <span>Tambah</span>
                    </button>
                  </div>

                  {showBulkPaste && (
                    <div className="pt-1 space-y-1.5">
                      <textarea
                        rows={3}
                        value={bulkPasteText}
                        onChange={(e) => setBulkPasteText(e.target.value)}
                        placeholder="Tempel daftar nama (1 baris per peserta, mis. Ahmad Fauzi (Ketua PAC))"
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleApplyBulkPaste}
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Tambahkan ke Daftar Hadir
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Lembar Daftar Hadir Tercatat */}
                <div>
                  <div className="px-3.5 py-2 flex items-center justify-between bg-[var(--bg-card)]/60 border-b border-[var(--border-main)]">
                    <span className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                      Lembar Daftar Hadir Tercatat
                    </span>
                    <span className="text-[11px] font-bold tabular-nums text-[var(--text-main)]">
                      {formState.pesertaList.length} Orang
                    </span>
                  </div>
                  {formState.pesertaList.length === 0 ? (
                    <p className="px-3.5 py-4 text-center text-[11px] text-[var(--text-muted)]">
                      Belum ada peserta ditandai hadir. Centang pengurus SP di atas atau tambahkan tamu secara manual.
                    </p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="sticky top-0 bg-[var(--bg-card)] text-[10px] uppercase text-[var(--text-muted)] border-b border-[var(--border-main)]">
                          <tr>
                            <th className="py-1.5 px-3 w-10">No</th>
                            <th className="py-1.5 px-3">Nama Peserta</th>
                            <th className="py-1.5 px-3">Jabatan / Unsur</th>
                            <th className="py-1.5 px-3">Sumber</th>
                            <th className="py-1.5 px-3 w-12 text-right">Hapus</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-main)]">
                          {formState.pesertaList.map((entry, idx) => {
                            const parsed = parseAttendeeLabel(entry);
                            const nameKey = normalizeAttendeeNameKey(entry);
                            const agendaMeta = formAgendaMatchMap.get(nameKey);
                            const isSkMember = activeRosterNameKeys.has(nameKey);
                            const sourceLabel = agendaMeta
                              ? agendaMeta.methodLabel
                              : isSkMember
                                ? 'Pengurus SP'
                                : 'Manual / Tamu';
                            return (
                              <tr key={`${entry}-${idx}`}>
                                <td className="py-1.5 px-3 tabular-nums text-[var(--text-muted)]">
                                  {idx + 1}
                                </td>
                                <td className="py-1.5 px-3 font-semibold text-[var(--text-main)]">
                                  {parsed.nama}
                                </td>
                                <td className="py-1.5 px-3 text-[var(--text-muted)]">
                                  {parsed.unsur || '-'}
                                </td>
                                <td
                                  className={cn(
                                    'py-1.5 px-3 text-[11px] font-semibold',
                                    agendaMeta
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-[var(--text-muted)]'
                                  )}
                                >
                                  {sourceLabel}
                                </td>
                                <td className="py-1.5 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveAttendee(idx)}
                                    aria-label={`Hapus ${parsed.nama} dari daftar hadir`}
                                    className="p-1 rounded hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer"
                                  >
                                    <X size={13} />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Pokok Pembahasan &amp; Catatan Diskusi <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={5}
                  required
                  value={formState.pembahasan}
                  onChange={(e) => setFormState({ ...formState, pembahasan: e.target.value })}
                  placeholder="Tuliskan jalannya rapat, poin pandangan peserta diskusi, kendala yang dibahas, dan ringkasan materi..."
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="font-bold text-[var(--text-main)]">
                  Poin Keputusan / Kesimpulan Rapat (1 baris per keputusan)
                </label>
                <textarea
                  rows={3}
                  value={formState.keputusanText}
                  onChange={(e) => setFormState({ ...formState, keputusanText: e.target.value })}
                  placeholder="1. Disepakati pelaksanaan Makesta pada tanggal ...&#10;2. Pembentukan panitia kecil diketuai ..."
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)]"
                />
              </div>

              {/* Dynamic Rencana Tindak Lanjut */}
              <div className="sm:col-span-2 space-y-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-main)]">
                    Rencana Tindak Lanjut (RTL)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddRtlRow}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Tambah Tugas</span>
                  </button>
                </div>

                {formState.tindak_lanjut.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Belum ada daftar tugas tindak lanjut. Klik &ldquo;Tambah Tugas&rdquo; bila diperlukan.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {formState.tindak_lanjut.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-2"
                      >
                        <input
                          type="text"
                          value={row.tugas}
                          onChange={(e) => handleUpdateRtlRow(idx, { tugas: e.target.value })}
                          placeholder="Tugas / Aksi"
                          className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs"
                        />
                        <input
                          type="text"
                          value={row.penanggung_jawab}
                          onChange={(e) =>
                            handleUpdateRtlRow(idx, { penanggung_jawab: e.target.value })
                          }
                          placeholder="Penanggung Jawab"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs"
                        />
                        <input
                          type="date"
                          value={row.tenggat || ''}
                          onChange={(e) => handleUpdateRtlRow(idx, { tenggat: e.target.value })}
                          className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs"
                        />
                        <select
                          value={row.status}
                          onChange={(e) =>
                            handleUpdateRtlRow(idx, {
                              status: e.target.value as 'Belum' | 'Proses' | 'Selesai',
                            })
                          }
                          className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold"
                        >
                          <option value="Belum">Belum</option>
                          <option value="Proses">Proses</option>
                          <option value="Selesai">Selesai</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveRtlRow(idx)}
                          className="sm:col-span-1 p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 flex justify-center cursor-pointer"
                          aria-label="Hapus baris RTL"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-main)]">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[var(--text-main)]">Status Dokumen:</span>
                  <select
                    value={formState.status}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        status: e.target.value as WorkspaceNotulensiStatus,
                      })
                    }
                    className="px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] font-bold text-[var(--text-main)]"
                  >
                    <option value="Draft">Draft (Masih Diedit)</option>
                    <option value="Final">Final (Disahkan Forum)</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="px-4 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? 'Menyimpan...' : editingNotulensi ? 'Simpan Perubahan' : 'Simpan Notulensi'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default WorkspaceSecretariat;
