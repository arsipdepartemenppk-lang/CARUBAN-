import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { useFirebase } from '../FirebaseProvider';
import { canPublishWorkspaceSk, isAdminOrDeveloper } from '../../utils/rbac';
import {
  logWorkspaceAudit,
  resolveWorkspaceCapability,
} from '../../services/workspaceService';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
} from '../../types/workspace';

export interface WorkspaceOption {
  workspace: Workspace;
  membership: WorkspaceMember;
}

interface WorkspaceContextValue {
  availableWorkspaces: WorkspaceOption[];
  pendingWorkspaces: Workspace[];
  activeWorkspaceId: 'personal' | string;
  activeWorkspace: Workspace | null;
  activeMembership: WorkspaceMember | null;
  capability: WorkspaceCapability;
  canPublishSk: boolean;
  loading: boolean;
  switchWorkspace: (workspaceId: 'personal' | string) => Promise<void>;
  recordWorkspaceAudit: (
    action: string,
    summary: string,
    targetCollection?: string,
    targetId?: string,
    metadata?: Record<string, any>
  ) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const STORAGE_PREFIX = 'caruban_active_workspace_';

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, userData, role } = useFirebase();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [membershipsByUid, setMembershipsByUid] = useState<WorkspaceMember[]>([]);
  const [membershipsByNia, setMembershipsByNia] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(false);

  const storageKey = user?.uid ? `${STORAGE_PREFIX}${user.uid}` : `${STORAGE_PREFIX}anon`;
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<'personal' | string>('personal');

  // Restore saved workspace choice per UID
  useEffect(() => {
    if (!user?.uid) {
      setActiveWorkspaceId('personal');
      return;
    }
    try {
      const saved = localStorage.getItem(storageKey);
      setActiveWorkspaceId(saved && saved !== 'personal' ? saved : 'personal');
    } catch {
      setActiveWorkspaceId('personal');
    }
  }, [user?.uid, storageKey]);

  const isGlobalAdmin = isAdminOrDeveloper(role);
  const isDeveloper = role === 'developer';

  // Subscribe to active workspaces + user's own pending workspaces
  useEffect(() => {
    if (!user?.uid) {
      setWorkspaces([]);
      setMembershipsByUid([]);
      setMembershipsByNia([]);
      return;
    }

    setLoading(true);
    const activeMap = new Map<string, Workspace>();
    const ownMap = new Map<string, Workspace>();

    const syncCombined = () => {
      const merged = new Map<string, Workspace>();
      ownMap.forEach((v, k) => merged.set(k, v));
      activeMap.forEach((v, k) => merged.set(k, v));
      setWorkspaces(Array.from(merged.values()));
      setLoading(false);
    };

    const qActive = isGlobalAdmin
      ? query(collection(db, 'workspaces'), limit(200))
      : query(collection(db, 'workspaces'), where('status_sk', '==', 'active'), limit(200));

    const unsubActive = onSnapshot(
      qActive,
      (snap) => {
        activeMap.clear();
        snap.docs.forEach((d) => {
          activeMap.set(d.id, { id: d.id, ...d.data() } as Workspace);
        });
        syncCombined();
      },
      (err) => {
        console.warn('Workspace list snapshot notice:', err?.message || err);
        setLoading(false);
      }
    );

    const unsubOwn = onSnapshot(
      query(collection(db, 'workspaces'), where('created_by', '==', user.uid), limit(100)),
      (snap) => {
        ownMap.clear();
        snap.docs.forEach((d) => {
          ownMap.set(d.id, { id: d.id, ...d.data() } as Workspace);
        });
        syncCombined();
      },
      () => {}
    );

    const unsubUidMembers = onSnapshot(
      query(collection(db, 'workspace_members'), where('uid', '==', user.uid), limit(100)),
      (snap) => {
        setMembershipsByUid(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceMember))
        );
      },
      (err) => {
        console.warn('Workspace membership uid snapshot notice:', err?.message || err);
      }
    );

    let unsubNiaMembers: (() => void) | null = null;
    const nia = String(userData?.nomorIndukAnggota || '').trim();
    if (nia) {
      unsubNiaMembers = onSnapshot(
        query(collection(db, 'workspace_members'), where('nia', '==', nia), limit(100)),
        (snap) => {
          setMembershipsByNia(
            snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceMember))
          );
        },
        (err) => {
          console.warn('Workspace membership NIA snapshot notice:', err?.message || err);
        }
      );
    } else {
      setMembershipsByNia([]);
    }

    return () => {
      unsubActive();
      unsubOwn();
      unsubUidMembers();
      if (unsubNiaMembers) unsubNiaMembers();
    };
  }, [user?.uid, userData?.nomorIndukAnggota, isGlobalAdmin]);

  const personalMemberships = useMemo(() => {
    const map = new Map<string, WorkspaceMember>();
    [...membershipsByNia, ...membershipsByUid].forEach((m) => {
      if (m.is_active === false) return;
      map.set(m.workspace_id, m);
    });
    return map;
  }, [membershipsByUid, membershipsByNia]);

  // Auto-claim non-canonical SK memberships (e.g. wsId_m_0_timestamp matched via NIA)
  // into canonical wsId_uid docs so Firestore security rules (isWorkspaceActiveMember) pass.
  const claimedSourceDocsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    claimedSourceDocsRef.current.clear();
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    const uid = user.uid;
    const pendingClaims = Array.from(personalMemberships.values()).filter((m) => {
      const canonicalId = `${m.workspace_id}_${uid}`;
      if (!m.id || m.id === canonicalId) return false;
      if (m.is_active === false) return false;
      if (claimedSourceDocsRef.current.has(m.id)) return false;
      const ws = workspaces.find((w) => w.id === m.workspace_id);
      if (!ws || ws.status_sk !== 'active') return false;
      return true;
    });

    if (pendingClaims.length === 0) return;

    const nowIso = new Date().toISOString();
    const batch = writeBatch(db);

    pendingClaims.forEach((src) => {
      claimedSourceDocsRef.current.add(src.id);
      const canonicalId = `${src.workspace_id}_${uid}`;
      const { id: _unusedId, ...rest } = src as any;

      batch.set(doc(db, 'workspace_members', canonicalId), {
        ...rest,
        uid,
        is_active: true,
        claimed_from_doc_id: src.id,
        updated_at: nowIso,
      });

      batch.update(doc(db, 'workspace_members', src.id), {
        uid,
        is_active: false,
        migrated_to_doc_id: canonicalId,
        updated_at: nowIso,
      });
    });

    batch.commit().catch((err) => {
      pendingClaims.forEach((src) => claimedSourceDocsRef.current.delete(src.id));
      console.warn('Workspace canonical member claim notice:', err?.message || err);
    });
  }, [user?.uid, personalMemberships, workspaces]);

  const availableWorkspaces = useMemo<WorkspaceOption[]>(() => {
    const targetWorkspaces = isDeveloper
      ? workspaces
      : workspaces.filter((w) => w.status_sk === 'active');
    const list: WorkspaceOption[] = [];

    targetWorkspaces.forEach((ws) => {
      const ownMem = personalMemberships.get(ws.id);
      if (ownMem) {
        list.push({ workspace: ws, membership: ownMem });
      } else if (isGlobalAdmin && user?.uid) {
        // Admin Utama & Developer can enter any Ruang Kerja Pimpinan
        list.push({
          workspace: ws,
          membership: {
            id: `${ws.id}_admin_${user.uid}`,
            workspace_id: ws.id,
            uid: user.uid,
            nia: userData?.nomorIndukAnggota || '-',
            nama:
              userData?.displayName ||
              user.displayName ||
              (isDeveloper ? 'Developer Sistem' : 'Admin Utama'),
            email: user.email || '',
            unit_bidang: isDeveloper ? 'Developer Sistem' : 'Admin Utama Sistem',
            jabatan: isDeveloper ? 'Developer (Kendali Penuh)' : 'Administrator Utama',
            role_workspace: 'WAKIL_ADMIN',
            tupoksi: isDeveloper
              ? 'Kendali Penuh Ruang Kerja Pimpinan & Sistem'
              : 'Supervisi & Moderasi Ruang Kerja Pimpinan',
            is_koorzon: false,
            assigned_zona: ws.zona_koorzon || '',
            covered_kecamatan: ws.covered_kecamatan || [],
            access_valid_from: '2020-01-01',
            access_valid_until: '2099-12-31',
            is_active: true,
          },
        });
      }
    });

    const statusOrder: Record<string, number> = {
      active: 0,
      pending: 1,
      expired: 2,
      rejected: 3,
    };

    return list.sort((a, b) => {
      const sDiff =
        (statusOrder[a.workspace.status_sk] ?? 9) - (statusOrder[b.workspace.status_sk] ?? 9);
      if (sDiff !== 0) return sDiff;
      return String(a.workspace.nama_lembaga || '').localeCompare(
        String(b.workspace.nama_lembaga || '')
      );
    });
  }, [
    workspaces,
    personalMemberships,
    isGlobalAdmin,
    isDeveloper,
    user?.uid,
    user?.email,
    user?.displayName,
    userData,
  ]);

  const activeWorkspacesById = useMemo(() => {
    const map = new Map<string, Workspace>();
    workspaces.forEach((w) => map.set(w.id, w));
    return map;
  }, [workspaces]);

  const canPublishSk = useMemo(
    () =>
      canPublishWorkspaceSk({
        role,
        userData,
        activeMemberships: Array.from(personalMemberships.values()),
        activeWorkspacesById,
      }),
    [role, userData, personalMemberships, activeWorkspacesById]
  );

  const pendingWorkspaces = useMemo(
    () =>
      isGlobalAdmin || canPublishSk
        ? workspaces.filter(
            (w) => w.status_sk === 'pending' && (!user?.uid || w.created_by === user.uid || isGlobalAdmin)
          )
        : [],
    [workspaces, user?.uid, isGlobalAdmin, canPublishSk]
  );

  // Reset to personal mode if previously selected workspace is no longer active/authorized
  useEffect(() => {
    if (loading || activeWorkspaceId === 'personal') return;
    if (availableWorkspaces.length === 0) {
      setActiveWorkspaceId('personal');
      try {
        localStorage.setItem(storageKey, 'personal');
      } catch {
        // ignore storage error
      }
      return;
    }
    const stillValid = availableWorkspaces.some((item) => item.workspace.id === activeWorkspaceId);
    if (!stillValid) {
      setActiveWorkspaceId('personal');
      try {
        localStorage.setItem(storageKey, 'personal');
      } catch {
        // ignore storage error
      }
    }
  }, [activeWorkspaceId, availableWorkspaces, loading, storageKey]);

  const activeOption = useMemo(
    () =>
      activeWorkspaceId === 'personal'
        ? null
        : availableWorkspaces.find((item) => item.workspace.id === activeWorkspaceId) || null,
    [activeWorkspaceId, availableWorkspaces]
  );

  const activeWorkspace = activeOption?.workspace || null;
  const activeMembership = activeOption?.membership || null;

  const capability = useMemo(
    () => resolveWorkspaceCapability(activeWorkspace, activeMembership, new Date(), role),
    [activeWorkspace, activeMembership, role]
  );

  const switchWorkspace = async (workspaceId: 'personal' | string) => {
    setActiveWorkspaceId(workspaceId);
    try {
      localStorage.setItem(storageKey, workspaceId);
    } catch {
      // ignore storage error
    }

    if (!user?.uid) return;
    const targetOpt = availableWorkspaces.find((o) => o.workspace.id === workspaceId);
    const actorName = userData?.displayName || user.displayName || user.email || 'Pengguna';

    if (targetOpt) {
      await logWorkspaceAudit({
        workspaceId: targetOpt.workspace.id,
        workspaceName: targetOpt.workspace.nama_lembaga,
        actor: { uid: user.uid, actorName, actorEmail: user.email },
        roleWorkspace: isDeveloper ? 'DEVELOPER' : targetOpt.membership.role_workspace,
        action: 'SWITCH_WORKSPACE_ENTER',
        summary: `${actorName} beralih masuk ke Ruang Kerja ${targetOpt.workspace.nama_lembaga} sebagai ${isDeveloper ? 'Developer (Kendali Penuh)' : targetOpt.membership.jabatan}.`,
      });
    } else if (activeWorkspace) {
      await logWorkspaceAudit({
        workspaceId: activeWorkspace.id,
        workspaceName: activeWorkspace.nama_lembaga,
        actor: { uid: user.uid, actorName, actorEmail: user.email },
        roleWorkspace: isDeveloper ? 'DEVELOPER' : activeMembership?.role_workspace || 'PERSONAL',
        action: 'SWITCH_WORKSPACE_PERSONAL',
        summary: `${actorName} kembali ke mode Akun Personal.`,
      });
    }
  };

  const recordWorkspaceAudit = async (
    action: string,
    summary: string,
    targetCollection?: string,
    targetId?: string,
    metadata?: Record<string, any>
  ) => {
    if (!user?.uid || !activeWorkspace) return;
    const actorName = userData?.displayName || user.displayName || user.email || 'Pengguna';
    await logWorkspaceAudit({
      workspaceId: activeWorkspace.id,
      workspaceName: activeWorkspace.nama_lembaga,
      actor: { uid: user.uid, actorName, actorEmail: user.email },
      roleWorkspace: isDeveloper ? 'DEVELOPER' : activeMembership?.role_workspace || 'PERSONAL',
      action,
      targetCollection,
      targetId,
      summary,
      metadata,
    });
  };

  return (
    <WorkspaceContext.Provider
      value={{
        availableWorkspaces,
        pendingWorkspaces,
        activeWorkspaceId,
        activeWorkspace,
        activeMembership,
        capability,
        canPublishSk,
        loading,
        switchWorkspace,
        recordWorkspaceAudit,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
