import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  Link2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { isAdminOrDeveloper } from '../../utils/rbac';
import { decryptMemberRecord } from '../../utils/memberUserSync';
import {
  createWorkspaceWithMembers,
  resolveSkEntriesToAccounts,
  type MatchedSkEntry,
  type UserAccountCandidate,
} from '../../services/workspaceService';
import {
  extractPdfText,
  isValidSkStructureEntry,
  parseSkText,
  type LookupMemberCandidate,
} from '../../utils/skParser';
import { IPNU_ZONES, IPPNU_ZONES, SHARED_PC_COORDS } from '../../constants/zones';
import {
  computeDefaultSkEndDate,
  getMasaKhidmatYearsByTingkatan,
} from '../../utils/pedomanIpnuIppnu';
import { toISODateString } from '../../utils/dateUtils';
import { uploadDocumentFile } from '../../utils/uploadUtils';
import { validateSkKepengurusanFile } from '../../utils/documentValidation';
import { isNonCadrePatronPosition } from '../../utils/workspaceRosterUtils';
import {
  inferKecamatanAndKoorzonFromWorkspace,
  normalizePkEntityName,
} from '../../utils/pkWorkspaceSync';
import {
  findActiveWorkspaceForInstitution,
  findDuplicateWorkspaceForSp,
  normalizeSpNumberKey,
} from '../../utils/spWorkspaceUniqueness';
import type {
  Workspace,
  WorkspaceBanom,
  WorkspaceRole,
  WorkspaceTingkatan,
} from '../../types/workspace';

export interface SkPublisherPreset {
  master_pk_id?: string;
  banom?: WorkspaceBanom;
  tingkatan?: WorkspaceTingkatan;
  nama_lembaga?: string;
  zona_koorzon?: string;
  alamat?: string;
  lat?: number;
  lng?: number;
}

interface SkPublisherPanelProps {
  users?: UserAccountCandidate[];
  decryptedMembers?: LookupMemberCandidate[];
  initialPreset?: SkPublisherPreset | null;
  onPublished?: (workspaceId: string, namaLembaga: string) => void;
  onOpenExistingWorkspace?: (workspaceId: string) => void;
  onCancel?: () => void;
  compactHeader?: boolean;
}

