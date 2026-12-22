import { initializeApp } from 'firebase/app';
import { getAuth, setPersistence, browserLocalPersistence, inMemoryPersistence } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getMessaging, isSupported, type Messaging } from 'firebase/messaging';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId = (firebaseConfig as any).firestoreDatabaseId;

// Silence verbose connection delay / offline mode logs from the Firestore SDK
try {
  setLogLevel('silent');
} catch {
  // Ignore
}

const isIframeContext = (() => {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

const MAX_FIRESTORE_CACHE_BYTES = 40 * 1024 * 1024; // 40 MB safe cap for mobile APK/WebView

// Initialize Firestore with auto-detected long polling for proxied/iframe environments,
// and use memoryLocalCache inside iframes to avoid multi-tab IndexedDB lock contention.
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        localCache: isIframeContext
          ? memoryLocalCache()
          : persistentLocalCache({
              cacheSizeBytes: MAX_FIRESTORE_CACHE_BYTES,
              tabManager: persistentMultipleTabManager(),
            }),
        experimentalAutoDetectLongPolling: true,
      },
      firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          localCache: memoryLocalCache(),
          experimentalAutoDetectLongPolling: true,
        },
        firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firestoreDatabaseId);
    }
  }
})();

export const auth = getAuth(app);
export const authPersistenceReady: Promise<void> = (() => {
  try {
    const persistencePromise = setPersistence(
      auth,
      isIframeContext ? inMemoryPersistence : browserLocalPersistence
    ).catch(() => setPersistence(auth, inMemoryPersistence).catch(() => {}));

    const timeoutPromise = new Promise<void>((resolve) => {
      if (typeof window !== 'undefined') {
        window.setTimeout(resolve, 1500);
      } else {
        setTimeout(resolve, 1500);
      }
    });

    return Promise.race([persistencePromise, timeoutPromise]);
  } catch {
    return Promise.resolve();
  }
})();
export const storage = getStorage(app, firebaseConfig.storageBucket);
export const messaging: Messaging | null = (() => {
  try {
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window
    ) {
      // isSupported is synchronous or async, but getMessaging throws if unsupported-browser
      return null; // Keep null or wrap async check if needed
    }
  } catch {
    // Browser / iframe context does not support FCM Push API
  }
  return null;
})();

async function verifyFirestoreRestConfig(): Promise<'valid' | 'invalid_config' | 'network_unreachable'> {
  if (typeof fetch === 'undefined' || !firebaseConfig?.projectId || !firebaseConfig?.apiKey) {
    return 'invalid_config';
  }
  const dbId = firestoreDatabaseId || '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? window.setTimeout(() => controller.abort(), 5000) : null;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    const text = await res.text().catch(() => '');
    if (res.status === 200) return 'valid';
    if (res.status === 403) {
      if (text.includes('SERVICE_DISABLED') || text.includes('API_KEY_INVALID')) {
        return 'invalid_config';
      }
      return 'valid';
    }
    if (res.status === 400 || res.status === 404) {
      return 'invalid_config';
    }
    return 'network_unreachable';
  } catch {
    return 'network_unreachable';
  } finally {
    if (timeout !== null) window.clearTimeout(timeout);
  }
}

async function testConnection() {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const probe = () => getDocFromServer(doc(db, 'test', 'connection'));
  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        await enableNetwork(db).catch(() => {});
        await probe();
        return;
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          const restStatus = await verifyFirestoreRestConfig();
          if (restStatus === 'invalid_config') {
            console.error('Please check your Firebase configuration.');
          }
        }
      }
    }
  }
}
void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null = null, authInstance?: any) {
  const currentAuth = authInstance || auth;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentAuth.currentUser?.uid,
      email: currentAuth.currentUser?.email,
      emailVerified: currentAuth.currentUser?.emailVerified,
      isAnonymous: currentAuth.currentUser?.isAnonymous,
      tenantId: currentAuth.currentUser?.tenantId,
      providerInfo: currentAuth.currentUser?.providerData.map((provider: any) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
