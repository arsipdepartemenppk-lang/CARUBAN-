import { safeLocalStorage } from './safeStorage';

export type AttendanceSystemMethodId = 'qr' | 'face' | 'dual' | 'manual_guest';
export type PublicAttendanceMethodId = 'kta_scan' | 'dynamic_qr' | 'web_form';

export interface AgendaAttendanceLockState<M extends string = string> {
  agendaId: string;
  participantKey: string;
  lockedMethod: M | null;
  failedMethods: Record<string, string>;
  completedMethod: M | null;
  completedRecordId: string | null;
  completedAt: string | null;
  completedName: string | null;
  updatedAt: string;
}

const STORAGE_PREFIX = 'caruban_attendance_lock_v2';

export function buildParticipantLockKey(
  uid?: string | null,
  nia?: string | null,
  fallback = 'device-guest'
): string {
  const cleanNia = String(nia || '').trim().toUpperCase();
  if (cleanNia && cleanNia !== 'GUEST' && cleanNia !== 'KADER') {
    return `nia:${cleanNia}`;
  }
  const cleanUid = String(uid || '').trim();
  if (cleanUid) {
    return `uid:${cleanUid}`;
  }
  return `anon:${fallback}`;
}

export function createEmptyAttendanceLockState<M extends string = string>(
  agendaId: string,
  participantKey: string
): AgendaAttendanceLockState<M> {
  return {
    agendaId,
    participantKey,
    lockedMethod: null,
    failedMethods: {},
    completedMethod: null,
    completedRecordId: null,
    completedAt: null,
    completedName: null,
    updatedAt: new Date().toISOString(),
  };
}

function getStorageKey(scope: string, agendaId: string, participantKey: string): string {
  return `${STORAGE_PREFIX}:${scope}:${agendaId}:${participantKey}`;
}

export function loadAttendanceLockState<M extends string = string>(
  scope: string,
  agendaId: string,
  participantKey: string
): AgendaAttendanceLockState<M> {
  if (!agendaId) {
    return createEmptyAttendanceLockState<M>(agendaId, participantKey);
  }
  try {
    const raw = safeLocalStorage.getItem(getStorageKey(scope, agendaId, participantKey));
    if (!raw) return createEmptyAttendanceLockState<M>(agendaId, participantKey);
    const parsed = JSON.parse(raw);
    return {
      agendaId,
      participantKey,
      lockedMethod: parsed?.lockedMethod ?? null,
      failedMethods:
        parsed?.failedMethods && typeof parsed.failedMethods === 'object'
          ? parsed.failedMethods
          : {},
      completedMethod: parsed?.completedMethod ?? null,
      completedRecordId: parsed?.completedRecordId ?? null,
      completedAt: parsed?.completedAt ?? null,
      completedName: parsed?.completedName ?? null,
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return createEmptyAttendanceLockState<M>(agendaId, participantKey);
  }
}

export function saveAttendanceLockState<M extends string = string>(
  scope: string,
  state: AgendaAttendanceLockState<M>
): void {
  if (!state.agendaId) return;
  try {
    safeLocalStorage.setItem(
      getStorageKey(scope, state.agendaId, state.participantKey),
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function selectAttendanceMethod<M extends string = string>(
  state: AgendaAttendanceLockState<M>,
  method: M
): { nextState: AgendaAttendanceLockState<M>; accepted: boolean; reason?: string } {
  if (state.completedMethod) {
    return {
      nextState: state,
      accepted: false,
      reason: 'Anda sudah melakukan absensi pada agenda ini (maksimal 1 kali).',
    };
  }
  if (state.failedMethods[method]) {
    return {
      nextState: state,
      accepted: false,
      reason: `Opsi ini gagal (${state.failedMethods[method]}). Silakan pilih opsi absensi lain yang masih tersedia.`,
    };
  }
  if (state.lockedMethod && state.lockedMethod !== method) {
    return {
      nextState: state,
      accepted: false,
      reason: 'Anda sudah memilih satu opsi absensi. Opsi lain terkunci kecuali opsi pilihan Anda gagal.',
    };
  }
  if (state.lockedMethod === method) {
    return { nextState: state, accepted: true };
  }
  return {
    nextState: {
      ...state,
      lockedMethod: method,
      updatedAt: new Date().toISOString(),
    },
    accepted: true,
  };
}

export function markAttendanceMethodFailed<M extends string = string>(
  state: AgendaAttendanceLockState<M>,
  method: M,
  failureReason: string,
  allMethods?: readonly M[]
): AgendaAttendanceLockState<M> {
  if (state.completedMethod) return state;

  const updatedFailed: Record<string, string> = {
    ...state.failedMethods,
    [method]: failureReason || 'Verifikasi opsi absensi gagal.',
  };

  // If every single method failed, allow choosing a fresh attempt from non-blocked fallback
  const everyFailed =
    Array.isArray(allMethods) &&
    allMethods.length > 0 &&
    allMethods.every((m) => Boolean(updatedFailed[m]));

  return {
    ...state,
    lockedMethod: null,
    failedMethods: everyFailed ? {} : updatedFailed,
    updatedAt: new Date().toISOString(),
  };
}

export function markAttendanceCompleted<M extends string = string>(
  state: AgendaAttendanceLockState<M>,
  method: M,
  recordId?: string | null,
  completedName?: string | null
): AgendaAttendanceLockState<M> {
  return {
    ...state,
    lockedMethod: method,
    completedMethod: method,
    completedRecordId: recordId || state.completedRecordId || 'recorded',
    completedAt: new Date().toISOString(),
    completedName: completedName || state.completedName,
    updatedAt: new Date().toISOString(),
  };
}

export function canAccessAttendanceMethod<M extends string = string>(
  state: AgendaAttendanceLockState<M>,
  method: M
): { allowed: boolean; status: 'available' | 'active' | 'locked' | 'failed' | 'completed'; reason?: string } {
  if (state.completedMethod) {
    return {
      allowed: false,
      status: 'completed',
      reason: 'Absensi telah selesai (maksimal 1 kali per agenda).',
    };
  }
  if (state.failedMethods[method]) {
    return {
      allowed: false,
      status: 'failed',
      reason: state.failedMethods[method],
    };
  }
  if (state.lockedMethod && state.lockedMethod !== method) {
    return {
      allowed: false,
      status: 'locked',
      reason: 'Terkunci — Anda telah memilih opsi absensi lain.',
    };
  }
  if (state.lockedMethod === method) {
    return { allowed: true, status: 'active' };
  }
  return { allowed: true, status: 'available' };
}
