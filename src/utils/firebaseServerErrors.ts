/**
 * Classifies Firebase Admin SDK errors caused by missing GCP IAM permissions
 * (e.g., `cloudmessaging.messages.create` denied on Starter Tier containers
 * or Firestore `PERMISSION_DENIED` / gRPC code 7).
 */
export function isFirebaseIamPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    if (typeof err === 'string') {
      return matchesIamPermissionPattern(err);
    }
    return false;
  }

  const record = err as Record<string, unknown>;
  const errorInfo =
    record.errorInfo && typeof record.errorInfo === 'object'
      ? (record.errorInfo as Record<string, unknown>)
      : null;

  const code = record.code ?? errorInfo?.code;
  if (code === 7 || code === '7') {
    return true;
  }

  const statusCode = record.statusCode ?? record.status ?? errorInfo?.statusCode;
  if (statusCode === 403 || statusCode === '403') {
    return true;
  }

  if (typeof code === 'string') {
    const normalizedCode = code.trim().toLowerCase();
    if (
      normalizedCode === 'permission-denied' ||
      normalizedCode === 'permission_denied' ||
      normalizedCode === 'messaging/third-party-auth-error' ||
      normalizedCode === 'messaging/authentication-error' ||
      normalizedCode === 'messaging/mismatched-credential' ||
      normalizedCode === 'app/invalid-credential'
    ) {
      return true;
    }
  }

  const messageParts = [
    typeof record.message === 'string' ? record.message : '',
    typeof errorInfo?.message === 'string' ? errorInfo.message : '',
    typeof record.details === 'string' ? record.details : '',
  ]
    .filter(Boolean)
    .join(' ');

  return matchesIamPermissionPattern(messageParts);
}

function matchesIamPermissionPattern(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return (
    lower.includes('permission_denied') ||
    lower.includes('cloudmessaging.messages.create') ||
    /permission\s+['"][^'"]+['"]\s+denied/.test(lower) ||
    lower.includes('denied on resource') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('caller does not have permission') ||
    lower.includes('does not have firebasecloudmessaging')
  );
}
