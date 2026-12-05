import { db, auth } from '../firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';

export interface BugReport {
  message: string;
  stack?: string;
  componentStack?: string;
  url: string;
  userAgent: string;
  timestamp: any;
  userId?: string;
  userEmail?: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  context?: any;
}

export async function reportBug(error: any, severity: BugReport['severity'] = 'medium', context?: any) {
  try {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const report: Record<string, any> = {
      message: rawMessage.slice(0, 1000),
      url: (typeof window !== 'undefined' ? window.location.href : '').slice(0, 500),
      userAgent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 300),
      timestamp: serverTimestamp(),
      severity,
    };
    if (error instanceof Error && error.stack) {
      report.stack = error.stack.slice(0, 4000);
    }
    if (auth.currentUser?.uid) {
      report.userId = auth.currentUser.uid;
    }
    if (auth.currentUser?.email) {
      report.userEmail = auth.currentUser.email;
    }
    if (context !== undefined) {
      report.context = context;
    }

    console.warn('Reporting bug to system...', report);

    if (!auth.currentUser) {
      return false;
    }

    await addDoc(collection(db, 'system_bugs'), report);
    return true;
  } catch (reportError) {
    console.error('Failed to report bug:', reportError);
    return false;
  }
}

/**
 * Automatically catches and reports errors in a promise.
 */
export function withBugReporting<T>(
  promise: Promise<T>,
  severity: BugReport['severity'] = 'medium',
  context?: any
): Promise<T> {
  return promise.catch((error) => {
    reportBug(error, severity, context);
    throw error;
  });
}