export const SkPublisherPanel: React.FC<SkPublisherPanelProps> = ({
  users: propUsers,
  decryptedMembers: propMembers,
  initialPreset = null,
  onPublished,
  onOpenExistingWorkspace,
  onCancel,
  compactHeader = false,
}) => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();

  const [fetchedUsers, setFetchedUsers] = useState<UserAccountCandidate[]>([]);
  const [fetchedMembers, setFetchedMembers] = useState<LookupMemberCandidate[]>([]);
  const [existingWorkspaces, setExistingWorkspaces] = useState<Workspace[]>([]);
  const [orgSuggestions, setOrgSuggestions] = useState<
    Array<{
      master_pk_id?: string;
      nama: string;
      banom?: string;
      tingkatan?: string;
      zona?: string;
      kecamatan?: string;
      alamat?: string;
      lat?: number;
      lng?: number;
    }>
  >([]);
  const [matchedMasterPkId, setMatchedMasterPkId] = useState<string | undefined>(
    initialPreset?.master_pk_id
  );

  const todayIso = toISODateString(new Date());
  const [wsForm, setWsForm] = useState({
    banom: 'IPNU' as WorkspaceBanom,
    tingkatan: 'PAC' as WorkspaceTingkatan,
    nama_lembaga: '',
    zona_koorzon: 'Zona 1',
    kecamatan: '',
    nomor_sk: '',
    tgl_mulai_sk: todayIso,
    tgl_berakhir_sk: computeDefaultSkEndDate(todayIso, 'PAC'),
    alamat: '',
    lat: String(SHARED_PC_COORDS.lat),
    lng: String(SHARED_PC_COORDS.lng),
  });
  const [isEndDateManual, setIsEndDateManual] = useState(false);

  const [rawSkText, setRawSkText] = useState('');
  const [selectedSkPdfFile, setSelectedSkPdfFile] = useState<File | null>(null);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [matchedEntries, setMatchedEntries] = useState<MatchedSkEntry[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const isGlobalAdmin = isAdminOrDeveloper(role);
  const effectiveUsers = propUsers ?? fetchedUsers;
  const effectiveMembers = propMembers ?? fetchedMembers;

  useEffect(() => {
    if (!initialPreset) return;
    setIsEndDateManual(false);
    setMatchedMasterPkId(initialPreset.master_pk_id);
    setWsForm((prev) => {
      const nextTingkatan = initialPreset.tingkatan || prev.tingkatan;
      return {
        ...prev,
        banom: initialPreset.banom || prev.banom,
        tingkatan: nextTingkatan,
        nama_lembaga: initialPreset.nama_lembaga || prev.nama_lembaga,
        zona_koorzon: initialPreset.zona_koorzon || prev.zona_koorzon,
        alamat: initialPreset.alamat || prev.alamat,
        lat:
          typeof initialPreset.lat === 'number'
            ? String(initialPreset.lat)
            : prev.lat,
        lng:
          typeof initialPreset.lng === 'number'
            ? String(initialPreset.lng)
            : prev.lng,
        tgl_berakhir_sk: computeDefaultSkEndDate(prev.tgl_mulai_sk, nextTingkatan),
      };
    });
  }, [initialPreset]);

  useEffect(() => {
    if (!user?.uid || propUsers) return;
    const unsub = onSnapshot(
      query(collection(db, 'users'), limit(500)),
      (snap) => {
        setFetchedUsers(
          snap.docs.map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              uid: data.uid || d.id,
              email: data.email || '',
              displayName: data.displayName || data.nama || '',
              nama: data.nama || '',
              nomorIndukAnggota: data.nomorIndukAnggota || '',
              memberId: data.memberId || '',
              role: data.role || '',
            };
          })
        );
      },
      (err) => {
        console.warn('SK Publisher users read notice:', err?.message || err);
      }
    );
    return () => unsub();
  }, [user?.uid, propUsers]);

  useEffect(() => {
    if (!user?.uid || propMembers) return;
    const unsub = onSnapshot(
      query(collection(db, 'members'), limit(500)),
      (snap) => {
        const list = snap.docs
          .map((d) => decryptMemberRecord(d.data(), d.id))
          .filter(Boolean)
          .map((m: any) => ({
            id: m.id,
            namaLengkap: m.namaLengkap,
            nomorIndukAnggota: m.nomorIndukAnggota,
            niaPusat: m.niaPusat,
            niaCabang: m.niaCabang,
            email: m.email,
            userId: m.userId,
            organisasi: m.organisasi,
          }));
        setFetchedMembers(list);
      },
      () => {}
    );
    return () => unsub();
  }, [user?.uid, propMembers]);

  // Suggestions for target lembaga/wilayah from pks and pimpinan
  useEffect(() => {
    if (!user?.uid) return;
    const pkItems: typeof orgSuggestions = [];
    const pimItems: typeof orgSuggestions = [];

    const syncAll = () => {
      setOrgSuggestions([...pimItems, ...pkItems]);
    };

    const unsubPk = onSnapshot(
      query(collection(db, 'master_pk'), limit(500)),
      (snap) => {
        pkItems.length = 0;
        snap.docs.forEach((d) => {
          const data = d.data() || {};
          const nama = data.namaPk || data.namaPK || '';
          if (!nama) return;
          pkItems.push({
            master_pk_id: d.id,
            nama: String(nama),
            banom: data.organisasi,
            tingkatan: 'PK',
            zona: data.zona,
            kecamatan: data.kecamatan,
            alamat: data.alamat,
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lng: typeof data.lng === 'number' ? data.lng : undefined,
          });
        });
        syncAll();
      },
      () => {}
    );

    const unsubPim = onSnapshot(
      query(collection(db, 'pimpinan'), limit(500)),
      (snap) => {
        pimItems.length = 0;
        snap.docs.forEach((d) => {
          const data = d.data() || {};
          const nama = data.namaLembaga || data.nama || '';
          if (!nama) return;
          pimItems.push({
            nama: String(nama),
            banom: data.organisasi || data.banom,
            tingkatan: data.tingkat || data.tingkatan,
            zona: data.zona,
            alamat: data.alamatKantor || data.alamat,
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lng: typeof data.lng === 'number' ? data.lng : undefined,
          });
        });
        syncAll();
      },
      () => {}
    );

    const unsubWs = onSnapshot(
      query(collection(db, 'workspaces'), limit(500)),
      (snap) => {
        setExistingWorkspaces(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Workspace))
        );
      },
      () => {}
    );

    return () => {
      unsubPk();
      unsubPim();
      unsubWs();
    };
  }, [user?.uid]);

  const filteredSuggestions = useMemo(() => {
    return orgSuggestions.filter((item) => {
      if (item.banom && item.banom !== wsForm.banom) return false;
      if (item.tingkatan && item.tingkatan !== wsForm.tingkatan) return false;
      return true;
    });
  }, [orgSuggestions, wsForm.banom, wsForm.tingkatan]);

  const detectedMasterPk = useMemo(() => {
    if (wsForm.tingkatan !== 'PK') return null;
    const pkPool = orgSuggestions.filter(
      (s) => s.tingkatan === 'PK' && (!s.banom || s.banom === wsForm.banom)
    );
    if (matchedMasterPkId) {
      const byId = pkPool.find((s) => s.master_pk_id === matchedMasterPkId);
      if (byId) return byId;
    }
    const targetNorm = normalizePkEntityName(wsForm.nama_lembaga);
    if (!targetNorm) return null;
    return (
      pkPool.find((s) => {
        const sNorm = normalizePkEntityName(s.nama);
        if (!sNorm) return false;
        if (sNorm === targetNorm) return true;
        if (targetNorm.length >= 6 && sNorm.length >= 6) {
          return sNorm.includes(targetNorm) || targetNorm.includes(sNorm);
        }
        return false;
      }) || null
    );
  }, [orgSuggestions, wsForm.tingkatan, wsForm.banom, wsForm.nama_lembaga, matchedMasterPkId]);

  const allKecamatanOptions = useMemo(() => {
    const zones = wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
    return Array.from(new Set(zones.flatMap((z) => z.kecamatan))).sort();
  }, [wsForm.banom]);

  const matchedUserStats = useMemo(() => {
    const cadreEntries = matchedEntries.filter(
      (e) => !isNonCadrePatronPosition(e.jabatan, e.unit_bidang)
    );
    const linked = cadreEntries.filter((e) => Boolean(e.uid)).length;
    return { linked, total: cadreEntries.length };
  }, [matchedEntries]);

  const duplicateSpWorkspace = useMemo(
    () =>
      findDuplicateWorkspaceForSp({
        nomorSk: wsForm.nomor_sk,
        workspaces: existingWorkspaces,
      }),
    [wsForm.nomor_sk, existingWorkspaces]
  );

  const duplicateInstitutionWorkspace = useMemo(
    () =>
      findActiveWorkspaceForInstitution({
        banom: wsForm.banom,
        tingkatan: wsForm.tingkatan,
        nama_lembaga: wsForm.nama_lembaga,
        master_pk_id:
          wsForm.tingkatan === 'PK'
            ? detectedMasterPk?.master_pk_id || matchedMasterPkId || initialPreset?.master_pk_id
            : undefined,
        workspaces: existingWorkspaces,
      }),
    [
      wsForm.banom,
      wsForm.tingkatan,
      wsForm.nama_lembaga,
      detectedMasterPk?.master_pk_id,
      matchedMasterPkId,
      initialPreset?.master_pk_id,
      existingWorkspaces,
    ]
  );

  const runParseAndAutoMatch = (text: string) => {
    const parsed = parseSkText(text, {
      banomHint: wsForm.banom,
      decryptedMembers: effectiveMembers,
    });
    const resolved = resolveSkEntriesToAccounts(
      parsed.entries,
      effectiveUsers,
      effectiveMembers
    );
    setMatchedEntries(resolved.entries);
    setParseWarnings(parsed.warnings);
    setWsForm((prev) => {
      const nextBanom = parsed.metadata.banom || prev.banom;
      const nextTingkatan = parsed.metadata.tingkatan || prev.tingkatan;
      const nextNama = parsed.metadata.nama_lembaga || prev.nama_lembaga;
      const nextStart = parsed.metadata.tgl_mulai_sk || prev.tgl_mulai_sk;
      const nextEnd =
        parsed.metadata.tgl_berakhir_sk ||
        computeDefaultSkEndDate(nextStart, nextTingkatan);
      const inferredGeo =
        nextTingkatan === 'PK' && !prev.kecamatan
          ? inferKecamatanAndKoorzonFromWorkspace({
              banom: nextBanom,
              nama_lembaga: nextNama,
              alamat: prev.alamat,
              zona_koorzon: prev.zona_koorzon,
            })
          : null;
      return {
        ...prev,
        banom: nextBanom,
        tingkatan: nextTingkatan,
        nama_lembaga: nextNama,
        nomor_sk: parsed.metadata.nomor_sk || prev.nomor_sk,
        tgl_mulai_sk: nextStart,
        tgl_berakhir_sk: nextEnd,
        kecamatan: prev.kecamatan || inferredGeo?.kecamatan || '',
        zona_koorzon: inferredGeo?.zona || prev.zona_koorzon,
      };
    });
    setIsEndDateManual(Boolean(parsed.metadata.hasExplicitEndDate));
    return resolved;
  };

  const handleSkPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsingPdf(true);
    try {
      const check = await validateSkKepengurusanFile(file);
      if (!check.valid) {
        setSelectedSkPdfFile(null);
        showToast(check.error || 'File ditolak: bukan PDF SP Kepengurusan yang sah.', 'error');
        return;
      }
      setSelectedSkPdfFile(file);
      const text = check.extractedText ?? (await extractPdfText(file));
      setRawSkText(text);
      const resolved = runParseAndAutoMatch(text);
      showToast(
        `Terekstrak ${resolved.entries.length} pengurus (${resolved.matchedUsersCount} akun pengguna langsung tertaut otomatis).`,
        'success'
      );
    } catch (err: any) {
      setSelectedSkPdfFile(null);
      showToast('Gagal membaca file PDF SP: ' + (err?.message || 'error'), 'error');
    } finally {
      setParsingPdf(false);
    }
  };

  const handleParseText = () => {
    if (!rawSkText.trim()) {
      showToast('Tempel isi teks lampiran SP terlebih dahulu.', 'error');
      return;
    }
    const resolved = runParseAndAutoMatch(rawSkText);
    showToast(
      `Terbaca ${resolved.entries.length} pengurus · ${resolved.matchedUsersCount} akun tertaut otomatis.`,
      'success'
    );
  };

  const handleReMatchAll = () => {
    if (matchedEntries.length === 0) return;
    const resolved = resolveSkEntriesToAccounts(
      matchedEntries,
      effectiveUsers,
      effectiveMembers
    );
    setMatchedEntries(resolved.entries);
    showToast(
      `Pencocokan ulang selesai: ${resolved.matchedUsersCount} dari ${resolved.entries.length} pengurus tertaut akun.`,
      'success'
    );
  };

  const handleAddManualRow = () => {
    setMatchedEntries((prev) => [
      ...prev,
      {
        nama: '',
        jabatan: 'Anggota Departemen',
        unit_bidang: 'Departemen Organisasi',
        section_type: 'DEPARTEMEN',
        role_workspace: 'BPH_BIDANG',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        nia: '',
        member_id: '',
        match_confidence: 'unmatched',
        matchedBy: 'none',
      },
    ]);
  };

  const handleBindEntryUser = (rowIdx: number, selectedUid: string) => {
    const target = effectiveUsers.find((u) => (u.uid || u.id) === selectedUid);
    setMatchedEntries((prev) =>
      prev.map((item, idx) => {
        if (idx !== rowIdx) return item;
        if (!target) {
          return {
            ...item,
            uid: undefined,
            matchedUserLabel: undefined,
            matchedBy: 'none',
          };
        }
        return {
          ...item,
          uid: target.uid || target.id,
          nia: item.nia || target.nomorIndukAnggota || '',
          email: item.email || target.email || '',
          member_id: item.member_id || target.memberId || '',
          matchedUserLabel: target.displayName || target.email || target.id,
          match_confidence: 'exact',
          matchedBy: 'nia',
        };
      })
    );
  };

  const handleApplySuggestion = (name: string) => {
    const found = filteredSuggestions.find(
      (s) => s.nama.toLowerCase() === name.toLowerCase()
    );
    setMatchedMasterPkId(found?.master_pk_id);
    setWsForm((prev) => {
      const inferred =
        prev.tingkatan === 'PK' && !found?.kecamatan
          ? inferKecamatanAndKoorzonFromWorkspace({
              banom: prev.banom,
              nama_lembaga: name,
              alamat: found?.alamat || prev.alamat,
              zona_koorzon: found?.zona || prev.zona_koorzon,
            })
          : null;
      return {
        ...prev,
        nama_lembaga: name,
        zona_koorzon: found?.zona || inferred?.zona || prev.zona_koorzon,
        kecamatan: found?.kecamatan || inferred?.kecamatan || '',
        alamat: found?.alamat || prev.alamat,
        lat: found?.lat !== undefined ? String(found.lat) : prev.lat,
        lng: found?.lng !== undefined ? String(found.lng) : prev.lng,
      };
    });
  };

  const handlePublishSK = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!wsForm.nama_lembaga.trim() || !wsForm.nomor_sk.trim()) {
      showToast('Nama lembaga tujuan dan Nomor SP pengesahan wajib diisi.', 'error');
      return;
    }
    if (!normalizeSpNumberKey(wsForm.nomor_sk)) {
      showToast('Nomor SP pengesahan tidak valid. Gunakan nomor SP yang sah (bukan "-" atau draft).', 'error');
      return;
    }
    if (duplicateSpWorkspace) {
      showToast(
        `SP "${wsForm.nomor_sk.trim()}" sudah terdaftar pada Ruang Kerja "${duplicateSpWorkspace.nama_lembaga}". 1 SP hanya dapat membuat 1 Ruang Kerja Kepengurusan.`,
        'error'
      );
      return;
    }
    if (duplicateInstitutionWorkspace) {
      showToast(
        `Lembaga "${duplicateInstitutionWorkspace.nama_lembaga}" masih memiliki Ruang Kerja aktif (SP "${duplicateInstitutionWorkspace.nomor_sk}"). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama.`,
        'error'
      );
      return;
    }

    const validEntries = matchedEntries.filter((entry) =>
      isValidSkStructureEntry(entry.jabatan, entry.nama, entry.unit_bidang)
    );
    if (validEntries.length === 0) {
      showToast(
        'Daftar susunan pengurus SP masih kosong. Unggah PDF SP, parse teks SP, atau tambahkan baris pengurus.',
        'error'
      );
      return;
    }

    // Final auto-matching pass against latest users & members before saving
    const finalResolved = resolveSkEntriesToAccounts(
      validEntries,
      effectiveUsers,
      effectiveMembers
    );

    const zones = wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
    const matchedZone = zones.find((z) => z.zona === wsForm.zona_koorzon);

    setSubmitting(true);
    try {
      let skFileUrl: string | undefined;
      let skFileName: string | undefined;
      if (selectedSkPdfFile) {
        try {
          const uploaded = await uploadDocumentFile(selectedSkPdfFile, 'sk-kepengurusan', user.uid);
          skFileUrl = uploaded.url;
          skFileName = uploaded.fileName;
        } catch (uploadErr) {
          console.warn('SK PDF upload skipped (non-fatal):', uploadErr);
        }
      }

      const wsId = await createWorkspaceWithMembers({
        banom: wsForm.banom,
        tingkatan: wsForm.tingkatan,
        nama_lembaga: wsForm.nama_lembaga.trim(),
        zona_koorzon: wsForm.zona_koorzon,
        kecamatan: wsForm.tingkatan === 'PK' ? wsForm.kecamatan.trim() : undefined,
        covered_kecamatan: matchedZone ? matchedZone.kecamatan : [],
        nomor_sk: wsForm.nomor_sk.trim(),
        tgl_mulai_sk: wsForm.tgl_mulai_sk,
        tgl_berakhir_sk: wsForm.tgl_berakhir_sk,
        koordinat_gps: {
          lat: Number(wsForm.lat) || SHARED_PC_COORDS.lat,
          lng: Number(wsForm.lng) || SHARED_PC_COORDS.lng,
          alamat: wsForm.alamat.trim(),
        },
        sk_file_url: skFileUrl,
        sk_file_name: skFileName,
        master_pk_id:
          wsForm.tingkatan === 'PK'
            ? detectedMasterPk?.master_pk_id || matchedMasterPkId || initialPreset?.master_pk_id
            : undefined,
        autoActivate: true,
        syncPcSekretarisFlag: isGlobalAdmin,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Sekjen PC',
          actorEmail: user.email,
        },
        members: finalResolved.entries.map((entry) => ({
          member_id: entry.member_id,
          uid: entry.uid,
          nia: entry.nia,
          nia_pusat: entry.nia_pusat,
          nia_cabang: entry.nia_cabang,
          nama: entry.nama.trim(),
          email: entry.email,
          unit_bidang: entry.unit_bidang || 'Pengurus Harian',
          jabatan: entry.jabatan.trim(),
          role_workspace: entry.role_workspace,
          tupoksi: entry.tupoksi,
          is_koorzon: wsForm.tingkatan === 'PC' ? entry.is_koorzon : false,
          assigned_zona: wsForm.tingkatan === 'PC' ? entry.assigned_zona : '',
          covered_kecamatan: wsForm.tingkatan === 'PC' ? entry.covered_kecamatan : [],
        })),
      });

      const pkSyncNote =
        wsForm.tingkatan === 'PK'
          ? ' Data Komisariat juga otomatis tersinkron ke Master PK.'
          : '';
      showToast(
        `SP ${wsForm.nama_lembaga} disahkan & aktif! ${finalResolved.matchedUsersCount} dari ${finalResolved.entries.length} pengurus langsung mendapat menu Ruang Kerja Kepengurusan.${pkSyncNote}`,
        'success'
      );

      setRawSkText('');
      setSelectedSkPdfFile(null);
      setMatchedEntries([]);
      setParseWarnings([]);
      setIsEndDateManual(false);
      setMatchedMasterPkId(undefined);
      setWsForm((prev) => ({
        ...prev,
        nama_lembaga: '',
        kecamatan: '',
        nomor_sk: '',
        alamat: '',
        tgl_berakhir_sk: computeDefaultSkEndDate(prev.tgl_mulai_sk, prev.tingkatan),
      }));

      onPublished?.(wsId, wsForm.nama_lembaga.trim());
    } catch (err: any) {
      showToast(err?.message || 'Gagal menerbitkan & mengaktifkan SP Kepengurusan.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handlePublishSK} className="space-y-4">
      {!compactHeader && (
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider">
              <FileText size={12} />
              <span>Otoritas Terpusat PC / Admin Utama</span>
            </div>
            <h3 className="text-base font-black text-[var(--text-main)]">
              Terbitkan &amp; Unggah SP Kepengurusan
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Unggah PDF atau tempel teks lampiran SP (KSB, BPH, Departemen, Badan, Lembaga). Akun pengurus yang cocok nama/NIA langsung aktif otomatis pada Ruang Kerja Kepengurusan.
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
            >
              <X size={18} />
            </button>
          )}
        </div>
      )}

      {/* Target Institution Selection */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Banom Organisasi *
          </label>
          <select
            value={wsForm.banom}
            onChange={(e) =>
              setWsForm((p) => ({ ...p, banom: e.target.value as WorkspaceBanom }))
            }
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold"
          >
            <option value="IPNU">IPNU</option>
            <option value="IPPNU">IPPNU</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Tingkatan Pimpinan Tujuan *
          </label>
          <select
            value={wsForm.tingkatan}
            onChange={(e) => {
              const nextTingkatan = e.target.value as WorkspaceTingkatan;
              setIsEndDateManual(false);
              setWsForm((p) => ({
                ...p,
                tingkatan: nextTingkatan,
                tgl_berakhir_sk: computeDefaultSkEndDate(p.tgl_mulai_sk, nextTingkatan),
              }));
            }}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold"
          >
            <option value="PC">PC (Pimpinan Cabang · 2 Tahun)</option>
            <option value="PAC">PAC (Pimpinan Anak Cabang · 2 Tahun)</option>
            <option value="PK">PK (Pimpinan Komisariat · 1 Tahun)</option>
            <option value="PR">PR (Pimpinan Ranting · 2 Tahun)</option>
            <option value="PAR">PAR (Pimpinan Anak Ranting · 1 Tahun)</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Wilayah / Zona Pembinaan (Referensi Peta)
          </label>
          <select
            value={wsForm.zona_koorzon}
            onChange={(e) => setWsForm((p) => ({ ...p, zona_koorzon: e.target.value }))}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold"
          >
            {(wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES).map((z) => (
              <option key={z.zona} value={z.zona}>
                {z.zona} ({z.wilayah})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Nama Lembaga / Wilayah Tujuan *
          </label>
          <input
            type="text"
            required
            list="sk-lembaga-suggestions"
            placeholder="Misal: PAC IPNU Palimanan atau PK IPNU MAN 1 Cirebon"
            value={wsForm.nama_lembaga}
            onChange={(e) => handleApplySuggestion(e.target.value)}
            className={cn(
              'w-full rounded-xl border bg-[var(--bg-app)] px-3 py-2 text-xs',
              duplicateInstitutionWorkspace
                ? 'border-amber-500 ring-1 ring-amber-500/30'
                : 'border-[var(--border-main)]'
            )}
          />
          <datalist id="sk-lembaga-suggestions">
            {filteredSuggestions.map((s, idx) => (
              <option key={`${s.nama}-${idx}`} value={s.nama} />
            ))}
          </datalist>
          {duplicateInstitutionWorkspace && (
            <div className="mt-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                Lembaga <strong>{duplicateInstitutionWorkspace.nama_lembaga}</strong> masih memiliki Ruang Kerja aktif (SP{' '}
                <strong>{duplicateInstitutionWorkspace.nomor_sk}</strong>). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan berjalan.
              </span>
              {onOpenExistingWorkspace && (
                <button
                  type="button"
                  onClick={() => onOpenExistingWorkspace(duplicateInstitutionWorkspace.id)}
                  className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold cursor-pointer shrink-0"
                >
                  Buka Ruang Kerja Aktif
                </button>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Nomor SP Pengesahan *
          </label>
          <input
            type="text"
            required
            placeholder="Misal: 018/PC/SP/7354/XX/2025"
            value={wsForm.nomor_sk}
            onChange={(e) => setWsForm((p) => ({ ...p, nomor_sk: e.target.value }))}
            className={cn(
              'w-full rounded-xl border bg-[var(--bg-app)] px-3 py-2 text-xs',
              duplicateSpWorkspace ? 'border-rose-500 ring-1 ring-rose-500/30' : 'border-[var(--border-main)]'
            )}
          />
          {duplicateSpWorkspace && (
            <div className="mt-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                SP ini sudah dipakai oleh Ruang Kerja{' '}
                <strong>{duplicateSpWorkspace.nama_lembaga}</strong> ({duplicateSpWorkspace.banom} ·{' '}
                {duplicateSpWorkspace.tingkatan}). 1 SP hanya boleh memiliki 1 Ruang Kerja.
              </span>
              {onOpenExistingWorkspace && (
                <button
                  type="button"
                  onClick={() => onOpenExistingWorkspace(duplicateSpWorkspace.id)}
                  className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer shrink-0"
                >
                  Buka Ruang Kerja Ini
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {wsForm.tingkatan === 'PK' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start rounded-xl border border-teal-500/30 bg-teal-500/5 p-3">
          <div>
            <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
              Kecamatan Komisariat (Master PK)
            </label>
            <select
              value={wsForm.kecamatan}
              onChange={(e) => {
                const nextKec = e.target.value;
                const zones = wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
                const matchedZ = zones.find((z) => z.kecamatan.includes(nextKec));
                setWsForm((p) => ({
                  ...p,
                  kecamatan: nextKec,
                  zona_koorzon: matchedZ ? matchedZ.zona : p.zona_koorzon,
                }));
              }}
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold"
            >
              <option value="">-- Deteksi Otomatis / Pilih Kecamatan --</option>
              {allKecamatanOptions.map((kec) => (
                <option key={kec} value={kec}>
                  {kec}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 flex items-start gap-2.5 pt-0.5 text-[11px] text-[var(--text-muted)]">
            <Building2 size={15} className="text-teal-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-[var(--text-main)]">
                {detectedMasterPk
                  ? `Terhubung Otomatis ke Master PK: ${detectedMasterPk.nama}`
                  : 'Terintegrasi Otomatis dengan Database Master PK'}
              </p>
              <p className="leading-snug">
                {detectedMasterPk
                  ? 'Saat SP Komisariat ini disahkan, Nomor SP, Masa Khidmat, Status Aktif, dan nama Ketua/Sekretaris/Pembina otomatis diperbarui di Master PK.'
                  : 'Saat SP Komisariat ini disahkan, data PK baru (nama lembaga, banom, zona/kecamatan, nomor SP, dan KSB) akan langsung tercatat otomatis ke Master PK.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Tanggal Mulai SP
          </label>
          <input
            type="date"
            value={wsForm.tgl_mulai_sk}
            onChange={(e) => {
              const nextStart = e.target.value;
              setWsForm((p) => ({
                ...p,
                tgl_mulai_sk: nextStart,
                tgl_berakhir_sk: isEndDateManual
                  ? p.tgl_berakhir_sk
                  : computeDefaultSkEndDate(nextStart, p.tingkatan),
              }));
            }}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
          />
        </div>
        <div>
          <div className="flex items-center justify-between gap-1 mb-1">
            <label className="text-[11px] font-semibold text-[var(--text-muted)]">
              Tanggal Berakhir SP
            </label>
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
              {getMasaKhidmatYearsByTingkatan(wsForm.tingkatan)} Thn
            </span>
          </div>
          <input
            type="date"
            value={wsForm.tgl_berakhir_sk}
            onChange={(e) => {
              setIsEndDateManual(true);
              setWsForm((p) => ({ ...p, tgl_berakhir_sk: e.target.value }));
            }}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
          />
          {wsForm.tgl_berakhir_sk !==
            computeDefaultSkEndDate(wsForm.tgl_mulai_sk, wsForm.tingkatan) && (
            <button
              type="button"
              onClick={() => {
                setIsEndDateManual(false);
                setWsForm((p) => ({
                  ...p,
                  tgl_berakhir_sk: computeDefaultSkEndDate(p.tgl_mulai_sk, p.tingkatan),
                }));
              }}
              className="mt-1 text-[10px] font-bold text-amber-500 hover:underline cursor-pointer"
            >
              Sesuaikan pedoman {wsForm.tingkatan} ({getMasaKhidmatYearsByTingkatan(wsForm.tingkatan)} Tahun)
            </button>
          )}
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Latitude GPS
          </label>
          <input
            type="text"
            value={wsForm.lat}
            onChange={(e) => setWsForm((p) => ({ ...p, lat: e.target.value }))}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs font-mono"
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
            Longitude GPS
          </label>
          <input
            type="text"
            value={wsForm.lng}
            onChange={(e) => setWsForm((p) => ({ ...p, lng: e.target.value }))}
            className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs font-mono"
          />
        </div>
      </div>

      <div>
        <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
          Alamat Sekretariat
        </label>
        <input
          type="text"
          placeholder="Jl. ... Desa ... Kec. ..."
          value={wsForm.alamat}
          onChange={(e) => setWsForm((p) => ({ ...p, alamat: e.target.value }))}
          className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
        />
      </div>

      {/* PDF & Text Parser + Auto Account Matching */}
      <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">
              <Upload size={13} />
              <span>{parsingPdf ? 'Mengekstrak PDF...' : 'Unggah PDF Lampiran SP'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleSkPdfUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleParseText}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold cursor-pointer"
            >
              <Sparkles size={13} />
              <span>Parse Teks SP &amp; Cocokkan Akun</span>
            </button>

            <button
              type="button"
              onClick={handleAddManualRow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold cursor-pointer"
            >
              <Plus size={13} />
              <span>Tambah Baris</span>
            </button>
          </div>

          {matchedEntries.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                <UserCheck size={12} />
                {matchedUserStats.linked}/{matchedUserStats.total} Akun Tertaut
              </span>
              <button
                type="button"
                onClick={handleReMatchAll}
                className="text-[11px] font-bold text-sky-500 hover:underline cursor-pointer"
              >
                Cocokkan Ulang
              </button>
            </div>
          )}
        </div>

        <textarea
          rows={5}
          value={rawSkText}
          onChange={(e) => setRawSkText(e.target.value)}
          placeholder={`Tempel teks lampiran SP (format baris ke bawah "Jabatan : Nama")...\nContoh:\nPENGURUS HARIAN\nKetua : Rekan Ahmad Fauzi\nSekretaris : Rekanita Siti Aminah\nBendahara : Rekan Budi Santoso\nDEPARTEMEN KADERISASI\nKoordinator : Rekan Dedi`}
          className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs font-mono"
        />

        {parseWarnings.length > 0 && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-2 text-[11px] text-amber-500">
            {parseWarnings.map((w, i) => (
              <p key={i}>• {w}</p>
            ))}
          </div>
        )}

        {matchedEntries.length > 0 && (
          <div className="max-h-72 overflow-auto rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)] sticky top-0">
                <tr>
                  <th className="p-2">Bidang / Unit</th>
                  <th className="p-2">Jabatan</th>
                  <th className="p-2">Nama Pengurus</th>
                  <th className="p-2">NIA</th>
                  <th className="p-2">Wewenang SP</th>
                  <th className="p-2">Tautan Akun Pengguna</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {matchedEntries.map((entry, idx) => {
                  const isPatron = isNonCadrePatronPosition(entry.jabatan, entry.unit_bidang);
                  return (
                  <tr key={idx} className="align-top">
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={entry.unit_bidang}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMatchedEntries((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, unit_bidang: val } : it))
                          );
                        }}
                        className="w-36 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-1 text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={entry.jabatan}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMatchedEntries((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, jabatan: val } : it))
                          );
                        }}
                        className="w-32 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-1 text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={entry.nama}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMatchedEntries((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, nama: val } : it))
                          );
                        }}
                        className="w-36 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-1 text-[11px] font-semibold"
                      />
                    </td>
                    <td className="p-1.5">
                      {isPatron ? (
                        <span className="inline-block px-2 py-1 rounded bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-300 text-[10px] font-bold whitespace-nowrap">
                          Non-NIA (Eksternal)
                        </span>
                      ) : (
                        <div className="space-y-0.5">
                          <input
                            type="text"
                            value={entry.nia}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMatchedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, nia: val } : it))
                              );
                            }}
                            placeholder="NIA Caruban Core / Pusat"
                            className="w-28 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-1 font-mono text-[11px]"
                          />
                          {entry.nia_cabang && entry.nia_pusat && entry.nia_cabang !== entry.nia_pusat && (
                            <p className="text-[9px] font-mono text-sky-400">
                              Pusat (PP): {entry.nia_pusat}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-1.5">
                      <select
                        value={entry.role_workspace}
                        onChange={(e) => {
                          const val = e.target.value as WorkspaceRole;
                          setMatchedEntries((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, role_workspace: val } : it
                            )
                          );
                        }}
                        className="rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-1 text-[10px] font-bold"
                      >
                        <option value="WAKIL_ADMIN">WAKIL_ADMIN (Sekretaris)</option>
                        <option value="VALIDATOR_KETUA">VALIDATOR_KETUA</option>
                        <option value="BENDAHARA">BENDAHARA</option>
                        <option value="BPH_BIDANG">BPH_BIDANG</option>
                      </select>
                    </td>
                    <td className="p-1.5 min-w-[180px]">
                      {isPatron ? (
                        <span className="inline-block px-2 py-1 rounded bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-300 text-[10px] font-semibold">
                          Pelindung / Pihak Sekolah-Pesantren (Tanpa Akun)
                        </span>
                      ) : (
                        <>
                          <select
                            value={entry.uid || ''}
                            onChange={(e) => handleBindEntryUser(idx, e.target.value)}
                            className={cn(
                              'w-full rounded border px-1.5 py-1 text-[10px] font-semibold',
                              entry.uid
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-muted)]'
                            )}
                          >
                            <option value="">-- Belum tertaut (cocokkan manual) --</option>
                            {effectiveUsers.map((u) => {
                              const uid = u.uid || u.id;
                              return (
                                <option key={uid} value={uid}>
                                  {u.displayName || u.nama || u.email}
                                  {u.nomorIndukAnggota ? ` · ${u.nomorIndukAnggota}` : ''}
                                </option>
                              );
                            })}
                          </select>
                          {entry.uid && (
                            <p className="mt-0.5 text-[9px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                              <Link2 size={9} />
                              Otomatis aktif ({entry.matchedBy === 'nia' ? 'via NIA' : entry.matchedBy === 'name' ? 'via Nama' : 'via Akun'})
                            </p>
                          )}
                        </>
                      )}
                    </td>
                    <td className="p-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setMatchedEntries((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-500 p-1 cursor-pointer"
                        title="Hapus baris"
                      >
                        <Trash2 size={12} />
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

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-main)]">
        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
          <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
          <span>
            Saat disahkan, pengurus yang namanya/NIA cocok otomatis memperoleh Ruang Kerja &amp; hak akses jabatannya.
          </span>
        </p>
        <div className="flex items-center gap-2 ml-auto">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
            >
              Batal
            </button>
          )}
          <button
            type="submit"
            disabled={
              submitting || Boolean(duplicateSpWorkspace) || Boolean(duplicateInstitutionWorkspace)
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <ShieldCheck size={14} />
            <span>
              {submitting
                ? 'Menyimpan & Mengaktifkan SP...'
                : duplicateSpWorkspace
                  ? 'Nomor SP Sudah Terdaftar'
                  : duplicateInstitutionWorkspace
                    ? 'Lembaga Sudah Memiliki Ruang Kerja Aktif'
                    : 'Terbitkan & Aktifkan SP Kepengurusan'}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
};

export default SkPublisherPanel;
