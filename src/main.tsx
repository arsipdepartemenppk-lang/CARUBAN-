import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import ErrorBoundary from './components/ErrorBoundary';
import { safeSessionStorage } from './utils/safeStorage';

import { registerSW } from 'virtual:pwa-register';

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let swReloadTriggered = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloadTriggered) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const lastSwReload = safeSessionStorage.getItem('sw_controller_reload');
      const now = Date.now();
      if (lastSwReload && now - parseInt(lastSwReload, 10) < 15_000) return;
      swReloadTriggered = true;
      safeSessionStorage.setItem('sw_controller_reload', String(now));
      window.location.reload();
    });

    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          void registration.update().catch(() => {});
        }
      },
      onNeedRefresh() {
        void updateSW(true).catch(() => {});
      },
      onRegisterError(err) {
        console.warn('Service worker registration notice:', err);
      },
    });
  } catch (err) {
    console.warn('Service worker setup skipped:', err);
  }
}

const PRESERVED_CACHE_PREFIXES = [
  'caruban-books-pdf-',
  'caruban-library-data-',
  'caruban-member-data-',
  'map-tiles-',
  'quran-cache-',
];

const CHUNK_ERROR_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'Failed to load module script',
  'error loading dynamically imported module',
  'Unable to preload CSS',
];

const isChunkLoadFailure = (msg: string): boolean =>
  CHUNK_ERROR_PATTERNS.some((pattern) => msg.includes(pattern));

const recoverFromChunkError = () => {
  // Never force reload when offline — reloading offline causes blank/error screens
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const lastReload = safeSessionStorage.getItem('chunk_load_reload');
  const now = Date.now();
  const minCooldownMs = 2 * 60 * 1000;
  if (!lastReload || now - parseInt(lastReload, 10) > minCooldownMs) {
    safeSessionStorage.setItem('chunk_load_reload', now.toString());
    const clearCachesPromise =
      typeof caches !== 'undefined'
        ? caches
            .keys()
            .then((keys) =>
              Promise.all(
                keys
                  .filter((k) => !PRESERVED_CACHE_PREFIXES.some((prefix) => k.startsWith(prefix)))
                  .map((k) => caches.delete(k))
              )
            )
            .catch(() => {})
        : Promise.resolve();

    const refreshSwPromise =
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
            .getRegistrations()
            .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
            .catch(() => {})
        : Promise.resolve();

    Promise.all([clearCachesPromise, refreshSwPromise]).finally(() => {
      window.location.reload();
    });
  }
};

// Handle global error suppression for non-fatal dev server websocket & iframe constraints
window.addEventListener('error', (e) => {
  const msg = e.message || '';
  if (
    msg.includes('WebSocket closed without opened') ||
    msg.includes('publickey-credentials-create') ||
    msg.includes('publickey-credentials-get') ||
    msg.includes('Timeout starting video source') ||
    msg.includes('Cannot transition to a new state') ||
    msg.includes('AbortError')
  ) {
    e.preventDefault();
    e.stopImmediatePropagation?.();
    return;
  }
  if (isChunkLoadFailure(msg)) {
    console.warn('Chunk load error detected. Attempting to reload...');
    recoverFromChunkError();
  }
});

window.addEventListener('unhandledrejection', (e) => {
  const reason = e.reason?.message || e.reason?.toString?.() || '';
  if (
    reason.includes('WebSocket closed without opened') ||
    reason.includes('publickey-credentials-create') ||
    reason.includes('publickey-credentials-get') ||
    reason.includes('auth/invalid-credential') ||
    reason.includes('auth/network-request-failed') ||
    reason.includes('Could not reach Cloud Firestore backend') ||
    reason.includes('Backend didn\'t respond within 10 seconds') ||
    reason.includes('Timeout starting video source') ||
    reason.includes('Cannot transition to a new state') ||
    reason.includes('AbortError')
  ) {
    e.preventDefault();
    return;
  }
  if (isChunkLoadFailure(reason)) {
    e.preventDefault();
    recoverFromChunkError();
  }
});

const rootElement = document.getElementById('root');
if (rootElement) {
  (window as any).__CARUBAN_MOUNTED__ = true;
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}
