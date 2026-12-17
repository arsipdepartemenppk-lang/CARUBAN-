import { 
  collection, 
  addDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  where,
  getDocs,
  limit
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';

export interface LetterAuditLog {
  id?: string;
  letterId?: string;
  letterNumber: string;
  letterTitle: string;
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  action: 'CREATE' | 'UPDATE' | 'SIGN_KETUA' | 'SIGN_SEKRETARIS' | 'SIGN_PANITIA' | 'PRINT' | 'EXPORT_PDF';
  actionLabel: string;
  performedBy: string;
  userEmail: string;
  userLevel: string;
  details: string;
  timestamp: string;
}

const LOCAL_STORAGE_KEY = 'caruban_letter_audit_logs_v1';

// Get local logs from localStorage
export function getLocalAuditLogs(): LetterAuditLog[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Save local logs
function saveLocalAuditLogs(logs: LetterAuditLog[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(logs.slice(0, 200)));
  } catch {
    // Ignore storage errors
  }
}

/**
  * Adds a new audit trail activity log entry for a document
  */
export async function addLetterAuditLog(log: Omit<LetterAuditLog, 'id' | 'timestamp'>): Promise<string> {
  const timestamp = new Date().toISOString();
  const fullLog: LetterAuditLog = {
    ...log,
    timestamp,
  };

  // 1. Update local storage for immediate offline availability
  const currentLogs = getLocalAuditLogs();
  const updatedLogs = [fullLog, ...currentLogs];
  saveLocalAuditLogs(updatedLogs);

  // 2. Persist to Firestore if online & authenticated
  try {
    const docRef = await addDoc(collection(db, 'letter_audit_logs'), fullLog);
    return docRef.id;
  } catch (error) {
    console.warn('Failed to save audit log to Firestore (using local fallback):', error);
    try {
      handleFirestoreError(error, OperationType.CREATE, 'letter_audit_logs');
    } catch {
      // Return synthetic id when offline/error
    }
    return `local-${Date.now()}`;
  }
}

/**
  * Subscribes to real-time audit logs for a specific letter (or all letters if letterNumber is null)
  */
export function subscribeLetterAuditLogs(
  letterNumber: string | null,
  callback: (logs: LetterAuditLog[]) => void
) {
  const colRef = collection(db, 'letter_audit_logs');
  
  let q;
  if (letterNumber) {
    q = query(colRef, where('letterNumber', '==', letterNumber), orderBy('timestamp', 'desc'), limit(50));
  } else {
    q = query(colRef, orderBy('timestamp', 'desc'), limit(100));
  }

  return onSnapshot(q, (snapshot) => {
    const logs: LetterAuditLog[] = snapshot.docs
      .map(doc => ({
        id: doc.id,
        ...doc.data()
      } as LetterAuditLog))
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
      .slice(0, letterNumber ? 50 : 100);

    callback(logs);
  }, (err) => {
    console.warn('Snapshot error for audit logs, loading local fallback:', err);
    // Fallback to local storage if Firestore fails
    const local = getLocalAuditLogs();
    const filtered = letterNumber 
      ? local.filter(l => l.letterNumber === letterNumber) 
      : local;
    callback(filtered);
  });
}
