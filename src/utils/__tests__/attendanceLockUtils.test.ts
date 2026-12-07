import { describe, expect, it } from 'vitest';
import {
  buildParticipantLockKey,
  createEmptyAttendanceLockState,
  selectAttendanceMethod,
  markAttendanceMethodFailed,
  markAttendanceCompleted,
  canAccessAttendanceMethod,
  type AttendanceSystemMethodId,
  type PublicAttendanceMethodId,
} from '../attendanceLockUtils';

describe('attendanceLockUtils', () => {
  it('locks alternative options once user picks one method and rejects switching unless it fails', () => {
    const key = buildParticipantLockKey('uid-123', '3209.01.001');
    expect(key).toBe('nia:3209.01.001');

    let state = createEmptyAttendanceLockState<PublicAttendanceMethodId>('agenda-1', key);
    const firstPick = selectAttendanceMethod(state, 'kta_scan');
    expect(firstPick.accepted).toBe(true);
    state = firstPick.nextState;

    // Switching to another option is blocked while kta_scan has not failed
    const switchAttempt = selectAttendanceMethod(state, 'dynamic_qr');
    expect(switchAttempt.accepted).toBe(false);
    expect(switchAttempt.reason).toContain('terkunci');
    expect(canAccessAttendanceMethod(state, 'web_form')).toMatchObject({
      allowed: false,
      status: 'locked',
    });

    // When kta_scan explicitly fails, other options unlock and kta_scan stays blocked
    state = markAttendanceMethodFailed(state, 'kta_scan', 'Kamera tidak tersedia', ['kta_scan', 'dynamic_qr', 'web_form']);
    expect(canAccessAttendanceMethod(state, 'kta_scan')).toMatchObject({
      allowed: false,
      status: 'failed',
    });
    expect(canAccessAttendanceMethod(state, 'web_form')).toMatchObject({
      allowed: true,
      status: 'available',
    });

    const fallbackPick = selectAttendanceMethod(state, 'web_form');
    expect(fallbackPick.accepted).toBe(true);
    state = fallbackPick.nextState;
    expect(canAccessAttendanceMethod(state, 'dynamic_qr')).toMatchObject({
      allowed: false,
      status: 'locked',
    });
  });

  it('locks all options permanently for an agenda once attendance succeeds (max 1x check-in)', () => {
    let state = createEmptyAttendanceLockState<AttendanceSystemMethodId>('agenda-2', 'uid:user-99');
    state = selectAttendanceMethod(state, 'qr').nextState;
    state = markAttendanceCompleted(state, 'qr', 'att-555', 'Ahmad Fauzi');

    for (const method of ['qr', 'face', 'dual', 'manual_guest'] as AttendanceSystemMethodId[]) {
      expect(canAccessAttendanceMethod(state, method)).toMatchObject({
        allowed: false,
        status: 'completed',
      });
      expect(selectAttendanceMethod(state, method).accepted).toBe(false);
    }

    // Even calling markAttendanceMethodFailed cannot undo completion
    const afterFailCall = markAttendanceMethodFailed(state, 'qr', 'Late error');
    expect(afterFailCall.completedMethod).toBe('qr');
  });

  it('resets failed methods if every available option failed so user is not stranded', () => {
    const methods: PublicAttendanceMethodId[] = ['kta_scan', 'dynamic_qr', 'web_form'];
    let state = createEmptyAttendanceLockState<PublicAttendanceMethodId>('agenda-3', 'uid:user-77');
    state = markAttendanceMethodFailed(state, 'kta_scan', 'Kamera error', methods);
    state = markAttendanceMethodFailed(state, 'dynamic_qr', 'QR kadaluarsa', methods);
    state = markAttendanceMethodFailed(state, 'web_form', 'Gangguan jaringan', methods);

    expect(canAccessAttendanceMethod(state, 'web_form').allowed).toBe(true);
    expect(state.lockedMethod).toBeNull();
  });
});
