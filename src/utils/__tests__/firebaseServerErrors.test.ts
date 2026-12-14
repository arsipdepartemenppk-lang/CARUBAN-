import { describe, expect, it } from 'vitest';
import { isFirebaseIamPermissionError } from '../firebaseServerErrors';

describe('isFirebaseIamPermissionError', () => {
  it('detects FirebaseMessagingError for cloudmessaging.messages.create denial', () => {
    const err = {
      errorInfo: {
        code: 'messaging/unknown-error',
        message:
          "Permission 'cloudmessaging.messages.create' denied on resource '//cloudresourcemanager.googleapis.com/projects/gen-lang-client-0210904855' (or it may not exist).",
      },
      code: 'messaging/unknown-error',
      message:
        "Permission 'cloudmessaging.messages.create' denied on resource '//cloudresourcemanager.googleapis.com/projects/gen-lang-client-0210904855' (or it may not exist).",
    };
    expect(isFirebaseIamPermissionError(err)).toBe(true);
  });

  it('detects gRPC code 7 and PERMISSION_DENIED errors', () => {
    expect(isFirebaseIamPermissionError({ code: 7, message: '7 PERMISSION_DENIED: Missing permissions' })).toBe(true);
    expect(isFirebaseIamPermissionError(new Error('PERMISSION_DENIED: Caller does not have permission'))).toBe(true);
    expect(isFirebaseIamPermissionError({ statusCode: 403, message: 'Forbidden' })).toBe(true);
  });

  it('detects standard FCM auth/credential error codes', () => {
    expect(isFirebaseIamPermissionError({ code: 'messaging/third-party-auth-error' })).toBe(true);
    expect(isFirebaseIamPermissionError({ code: 'messaging/authentication-error' })).toBe(true);
    expect(isFirebaseIamPermissionError({ code: 'app/invalid-credential' })).toBe(true);
  });

  it('returns false for non-permission errors and nullish values', () => {
    expect(isFirebaseIamPermissionError(null)).toBe(false);
    expect(isFirebaseIamPermissionError(undefined)).toBe(false);
    expect(isFirebaseIamPermissionError(new Error('Network timeout while connecting'))).toBe(false);
    expect(isFirebaseIamPermissionError({ code: 'messaging/invalid-argument', message: 'Invalid token format' })).toBe(
      false
    );
  });
});
