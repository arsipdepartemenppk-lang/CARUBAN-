import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, Users, Search, Filter, Shield, Key, 
  Trash2, Edit2, CheckCircle2, XCircle, AlertCircle, RefreshCw,
  UserCheck, Lock, Unlock, Mail, Star, Award,
  ShieldAlert, Activity, FileLock2, KeyRound, Link2, Unlink, UserPlus, Database, X
} from 'lucide-react';
import { collection, limit, query, orderBy, updateDoc, doc, deleteDoc, getDocs, documentId, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationFooter } from '../components/PaginationFooter';
import { SecurityHealthCheck } from '../components/SecurityHealthCheck';
import { Role } from '../types';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FULL_ADMIN_PERMISSIONS,
  PERMANENT_ADMIN_DEVELOPER_EMAILS,
  isAdminOrDeveloper,
  isPcSekretarisJabatan,
  isPermanentAdminDeveloperEmail,
} from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { UserOriginSelector } from '../components/UserOriginSelector';
import {
  BanomType,
  TingkatanPimpinan,
  formatAsalPimpinan,
  inferOriginFields,
  resolveUserOrigin,
} from '../utils/userOrigin';
import {
  createMemberFromUser,
  decryptMemberRecord,
  linkUserAndMember,
  normalizeEmail,
  unlinkUserAndMember,
} from '../utils/memberUserSync';
import { sendAccountRoleVerifiedNotification } from '../utils/adminNotificationService';
import { AdminModerationPanel } from '../components/workspace/AdminModerationPanel';
import { FolderKanban } from 'lucide-react';
import {
  buildMergedCanonicalPatch,
  groupDuplicateUsersByEmail,
  isSafeDuplicateToDelete,
  isSyntheticAdminDocId,
  normalizeUserEmail,
  selectCanonicalUser,
  type DuplicateEmailGroup,
} from '../utils/userDeduplication';

export interface AppUserPermissions {
  canManageMembers?: boolean;
  canManageLetters?: boolean;
  canManageAttendance?: boolean;
  canManageCore?: boolean;
  canManageUsers?: boolean;
  canAccessFinancials?: boolean;
}

