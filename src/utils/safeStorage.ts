const memoryLocalFallback = new Map<string, string>();
const memorySessionFallback = new Map<string, string>();

function getNativeStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    const probeKey = '__caruban_storage_probe__';
    store.setItem(probeKey, '1');
    store.removeItem(probeKey);
    return store;
  } catch {
    return null;
  }
}

function createSafeStorage(kind: 'local' | 'session', fallback: Map<string, string>) {
  return {
    getItem(key: string): string | null {
      try {
        const native = getNativeStorage(kind);
        if (native) return native.getItem(key);
      } catch {
        // Fallback to in-memory store when storage/cookies are restricted
      }
      return fallback.has(key) ? fallback.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      fallback.set(key, value);
      try {
        const native = getNativeStorage(kind);
        if (native) native.setItem(key, value);
      } catch {
        // Ignore SecurityError / QuotaExceededError in restricted WebViews
      }
    },
    removeItem(key: string): void {
      fallback.delete(key);
      try {
        const native = getNativeStorage(kind);
        if (native) native.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    },
    keys(): string[] {
      try {
        const native = getNativeStorage(kind);
        if (native) return Object.keys(native);
      } catch {
        // Fallback to in-memory keys
      }
      return Array.from(fallback.keys());
    },
  };
}

export const safeLocalStorage = createSafeStorage('local', memoryLocalFallback);
export const safeSessionStorage = createSafeStorage('session', memorySessionFallback);
