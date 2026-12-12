import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  ChevronDown,
  Clock,
  Compass,
  FolderKanban,
  ShieldCheck,
  User,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useWorkspace } from './WorkspaceProvider';
import { isAdminOrDeveloper } from '../../utils/rbac';
import { getWorkspaceRoleLabel } from '../../services/workspaceService';
import { resolveEffectiveWorkspaceSkDates } from '../../utils/pedomanIpnuIppnu';
import { toReadableDateString } from '../../utils/timestampUtils';

export const WorkspaceSwitcher: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const navigate = useNavigate();
  const { user, userData, role } = useFirebase();
  const {
    availableWorkspaces,
    pendingWorkspaces,
    activeWorkspaceId,
    activeWorkspace,
    activeMembership,
    capability,
    canPublishSk,
    switchWorkspace,
  } = useWorkspace();

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isGlobalAdmin = isAdminOrDeveloper(role);

  if (!user) return null;
  if (!isGlobalAdmin && availableWorkspaces.length === 0) return null;

  const personalName = userData?.displayName || user.displayName || user.email?.split('@')[0] || 'Akun Personal';
  const isWorkspaceActive = Boolean(activeWorkspace && activeMembership);
  const isDeveloper = role === 'developer';

  const handleSelect = async (targetId: 'personal' | string) => {
    setIsOpen(false);
    await switchWorkspace(targetId);
    if (targetId !== 'personal') {
      navigate('/ruang-kerja');
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'flex items-center gap-2 rounded-lg border transition-colors text-left cursor-pointer',
          compact ? 'w-full px-2.5 py-2' : 'px-2.5 py-1.5 max-w-[230px] sm:max-w-[270px]',
          isWorkspaceActive
            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
            : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:bg-[var(--bg-card)]'
        )}
        title="Beralih Ruang Kerja (Akun Personal / Ruang Kerja Pimpinan)"
      >
        <div
          className={cn(
            'w-6 h-6 rounded-md flex items-center justify-center shrink-0',
            isWorkspaceActive
              ? 'bg-emerald-600 text-white'
              : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]'
          )}
        >
          {isWorkspaceActive ? <Building2 size={13} /> : <User size={13} />}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)] leading-none">
            {isWorkspaceActive
              ? isDeveloper
                ? 'Developer · Ruang Kerja'
                : 'Ruang Kerja Aktif'
              : 'Beralih Ruang Kerja'}
          </p>
          <p className="text-xs font-semibold truncate leading-tight mt-0.5">
            {isWorkspaceActive
              ? `${activeWorkspace?.tingkatan} ${activeWorkspace?.banom}`
              : 'Akun Personal'}
          </p>
        </div>

        <ChevronDown
          size={14}
          className={cn(
            'shrink-0 text-[var(--text-muted)] transition-transform duration-150',
            isOpen && 'rotate-180'
          )}
        />
      </button>

      {isOpen && (
        <div
          className={cn(
            'absolute z-50 mt-2 w-80 max-w-[92vw] rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl p-2 space-y-1.5',
            compact ? 'left-0 right-0 w-full' : 'left-0 sm:left-auto sm:right-0'
          )}
        >
          <div className="px-2.5 py-1.5 border-b border-[var(--border-main)] flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Beralih Ruang Kerja
            </span>
            <span className="text-[10px] font-medium text-[var(--text-muted)]">
              {isDeveloper
                ? `${availableWorkspaces.length} Ruang Kerja`
                : `${availableWorkspaces.length} SK Aktif`}
            </span>
          </div>

          {/* Personal Account Option */}
          <button
            type="button"
            onClick={() => handleSelect('personal')}
            className={cn(
              'w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer',
              activeWorkspaceId === 'personal'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'hover:bg-[var(--bg-app)] text-[var(--text-main)]'
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-center shrink-0">
                <User size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">Akun Personal · {personalName}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  Peran sistem: {role || 'user'}
                </p>
              </div>
            </div>
            {activeWorkspaceId === 'personal' && <Check size={15} className="text-emerald-500 shrink-0" />}
          </button>

          {/* Approved Active Workspaces (and all workspaces for Developer) */}
          <div className="pt-1 border-t border-[var(--border-main)] space-y-1 max-h-64 overflow-y-auto custom-scrollbar">
            <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-between">
              <span>{isDeveloper ? 'Semua Ruang Kerja Pimpinan' : 'Ruang Kerja Pimpinan (SK Aktif)'}</span>
              {isDeveloper && (
                <span className="text-sky-500 font-bold">Kendali Penuh</span>
              )}
            </p>
            {availableWorkspaces.length === 0 ? (
              <div className="px-2.5 py-3 text-[11px] text-[var(--text-muted)] space-y-1">
                <p>Belum ada Ruang Kerja Pimpinan aktif yang tertaut dengan akun/NIA Anda.</p>
                {pendingWorkspaces.length > 0 && (
                  <p className="text-amber-500 font-medium">
                    {pendingWorkspaces.length} pengajuan SK sedang menunggu persetujuan Admin Utama.
                  </p>
                )}
              </div>
            ) : (
              availableWorkspaces.map(({ workspace, membership }) => {
                const selected = activeWorkspaceId === workspace.id;
                return (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => handleSelect(workspace.id)}
                    className={cn(
                      'w-full flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'hover:bg-[var(--bg-app)] text-[var(--text-main)]'
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={cn(
                          'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-black',
                          workspace.banom === 'IPPNU'
                            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {workspace.tingkatan}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold truncate">{workspace.nama_lembaga}</p>
                          {workspace.status_sk !== 'active' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[9px] font-bold uppercase shrink-0">
                              {workspace.status_sk}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {isDeveloper
                            ? 'Developer (Kendali Penuh)'
                            : `${membership.jabatan} · ${getWorkspaceRoleLabel(membership.role_workspace, membership.is_koorzon)}`}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                          <span>
                            SK s.d.{' '}
                            {toReadableDateString(
                              resolveEffectiveWorkspaceSkDates({
                                tglMulaiSk: workspace.tgl_mulai_sk,
                                tglBerakhirSk: workspace.tgl_berakhir_sk,
                                tingkatan: workspace.tingkatan,
                              }).effectiveEndDate
                            )}
                          </span>
                          {membership.is_koorzon && !isDeveloper && (
                            <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                              <Compass size={10} /> {membership.assigned_zona || 'Koorzon'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {selected && <Check size={15} className="text-emerald-500 shrink-0 mt-1" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Active Developer or Wakil Admin hint */}
          {isWorkspaceActive && capability.isDeveloperFullControl ? (
            <div className="px-2.5 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center gap-2 text-[11px]">
              <ShieldCheck size={13} className="text-sky-500 shrink-0" />
              <span className="text-sky-600 dark:text-sky-400 font-semibold">
                Mode Developer · Kendali Penuh Ruang Kerja
              </span>
            </div>
          ) : (
            isWorkspaceActive &&
            capability.isWakilAdmin && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center gap-2 text-[11px]">
                <Clock
                  size={13}
                  className={capability.isWakilAdminInWindow ? 'text-emerald-500' : 'text-amber-500'}
                />
                <span className="text-[var(--text-muted)]">
                  Akses Wakil Admin:{' '}
                  <strong
                    className={
                      capability.isWakilAdminInWindow ? 'text-emerald-500' : 'text-amber-500'
                    }
                  >
                    {capability.isWakilAdminInWindow ? 'Aktif' : 'Di luar jendela waktu'}
                  </strong>
                </span>
              </div>
            )
          )}

          {/* Footer Quick Navigation */}
          <div className="pt-1 border-t border-[var(--border-main)] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                navigate('/ruang-kerja');
              }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <FolderKanban size={14} />
              <span>
                {isWorkspaceActive
                  ? 'Buka Ruang Kerja Pimpinan'
                  : canPublishSk
                    ? 'Kelola & Terbitkan SK'
                    : 'Buka Ruang Kerja Kepengurusan'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