export interface AppUser {
  id: string;
  email?: string;
  phoneNumber?: string;
  displayName?: string;
  role: Role;
  banom?: 'IPNU' | 'IPPNU';
  tingkatanPimpinan?: 'PC' | 'PAC' | 'PK' | 'PR';
  asalPimpinan?: string;
  jabatan?: string;
  isPcSekretaris?: boolean;
  namaSekolah?: string;
  photoURL?: string;
  poinSkill?: number;
  statusPimpinan?: string;
  memberId?: string;
  nomorIndukAnggota?: string;
  linkedAt?: string;
  permissions?: AppUserPermissions;
  isAdminSpecial?: boolean;
  passwordLastChanged?: string;
  lastLogin?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const AdminUserManagement: React.FC = () => {
  const { user: currentUser, role: currentRole } = useFirebase();
  const { showToast } = useToast();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('Semua');
  const [banomFilter, setBanomFilter] = useState<'Semua' | 'IPNU' | 'IPPNU'>('Semua');
  const [activeTab, setActiveTab] = useState<'users' | 'security' | 'moderation'>('users');

  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [newRole, setNewRole] = useState<Role>('user');
  const [permissions, setPermissions] = useState<AppUserPermissions>({
    canManageMembers: true,
    canManageLetters: true,
    canManageAttendance: true,
    canManageCore: true,
    canManageUsers: false,
    canAccessFinancials: false
  });
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [editBanom, setEditBanom] = useState<BanomType>('IPNU');
  const [editTingkatan, setEditTingkatan] = useState<TingkatanPimpinan>('PK');
  const [editKecamatan, setEditKecamatan] = useState('');
  const [editAsalDetail, setEditAsalDetail] = useState('');
  const [editJabatan, setEditJabatan] = useState('');
  const [editIsPcSekretaris, setEditIsPcSekretaris] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [allUsersForDedup, setAllUsersForDedup] = useState<AppUser[]>([]);
  const [consolidateTarget, setConsolidateTarget] = useState<DuplicateEmailGroup<AppUser> | 'ALL' | null>(null);
  const [isConsolidating, setIsConsolidating] = useState(false);

  // Quick Promote Ahmad Syifaudin State
  const [syifaudinEmailInput, setSyifaudinEmailInput] = useState('arsipdepartemenppk@gmail.com');
  const [isPromotingSyifaudin, setIsPromotingSyifaudin] = useState(false);

  // Member <-> User individual integration state
  const [membersList, setMembersList] = useState<any[]>([]);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [linkTargetUser, setLinkTargetUser] = useState<AppUser | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [isLinkingAction, setIsLinkingAction] = useState(false);
  const [pendingWaAction, setPendingWaAction] = useState<{
    name: string;
    waUrl: string;
  } | null>(null);

  const loadUsersPage = async (reset: boolean) => {
    if (reset) {
      setLoading(true);
    } else {
      if (!lastDoc || loadingMore) return;
      setLoadingMore(true);
    }

    try {
      const baseQuery = query(collection(db, 'users'), orderBy(documentId()));
      if (reset) {
        const count = await safeGetCountFromServer(baseQuery);
        setTotalCount(count);
      }

      const page = await fetchFirestorePage<AppUser>(
        baseQuery,
        (d) => ({ id: d.id, ...d.data() } as AppUser),
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setUsers((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        return Array.from(new Map(merged.map((item) => [item.id, item])).values());
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);

      // Scan full user list (up to 500) on reset so duplicate emails never hide behind pagination
      if (reset) {
        try {
          const allSnap = await getDocs(query(collection(db, 'users'), limit(500)));
          const scanned = allSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AppUser));
          setAllUsersForDedup(scanned);
        } catch {
          setAllUsersForDedup(page.items);
        }
      }
    } catch (err) {
      console.error('Error fetching users:', err);
      showToast('Gagal memuat pengguna', 'error');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadUsersPage(true);
  }, []);

  const ensureMembersLoadedForLinking = async () => {
    if (membersList.length > 0) return;
    try {
      const snapshot = await getDocs(query(collection(db, 'members'), limit(300)));
      const list = snapshot.docs
        .map((d) => decryptMemberRecord(d.data(), d.id))
        .filter(Boolean);
      setMembersList(list);
    } catch (err) {
      console.warn('Error fetching members for user linking:', err);
    }
  };

  const getLinkedMemberForUser = (u: AppUser) => {
    if (u.memberId) {
      const byId = membersList.find((m) => m.id === u.memberId);
      if (byId) return byId;
    }
    const byUid = membersList.find((m) => m.userId === u.id);
    if (byUid) return byUid;
    if (u.nomorIndukAnggota) {
      const targetNia = String(u.nomorIndukAnggota).trim();
      return membersList.find((m) =>
        [m.nomorIndukAnggota, m.niaCabang, m.niaPusat]
          .map((val) => String(val || '').trim())
          .filter(Boolean)
          .includes(targetNia)
      );
    }
    return undefined;
  };

  const handleOpenLinkModal = (u: AppUser) => {
    setLinkTargetUser(u);
    setMemberSearch(u.email || u.displayName || '');
    setIsLinkModalOpen(true);
    void ensureMembersLoadedForLinking();
  };

  const handleAdminLinkMember = async (member: any) => {
    if (!linkTargetUser) return;
    setIsLinkingAction(true);
    try {
      const result = await linkUserAndMember({
        uid: linkTargetUser.id,
        userEmail: linkTargetUser.email,
        userData: linkTargetUser,
        memberDocId: member.id,
        memberData: member,
        isAdminActor: true,
      });
      if (!result.ok) {
        showToast(result.error || 'Gagal menautkan akun', 'error');
        return;
      }
      showToast(
        `Akun ${linkTargetUser.displayName || linkTargetUser.email} terhubung ke ${member.namaLengkap} (${member.nomorIndukAnggota})`,
        'success'
      );
      setIsLinkModalOpen(false);
      await loadUsersPage(true);
    } catch (err: any) {
      showToast('Gagal menghubungkan data anggota: ' + err.message, 'error');
    } finally {
      setIsLinkingAction(false);
    }
  };

  const handleAdminCreateAndLinkMember = async () => {
    if (!linkTargetUser) return;
    setIsLinkingAction(true);
    try {
      const { nia } = await createMemberFromUser({
        targetUser: linkTargetUser,
        existingNias: membersList
          .flatMap((m) => [m.nomorIndukAnggota, m.niaCabang, m.niaPusat])
          .filter(Boolean),
        adminUid: currentUser?.uid,
      });
      showToast(
        `Data anggota baru dibuat dengan NIA Kab. Cirebon otomatis Caruban Core (${nia}) & langsung terhubung ke ${linkTargetUser.displayName || linkTargetUser.email}!`,
        'success'
      );
      setIsLinkModalOpen(false);
      setMembersList([]);
      await loadUsersPage(true);
    } catch (err: any) {
      showToast('Gagal membuat data anggota: ' + err.message, 'error');
    } finally {
      setIsLinkingAction(false);
    }
  };

  const handleAdminUnlinkMember = async () => {
    if (!linkTargetUser) return;
    const currentLinked = getLinkedMemberForUser(linkTargetUser);
    setIsLinkingAction(true);
    try {
      await unlinkUserAndMember({
        uid: linkTargetUser.id,
        memberId: currentLinked?.id || linkTargetUser.memberId,
      });
      showToast('Tautan profil pengguna dengan database anggota telah dilepas', 'info');
      setIsLinkModalOpen(false);
      await loadUsersPage(true);
    } catch (err: any) {
      showToast('Gagal memutus tautan: ' + err.message, 'error');
    } finally {
      setIsLinkingAction(false);
    }
  };

  const isSyifaudinAccount = (u: AppUser) => isPermanentAdminDeveloperEmail(u.email);

  const dedupSourceUsers = allUsersForDedup.length > 0 ? allUsersForDedup : users;
  const duplicateGroups = React.useMemo(
    () => groupDuplicateUsersByEmail(dedupSourceUsers, currentUser?.uid),
    [dedupSourceUsers, currentUser?.uid]
  );

  const duplicateGroupByEmail = React.useMemo(() => {
    const map = new Map<string, DuplicateEmailGroup<AppUser>>();
    for (const g of duplicateGroups) map.set(g.email, g);
    return map;
  }, [duplicateGroups]);

  const permanentAdminUsers = dedupSourceUsers.filter(isSyifaudinAccount);
  const syifaudinUser = permanentAdminUsers[0];

  const consolidateSingleGroup = async (group: DuplicateEmailGroup<AppUser>) => {
    const patch = buildMergedCanonicalPatch(group.canonical, group.duplicates);
    await updateDoc(doc(db, 'users', group.canonical.id), patch);

    let deleted = 0;
    let skipped = 0;
    for (const dup of group.duplicates) {
      if (!isSafeDuplicateToDelete(dup, group.canonical, currentUser?.uid)) {
        skipped += 1;
        continue;
      }
      await deleteDoc(doc(db, 'users', dup.id));
      deleted += 1;
    }
    return { deleted, skipped };
  };

  const handleConfirmConsolidate = async () => {
    if (!consolidateTarget) return;
    setIsConsolidating(true);
    try {
      const targets = consolidateTarget === 'ALL' ? duplicateGroups : [consolidateTarget];
      let totalDeleted = 0;
      let totalSkipped = 0;
      for (const group of targets) {
        const res = await consolidateSingleGroup(group);
        totalDeleted += res.deleted;
        totalSkipped += res.skipped;
      }
      if (totalSkipped > 0) {
        showToast(
          `Berhasil menyatukan akun (${totalDeleted} duplikat dihapus, ${totalSkipped} dilewati karena dilindungi).`,
          'success'
        );
      } else {
        showToast(
          `Sukses! ${totalDeleted} dokumen duplikat dihapus. Kini 1 email hanya memiliki 1 akun.`,
          'success'
        );
      }
      setConsolidateTarget(null);
      await loadUsersPage(true);
    } catch (err: any) {
      console.error('Failed to consolidate duplicate users:', err);
      showToast(
        'Gagal menyatukan akun duplikat: ' + (err?.message || 'Periksa izin akun Anda.'),
        'error'
      );
    } finally {
      setIsConsolidating(false);
    }
  };

  const handleQuickPromoteSyifaudin = async (targetEmail?: string) => {
    const emailToUse = normalizeUserEmail(
      targetEmail || syifaudinEmailInput || 'arsipdepartemenppk@gmail.com'
    );
    if (!emailToUse || !emailToUse.includes('@')) {
      showToast('Masukkan alamat email yang valid.', 'info');
      return;
    }
    setIsPromotingSyifaudin(true);

    try {
      // Scan Firestore case-insensitively so we never miss an existing Auth UID doc or create a duplicate
      let pool = dedupSourceUsers;
      try {
        const snap = await getDocs(query(collection(db, 'users'), limit(500)));
        pool = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppUser, 'id'>) }));
      } catch {
        // Fall back to already loaded users
      }

      const matching = pool.filter((u) => normalizeUserEmail(u.email) === emailToUse);

      if (matching.length === 0) {
        showToast(
          `Email ${emailToUse} sudah masuk daftar whitelist Admin & Developer Tetap. Akun tunggal akan otomatis aktif saat pemilik email login (tanpa membuat dokumen duplikat).`,
          'info'
        );
        return;
      }

      const canonical = selectCanonicalUser(matching, currentUser?.uid);
      const duplicates = matching.filter((u) => u.id !== canonical.id);
      const mergedPatch = buildMergedCanonicalPatch(canonical, duplicates);
      const nextRole: Role =
        canonical.role === 'developer' || duplicates.some((d) => d.role === 'developer')
          ? 'developer'
          : 'admin';

      await updateDoc(doc(db, 'users', canonical.id), {
        ...mergedPatch,
        role: nextRole,
        email: emailToUse,
        displayName: mergedPatch.displayName || canonical.displayName || 'Admin & Developer Tetap',
        permissions: FULL_ADMIN_PERMISSIONS,
        isPermanentAdminDeveloper: true,
        isAdminSpecial: true,
        poinSkill: Math.max(Number(mergedPatch.poinSkill ?? canonical.poinSkill ?? 0), 100),
        updatedAt: new Date().toISOString(),
      });

      let cleaned = 0;
      for (const dup of duplicates) {
        if (isSafeDuplicateToDelete(dup, canonical, currentUser?.uid)) {
          await deleteDoc(doc(db, 'users', dup.id));
          cleaned += 1;
        }
      }

      showToast(
        cleaned > 0
          ? `Akun ${emailToUse} disinkronkan jadi 1 akun utama & ${cleaned} duplikat berhasil dibersihkan!`
          : `Akun ${emailToUse} aktif sebagai Admin & Developer Tetap (1 email = 1 akun).`,
        'success'
      );
      await loadUsersPage(true);
    } catch (err: any) {
      console.error('Failed to promote permanent admin:', err);
      showToast('Gagal menetapkan peran admin & developer: ' + err.message, 'error');
    } finally {
      setIsPromotingSyifaudin(false);
    }
  };

  const handleOpenRoleModal = (u: AppUser) => {
    setSelectedUser(u);
    setNewRole(u.role || 'user');
    const resolved = resolveUserOrigin(u);
    const effectiveTingkatan = resolved.tingkatanPimpinan || 'PK';
    const inferred = inferOriginFields(resolved.asalPimpinan, effectiveTingkatan);
    setEditBanom(resolved.banom || 'IPNU');
    setEditTingkatan(effectiveTingkatan);
    setEditKecamatan(inferred.kecamatan);
    setEditAsalDetail(inferred.detail);
    setEditJabatan(u.jabatan || '');
    setEditIsPcSekretaris(Boolean(u.isPcSekretaris) || (u.role === 'PC' && isPcSekretarisJabatan(u.jabatan)));

    const targetIsAdmin = isAdminOrDeveloper(u.role);
    setPermissions(u.permissions || {
      canManageMembers: targetIsAdmin,
      canManageLetters: targetIsAdmin,
      canManageAttendance: targetIsAdmin,
      canManageCore: targetIsAdmin,
      canManageUsers: targetIsAdmin,
      canAccessFinancials: targetIsAdmin
    });
    setIsRoleModalOpen(true);
  };

  const handleUpdateRole = async () => {
    if (!selectedUser) return;
    if (isPermanentAdminDeveloperEmail(selectedUser.email) && !isAdminOrDeveloper(newRole)) {
      showToast('Akun Admin & Developer Tetap tidak dapat diturunkan ke peran di bawah Admin/Developer.', 'error');
      return;
    }
    try {
      const formattedAsal = formatAsalPimpinan(
        editBanom,
        editTingkatan,
        editTingkatan === 'PAC' ? editKecamatan : editAsalDetail,
        editKecamatan
      ).slice(0, 160);

      const effectivePcSekretaris =
        newRole === 'PC' && (editIsPcSekretaris || isPcSekretarisJabatan(editJabatan));

      await updateDoc(doc(db, 'users', selectedUser.id), {
        role: newRole,
        banom: editBanom,
        tingkatanPimpinan: editTingkatan,
        asalPimpinan: formattedAsal,
        jabatan: editJabatan.trim().slice(0, 120),
        isPcSekretaris: effectivePcSekretaris,
        statusPimpinan: editTingkatan,
        namaSekolah: formattedAsal,
        permissions: isAdminOrDeveloper(newRole)
          ? FULL_ADMIN_PERMISSIONS
          : permissions,
        updatedAt: new Date().toISOString()
      });

      const notifRes = await sendAccountRoleVerifiedNotification({
        targetUserId: selectedUser.id,
        targetEmail: selectedUser.email,
        displayName: selectedUser.displayName || selectedUser.email || 'Pengguna',
        phoneNumber: selectedUser.phoneNumber,
        role: newRole,
        banom: editBanom,
        tingkatanPimpinan: editTingkatan,
        asalPimpinan: formattedAsal,
        nia: selectedUser.nomorIndukAnggota,
        createdBy: currentUser?.uid,
      });

      if (notifRes.whatsappSent) {
        showToast(`Peran diperbarui (${newRole}) & notifikasi WhatsApp terkirim`, 'success');
        setPendingWaAction(null);
      } else if (notifRes.waUrl) {
        setPendingWaAction({
          name: selectedUser.displayName || selectedUser.email || 'Pengguna',
          waUrl: notifRes.waUrl,
        });
        showToast(`Peran diperbarui (${newRole}) — gunakan tombol WhatsApp untuk kirim manual.`, 'success');
      } else {
        showToast(`Peran & identitas pimpinan berhasil diperbarui (${newRole})`, 'success');
      }
      setIsRoleModalOpen(false);
      await loadUsersPage(true);
    } catch (err: any) {
      showToast('Gagal mengubah peran: ' + err.message, 'error');
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteConfirmId) return;
    const targetUser = dedupSourceUsers.find((u) => u.id === deleteConfirmId) || users.find((u) => u.id === deleteConfirmId);
    if (targetUser && isPermanentAdminDeveloperEmail(targetUser.email)) {
      const group = duplicateGroupByEmail.get(normalizeUserEmail(targetUser.email));
      const canDeleteDuplicate =
        group &&
        group.all.length > 1 &&
        isSafeDuplicateToDelete(targetUser, group.canonical, currentUser?.uid);
      if (!canDeleteDuplicate) {
        showToast(
          'Akun utama Admin & Developer Tetap dilindungi dan tidak dapat dihapus. Gunakan "Satukan Jadi 1 Akun" untuk menghapus duplikat.',
          'error'
        );
        setDeleteConfirmId(null);
        return;
      }
    }
    try {
      await deleteDoc(doc(db, 'users', deleteConfirmId));
      showToast('Dokumen pengguna telah dihapus dari sistem', 'success');
      setDeleteConfirmId(null);
      await loadUsersPage(true);
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };

  const filteredUsers = users.filter(u => {
    const q = searchTerm.toLowerCase();
    const matchSearch =
      (u.displayName || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.asalPimpinan || u.namaSekolah || '').toLowerCase().includes(q);
    const matchRole =
      roleFilter === 'Semua' ||
      u.role === roleFilter ||
      u.tingkatanPimpinan === roleFilter;
    const inferredBanom =
      u.banom ||
      (/\bIPPNU\b/i.test(u.asalPimpinan || u.namaSekolah || '') ? 'IPPNU' : /\bIPNU\b/i.test(u.asalPimpinan || u.namaSekolah || '') ? 'IPNU' : undefined);
    const matchBanom = banomFilter === 'Semua' || inferredBanom === banomFilter;
    return matchSearch && matchRole && matchBanom;
  });

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-500/10 text-red-400 border border-red-500/20">
              Panel Pengelola
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400">
              Manajemen Hak Akses & RBAC
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <ShieldCheck className="text-red-400" />
            Manajemen Hak Akses Admin
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Otorisasi tingkat tinggi, kontrol peran pengguna sistem, dan pengaturan izin khusus pengurus cabang.
          </p>
        </div>
      </div>

      {/* Primary Navigation Tabs: User Management vs Security Health Check */}
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-main)] pb-4">
        <button
          onClick={() => setActiveTab('users')}
          className={cn(
            "px-5 py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2.5 active:scale-95",
            activeTab === 'users'
              ? "bg-red-600 text-white shadow-lg shadow-red-600/25"
              : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
          )}
        >
          <Users size={16} />
          <span>Manajemen Pengguna & Hak Akses</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-black/20">
            {users.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('security')}
          className={cn(
            "px-5 py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2.5 active:scale-95",
            activeTab === 'security'
              ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
              : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
          )}
        >
          <ShieldAlert size={16} />
          <span>Security Health Check & Audit Enkripsi</span>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
            AES-256 + HMAC
          </span>
        </button>

        <button
          onClick={() => setActiveTab('moderation')}
          className={cn(
            "px-5 py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2.5 active:scale-95",
            activeTab === 'moderation'
              ? "bg-sky-600 text-white shadow-md shadow-sky-600/20"
              : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
          )}
        >
          <FolderKanban size={16} />
          <span>Moderasi SP &amp; Wakil Admin</span>
        </button>
      </div>

      {pendingWaAction && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-emerald-400">
            Notifikasi pembaruan akun untuk <strong>{pendingWaAction.name}</strong> siap dikirim via WhatsApp.
          </p>
          <div className="flex items-center gap-2">
            <a
              href={pendingWaAction.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Kirim via WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setPendingWaAction(null)}
              className="p-1 text-zinc-400 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'users' ? (
        <div className="space-y-6">
          {/* SPECIAL MODULE: Dedicated Ahmad Syifaudin Admin Assignment */}
          <div className="bg-gradient-to-r from-red-950/40 via-red-900/20 to-[var(--bg-card)] border-2 border-red-500/40 rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 -mr-6 -mt-6 w-32 h-32 bg-red-500/10 rounded-full blur-2xl pointer-events-none" />
        
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-widest">
              <Star size={12} className="fill-current" /> Admin & Developer Tetap
            </div>
            <h2 className="text-xl md:text-2xl font-black text-white flex items-center gap-2">
              2 Akun Tetap Administrator & Developer Sistem
            </h2>
            <p className="text-xs md:text-sm text-zinc-300 leading-relaxed">
              Email <strong>arsipdepartemenppk@gmail.com</strong> dan <strong>syifaudina15@gmail.com</strong> ditetapkan permanen sebagai <strong>Admin &amp; Developer Tetap</strong> dengan otoritas penuh serta perlindungan anti-hapus dan anti-penurunan peran di tingkat sistem maupun basis data.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {PERMANENT_ADMIN_DEVELOPER_EMAILS.map((permEmail) => {
                const matched = users.find((u) => (u.email || '').toLowerCase().trim() === permEmail);
                return (
                  <div
                    key={permEmail}
                    className={cn(
                      'px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-2',
                      matched
                        ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    )}
                  >
                    {matched ? <CheckCircle2 size={14} /> : <Lock size={14} />}
                    <span className="font-mono">{permEmail}</span>
                    <span className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] uppercase">
                      {matched ? matched.role : 'Siap saat login'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[var(--bg-card)]/90 backdrop-blur-md p-4 rounded-2xl border border-red-500/30 w-full lg:w-96 space-y-3">
            <label className="text-xs font-black uppercase tracking-wider text-red-300 block">
              Sinkronisasi Cepat Akun Tetap
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PERMANENT_ADMIN_DEVELOPER_EMAILS.map((permEmail) => (
                <button
                  key={`pick-${permEmail}`}
                  type="button"
                  onClick={() => setSyifaudinEmailInput(permEmail)}
                  className={cn(
                    'px-2.5 py-2 rounded-xl border text-[10px] font-mono truncate transition-colors',
                    syifaudinEmailInput.toLowerCase().trim() === permEmail
                      ? 'bg-red-600/20 border-red-500 text-red-200 font-bold'
                      : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]'
                  )}
                  title={permEmail}
                >
                  {permEmail.split('@')[0]}
                </button>
              ))}
            </div>
            <div className="relative">
              <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="email"
                value={syifaudinEmailInput}
                onChange={(e) => setSyifaudinEmailInput(e.target.value)}
                placeholder="arsipdepartemenppk@gmail.com"
                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-10 pr-3 py-2 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
            <button
              onClick={() => handleQuickPromoteSyifaudin(syifaudinEmailInput)}
              disabled={isPromotingSyifaudin}
              className="w-full py-3 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-red-600/30 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isPromotingSyifaudin ? (
                <>
                  <RefreshCw size={14} className="animate-spin" /> Menetapkan Peran...
                </>
              ) : (
                <>
                  <ShieldCheck size={16} /> Sinkronkan Admin &amp; Developer
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="relative w-full md:w-96">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Cari nama, email, atau asal PC/PAC/PK/PR..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-red-500/50"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] shrink-0">
              {(['Semua', 'IPNU', 'IPPNU'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBanomFilter(b)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap',
                    banomFilter === b
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  {b === 'Semua' ? 'Semua Banom' : b}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadUsersPage(true)}
              disabled={loading}
              title="Muat ulang daftar pengguna langsung dari database"
              className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none w-full">
          {['Semua', 'admin', 'developer', 'PC', 'PAC', 'PK', 'PR', 'Pengurus', 'Anggota', 'user'].map((r) => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all uppercase whitespace-nowrap",
                roleFilter === r
                  ? "bg-red-600 text-white"
                  : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Duplicate Email Detection & 1-Email-1-Account Consolidation Banner */}
      {duplicateGroups.length > 0 && (
        <div className="bg-amber-500/10 border-2 border-amber-500/40 rounded-3xl p-5 space-y-4 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black uppercase tracking-wider">
                <AlertCircle size={12} /> Aturan 1 Email = 1 Akun
              </div>
              <h3 className="text-base font-black text-[var(--text-main)]">
                {duplicateGroups.length} Email Terdeteksi Memiliki Akun Duplikat
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Data profil, poin, dan tautan anggota dari akun duplikat akan digabungkan ke 1 akun utama sebelum dokumen berlebih dihapus.
              </p>
            </div>
            {duplicateGroups.length > 1 && (
              <button
                type="button"
                disabled={isConsolidating}
                onClick={() => setConsolidateTarget('ALL')}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider shrink-0 cursor-pointer disabled:opacity-50"
              >
                Satukan Semua ({duplicateGroups.length})
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {duplicateGroups.map((group) => (
              <div
                key={group.email}
                className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-amber-500/30 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--text-main)] truncate">
                      {group.email}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-400 shrink-0">
                      {group.all.length} Dokumen
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-400 font-mono truncate">
                    Dipertahankan: {group.canonical.id} ({group.canonical.role})
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                    Akan dihapus: {group.duplicates.map((d) => (isSyntheticAdminDocId(d.id) ? `${d.id} (placeholder)` : d.id)).join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isConsolidating}
                  onClick={() => setConsolidateTarget(group)}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={14} /> Satukan Jadi 1 Akun
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                <th className="py-4 px-6">Pengguna & Asal Pimpinan</th>
                <th className="py-4 px-6">Email Akun</th>
                <th className="py-4 px-6">Peran (Role)</th>
                <th className="py-4 px-6">Hak Akses Modul</th>
                <th className="py-4 px-6">Poin Skill</th>
                <th className="py-4 px-6 text-right">Kelola</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="w-8 h-8 border-3 border-red-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat daftar pengguna...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--text-muted)]">
                    Tidak ada akun pengguna yang sesuai kriteria pencarian.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSyifaudin = isSyifaudinAccount(u);
                  const emailGroup = duplicateGroupByEmail.get(normalizeUserEmail(u.email));
                  const isDuplicateDoc = Boolean(emailGroup && emailGroup.canonical.id !== u.id);
                  const canDeleteDuplicate = Boolean(
                    isDuplicateDoc &&
                      emailGroup &&
                      isSafeDuplicateToDelete(u, emailGroup.canonical, currentUser?.uid)
                  );
                  return (
                    <tr 
                      key={u.id} 
                      className={cn(
                        "transition-colors group",
                        isDuplicateDoc
                          ? "bg-amber-500/5 hover:bg-amber-500/10"
                          : isSyifaudin
                            ? "bg-red-500/5 hover:bg-red-500/10"
                            : "hover:bg-[var(--bg-app)]/40"
                      )}
                    >
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-10 h-10 rounded-2xl flex items-center justify-center font-black",
                            isSyifaudin 
                              ? "bg-red-600 text-white shadow-md shadow-red-600/30" 
                              : "bg-red-500/10 border border-red-500/20 text-red-400"
                          )}>
                            {u.displayName ? u.displayName.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-[var(--text-main)] text-sm">
                                {u.displayName || 'Pengguna Tanpa Nama'}
                              </p>
                              {isSyifaudin && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-red-600 text-white flex items-center gap-1 shadow-sm">
                                  <Star size={10} className="fill-current" /> Admin &amp; Developer Tetap
                                </span>
                              )}
                              {isDuplicateDoc && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30">
                                  Duplikat{isSyntheticAdminDocId(u.id) ? ' Placeholder' : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-0.5 flex-wrap">
                              <span>{u.banom || 'Banom belum diisi'}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[var(--text-main)]">
                                {u.tingkatanPimpinan || u.statusPimpinan || 'Belum diatur'}
                              </span>
                              {(u.asalPimpinan || u.namaSekolah) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[180px]">{u.asalPimpinan || u.namaSekolah}</span>
                                </>
                              )}
                            </div>
                            <div className="mt-1">
                              {(() => {
                                const linked = getLinkedMemberForUser(u);
                                if (linked || u.memberId) {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                                      <Link2 size={9} /> DB: {linked?.nomorIndukAnggota || u.nomorIndukAnggota || 'Terhubung'}
                                    </span>
                                  );
                                }
                                return (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                    Belum Terhubung DB Anggota
                                  </span>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-6 font-mono text-xs text-[var(--text-main)]">
                        <div>{u.email || '-'}</div>
                        {u.phoneNumber && (
                          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{u.phoneNumber}</div>
                        )}
                      </td>

                      <td className="py-4 px-6">
                        <span className={cn(
                          "px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5",
                          u.role === 'admin' || u.role === 'developer' ? "bg-red-500/10 text-red-400 border border-red-500/20" :
                          u.role === 'PC' ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20" :
                          u.role === 'PAC' ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" :
                          u.role === 'PK' ? "bg-teal-500/10 text-teal-400 border border-teal-500/20" :
                          u.role === 'PR' ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20" :
                          u.role === 'Pengurus' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                          "bg-zinc-500/10 text-zinc-400 border border-zinc-500/20"
                        )}>
                          <Shield size={11} />
                          {u.role || 'user'}
                        </span>
                      </td>

                      <td className="py-4 px-6">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isAdminOrDeveloper(u.role) ? (
                            <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-red-500/20 text-red-300">
                              Akses Penuh Semua Modul & Database
                            </span>
                          ) : (
                            <>
                              <span className={cn(
                                "px-1.5 py-0.5 rounded text-[8px] font-bold",
                                u.permissions?.canManageMembers ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-800 text-zinc-500"
                              )}>
                                Anggota
                              </span>
                              <span className={cn(
                                "px-1.5 py-0.5 rounded text-[8px] font-bold",
                                u.permissions?.canManageLetters ? "bg-sky-500/20 text-sky-600 dark:text-sky-300" : "bg-zinc-800 text-zinc-500"
                              )}>
                                Surat
                              </span>
                              <span className={cn(
                                "px-1.5 py-0.5 rounded text-[8px] font-bold",
                                u.permissions?.canManageAttendance ? "bg-teal-500/20 text-teal-300" : "bg-zinc-800 text-zinc-500"
                              )}>
                                Presensi
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-6 font-bold text-amber-400">
                        {u.poinSkill || 0} Poin
                      </td>

                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {isSyifaudin && u.role !== 'admin' && (
                            <button
                              onClick={() => handleQuickPromoteSyifaudin(u.email)}
                              className="px-2.5 py-1.5 rounded-xl bg-red-600 text-white font-black text-xs flex items-center gap-1 shadow-sm hover:bg-red-500"
                              title="Jadikan Admin Sekarang"
                            >
                              <ShieldCheck size={13} /> Jadikan Admin
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenLinkModal(u)}
                            className={cn(
                              "px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1 transition-colors",
                              getLinkedMemberForUser(u) || u.memberId
                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/25"
                                : "bg-[var(--bg-app)] hover:bg-amber-500/20 text-amber-400"
                            )}
                            title="Hubungkan atau Kelola Integrasi Database Anggota"
                          >
                            <Link2 size={13} /> {getLinkedMemberForUser(u) || u.memberId ? 'DB Terkait' : 'Tautkan DB'}
                          </button>
                          <button
                            onClick={() => handleOpenRoleModal(u)}
                            className="px-3 py-1.5 rounded-xl bg-[var(--bg-app)] hover:bg-red-500/20 text-red-400 font-bold text-xs flex items-center gap-1 transition-colors"
                          >
                            <Key size={13} /> Kelola Izin
                          </button>
                          {isSyifaudin && !canDeleteDuplicate ? (
                            <span
                              className="p-1.5 rounded-xl bg-[var(--bg-app)] text-amber-400 border border-amber-500/20"
                              title="Akun utama Admin & Developer Tetap tidak dapat dihapus"
                            >
                              <Lock size={14} />
                            </span>
                          ) : (
                            <button
                              onClick={() => setDeleteConfirmId(u.id)}
                              className="p-1.5 rounded-xl bg-[var(--bg-app)] hover:bg-rose-500/20 text-rose-400 transition-colors"
                              title={canDeleteDuplicate ? 'Hapus Dokumen Duplikat' : 'Hapus Akun'}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationFooter
          loadedCount={users.length}
          totalCount={totalCount}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadUsersPage(false)}
          entityLabel="pengguna"
        />
      </div>
    </div>
  ) : activeTab === 'security' ? (
    <SecurityHealthCheck
      users={users}
      currentUser={currentUser}
      currentRole={currentRole}
      onRefreshUsers={() => void loadUsersPage(true)}
    />
  ) : (
    <AdminModerationPanel users={users} />
  )}

  {/* Role & Permissions Change Modal */}
      <AnimatePresence>
        {isRoleModalOpen && selectedUser && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="font-black text-base text-[var(--text-main)] flex items-center gap-2">
                  <Key size={18} className="text-red-400" />
                  Ubah Hak Akses & Peran Pengguna
                </h3>
                <button onClick={() => setIsRoleModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] font-bold">
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <div className="bg-[var(--bg-app)] p-3 rounded-xl border border-[var(--border-main)] space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Pengguna Target</p>
                  <p className="font-black text-sm text-[var(--text-main)] truncate">{selectedUser.displayName || selectedUser.email}</p>
                  <p className="text-[10px] text-zinc-400 font-mono truncate">{selectedUser.email || selectedUser.id}</p>
                  <div className="pt-1.5 border-t border-[var(--border-main)] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <span className="text-[var(--text-muted)] truncate">
                      Asal:{' '}
                      <strong className="text-[var(--text-main)]">
                        {[selectedUser.banom, selectedUser.tingkatanPimpinan || selectedUser.statusPimpinan, selectedUser.asalPimpinan || selectedUser.namaSekolah]
                          .filter(Boolean)
                          .join(' · ') || 'Belum dilengkapi'}
                      </strong>
                    </span>
                    {selectedUser.tingkatanPimpinan && selectedUser.role !== selectedUser.tingkatanPimpinan && (
                      <button
                        type="button"
                        onClick={() => setNewRole(selectedUser.tingkatanPimpinan as Role)}
                        className="text-[10px] font-bold text-emerald-500 hover:underline cursor-pointer shrink-0"
                      >
                        Samakan ke {selectedUser.tingkatanPimpinan}
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-[var(--bg-app)] p-3 rounded-xl border border-[var(--border-main)] flex flex-col justify-center">
                  <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1.5">Pilih Tingkat Peran (Role)</label>
                  <select
                    value={newRole}
                    onChange={(e) => {
                      const r = e.target.value as Role;
                      setNewRole(r);
                      if (isAdminOrDeveloper(r)) {
                        setPermissions({
                          canManageMembers: true,
                          canManageLetters: true,
                          canManageAttendance: true,
                          canManageCore: true,
                          canManageUsers: true,
                          canAccessFinancials: true
                        });
                      }
                    }}
                    className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] font-bold focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <option value="admin">Administrator Penuh (Semua Hak Akses)</option>
                    <option value="developer">Developer Sistem</option>
                    {!isPermanentAdminDeveloperEmail(selectedUser.email) && (
                      <>
                        <option value="PC">PC (Pimpinan Cabang)</option>
                        <option value="PAC">PAC (Pimpinan Anak Cabang)</option>
                        <option value="PK">PK (Pimpinan Komisariat)</option>
                        <option value="PR">PR (Pimpinan Ranting)</option>
                        <option value="Pengurus">Pengurus / Koordinator</option>
                        <option value="Anggota">Anggota Terdaftar</option>
                        <option value="user">User / Tamu Umum</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">
                  Identitas Banom & Asal Pimpinan (Otoritas Admin)
                </label>
                <UserOriginSelector
                  variant="profile"
                  banom={editBanom}
                  onBanomChange={setEditBanom}
                  tingkatan={editTingkatan}
                  onTingkatanChange={(next) => {
                    setEditTingkatan(next);
                    setEditAsalDetail('');
                    if (next === 'PC') setEditKecamatan('');
                  }}
                  kecamatan={editKecamatan}
                  onKecamatanChange={setEditKecamatan}
                  detail={editAsalDetail}
                  onDetailChange={setEditAsalDetail}
                />
              </div>

              {newRole === 'PC' && (
                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2">
                  <label className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                    Jabatan Struktural PC &amp; Wewenang Terbitkan SP
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                    <input
                      type="text"
                      value={editJabatan}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditJabatan(val);
                        if (isPcSekretarisJabatan(val)) {
                          setEditIsPcSekretaris(true);
                        }
                      }}
                      placeholder="Misal: Sekretaris PC atau Sekjen PC"
                      className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-main)]"
                    />
                    <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-main)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsPcSekretaris}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEditIsPcSekretaris(checked);
                          if (checked && !editJabatan.trim()) {
                            setEditJabatan('Sekretaris PC');
                          }
                        }}
                        className="rounded accent-emerald-600"
                      />
                      <span>Wewenang Terbitkan &amp; Unggah SP (Sekjen / Sekretaris PC)</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Granular Permissions Matrix */}
              <div className="space-y-2">
                <label className="text-[11px] font-bold text-[var(--text-muted)] block">
                  Matriks Hak Akses Modul Khusus:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {[
                    { key: 'canManageMembers', label: 'Kelola Data Anggota' },
                    { key: 'canManageLetters', label: 'Kelola Persuratan' },
                    { key: 'canManageAttendance', label: 'Kelola Presensi' },
                    { key: 'canManageCore', label: 'Modul & Leaderboard CORE' },
                    { key: 'canManageUsers', label: 'Kelola Pengguna & Peran' },
                    { key: 'canAccessFinancials', label: 'Akses Keuangan & Kas' },
                  ].map(({ key, label }) => (
                    <label 
                      key={key} 
                      className={cn(
                        "flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition-all",
                        (permissions as any)[key] || isAdminOrDeveloper(newRole)
                          ? "bg-red-500/10 border-red-500/30 text-[var(--text-main)]"
                          : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]"
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isAdminOrDeveloper(newRole) ? true : !!(permissions as any)[key]}
                        disabled={isAdminOrDeveloper(newRole)}
                        onChange={(e) => {
                          setPermissions(prev => ({
                            ...prev,
                            [key]: e.target.checked
                          }));
                        }}
                        className="rounded accent-red-600"
                      />
                      <span className="font-semibold text-[11px]">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  onClick={() => setIsRoleModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] text-xs font-bold hover:text-[var(--text-main)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  onClick={handleUpdateRole}
                  className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/20 active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  Simpan Perubahan Hak Akses
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Link User <-> Member Database Modal */}
      <AnimatePresence>
        {isLinkModalOpen && linkTargetUser && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-4 shadow-2xl max-h-[90dvh] flex flex-col"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[var(--border-main)] shrink-0">
                <div>
                  <h3 className="font-black text-base text-[var(--text-main)] flex items-center gap-2">
                    <Database size={18} className="text-emerald-400" />
                    Integrasi Profil Pengguna &amp; Database Anggota
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Target akun: <strong className="text-[var(--text-main)]">{linkTargetUser.displayName || linkTargetUser.email}</strong> ({linkTargetUser.email})
                  </p>
                </div>
                <button
                  onClick={() => setIsLinkModalOpen(false)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X size={18} />
                </button>
              </div>

              {(() => {
                const currentLinked = getLinkedMemberForUser(linkTargetUser);
                const searchLower = memberSearch.toLowerCase().trim();
                const targetEmailLower = normalizeEmail(linkTargetUser.email);
                const sortedMembers = [...membersList]
                  .filter((m) => {
                    if (!searchLower) return true;
                    return (
                      String(m.namaLengkap || '').toLowerCase().includes(searchLower) ||
                      String(m.nomorIndukAnggota || '').toLowerCase().includes(searchLower) ||
                      String(m.email || '').toLowerCase().includes(searchLower) ||
                      String(m.namaSekolah || '').toLowerCase().includes(searchLower)
                    );
                  })
                  .sort((a, b) => {
                    const aExact = targetEmailLower && normalizeEmail(a.email) === targetEmailLower ? 0 : 1;
                    const bExact = targetEmailLower && normalizeEmail(b.email) === targetEmailLower ? 0 : 1;
                    if (aExact !== bExact) return aExact - bExact;
                    return String(a.namaLengkap || '').localeCompare(String(b.namaLengkap || ''));
                  });

                return (
                  <div className="space-y-4 overflow-y-auto pr-1 custom-scrollbar">
                    {currentLinked && (
                      <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs space-y-0.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                            Sedang Terhubung
                          </span>
                          <p className="font-bold text-[var(--text-main)]">
                            {currentLinked.namaLengkap} · <span className="font-mono text-emerald-400">{currentLinked.nomorIndukAnggota}</span>
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {currentLinked.organisasi || 'IPNU'} · {currentLinked.statusPimpinan} · {currentLinked.namaSekolah}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isLinkingAction}
                          onClick={handleAdminUnlinkMember}
                          className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 shrink-0"
                        >
                          <Unlink size={13} /> Putuskan Tautan
                        </button>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                      <div className="relative flex-1">
                        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          placeholder="Cari nama, NIA, email, atau sekolah anggota..."
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-500"
                        />
                      </div>
                      {!currentLinked && (
                        <button
                          type="button"
                          disabled={isLinkingAction}
                          onClick={handleAdminCreateAndLinkMember}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 shadow-md"
                        >
                          <UserPlus size={14} /> Buat &amp; Hubungkan Anggota Baru
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar">
                      {sortedMembers.length === 0 ? (
                        <p className="text-center text-xs text-[var(--text-muted)] py-6">
                          Tidak ditemukan record anggota yang cocok. Gunakan tombol &quot;Buat &amp; Hubungkan Anggota Baru&quot; di atas.
                        </p>
                      ) : (
                        sortedMembers.slice(0, 30).map((m) => {
                          const isSame = currentLinked?.id === m.id;
                          const isEmailMatch = targetEmailLower && normalizeEmail(m.email) === targetEmailLower;
                          const claimedByOther = m.userId && m.userId !== linkTargetUser.id;
                          return (
                            <div
                              key={m.id}
                              className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="font-bold text-xs text-[var(--text-main)] truncate">
                                    {m.namaLengkap}
                                  </p>
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
                                    {m.nomorIndukAnggota}
                                  </span>
                                  {isEmailMatch && (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[9px] font-bold">
                                      Email Cocok
                                    </span>
                                  )}
                                  {claimedByOther && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold">
                                      Tertaut: {m.linkedEmailMasked || 'Akun lain'}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                                  {[m.organisasi || 'IPNU', m.statusPimpinan, m.namaSekolah, m.email].filter(Boolean).join(' · ')}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={isLinkingAction || isSame}
                                onClick={() => handleAdminLinkMember(m)}
                                className={cn(
                                  "px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-all",
                                  isSame
                                    ? "bg-emerald-500/20 text-emerald-400 cursor-default"
                                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                                )}
                              >
                                {isSame ? 'Terhubung' : 'Hubungkan'}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Pengguna"
        message="Yakin ingin menghapus dokumen pengguna ini?"
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteConfirmId(null)}
      />

      <ConfirmDialog
        isOpen={!!consolidateTarget}
        title="Satukan Akun Duplikat"
        message={
          consolidateTarget === 'ALL'
            ? `Gabungkan seluruh ${duplicateGroups.length} email duplikat agar masing-masing hanya memiliki 1 akun utama dan hapus dokumen berlebih?`
            : consolidateTarget
              ? `Gabungkan data ${consolidateTarget.all.length} dokumen untuk ${consolidateTarget.email} ke akun utama (${consolidateTarget.canonical.id}) dan hapus ${consolidateTarget.duplicates.length} dokumen duplikat?`
              : ''
        }
        onConfirm={() => void handleConfirmConsolidate()}
        onCancel={() => setConsolidateTarget(null)}
      />
    </div>
  );
};

export default AdminUserManagement;
