import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { safeLocalStorage, safeSessionStorage } from '../safeStorage';
import { waf } from '../../server/waf';

describe('safeStorage & WAF SPA resiliency', () => {
  const originalWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');

  afterEach(() => {
    if (originalWindowDesc) {
      Object.defineProperty(globalThis, 'window', originalWindowDesc);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    waf.clearStats();
  });

  beforeEach(() => {
    waf.clearStats();
  });

  it('falls back to in-memory storage when localStorage/sessionStorage throw SecurityError', () => {
    const throwingStorage = {
      getItem: () => {
        throw new DOMException('Blocked by WebView cookie policy', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Blocked by WebView cookie policy', 'SecurityError');
      },
      removeItem: () => {
        throw new DOMException('Blocked by WebView cookie policy', 'SecurityError');
      },
    };

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: throwingStorage,
        sessionStorage: throwingStorage,
      },
      writable: true,
      configurable: true,
    });

    safeLocalStorage.setItem('theme', 'dark');
    expect(safeLocalStorage.getItem('theme')).toBe('dark');
    expect(safeLocalStorage.keys()).toContain('theme');
    safeLocalStorage.removeItem('theme');
    expect(safeLocalStorage.getItem('theme')).toBeNull();

    safeSessionStorage.setItem('last_crash_time', '12345');
    expect(safeSessionStorage.getItem('last_crash_time')).toBe('12345');
    safeSessionStorage.removeItem('last_crash_time');
    expect(safeSessionStorage.getItem('last_crash_time')).toBeNull();
  });

  it('never rate-limits or blocks SPA GET HTML pages or manifest.webmanifest in WAF', () => {
    const mockRes = () => {
      const headers: Record<string, string> = {};
      return {
        statusCode: 200,
        body: null as any,
        setHeader: (k: string, v: string) => {
          headers[k] = v;
        },
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(payload: any) {
          this.body = payload;
          return this;
        },
      };
    };

    const routes = ['/', '/login', '/perpustakaan', '/manifest.webmanifest', '/sw.js'];
    for (let i = 0; i < 150; i++) {
      const route = routes[i % routes.length];
      let nextCalled = false;
      const res = mockRes();
      waf.middleware(
        {
          method: 'GET',
          originalUrl: route,
          url: route,
          headers: { 'x-forwarded-for': '203.0.113.42', 'user-agent': 'Mozilla/5.0 Android WebView' },
          socket: { remoteAddress: '203.0.113.42' },
        } as any,
        res as any,
        () => {
          nextCalled = true;
        }
      );
      expect(nextCalled).toBe(true);
      expect(res.statusCode).toBe(200);
    }
  });
});
