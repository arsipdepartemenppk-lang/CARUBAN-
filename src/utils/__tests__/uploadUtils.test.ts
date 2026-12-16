import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetIdToken = vi.fn();
const mockGetFirebaseIdToken = vi.fn();

vi.mock('../../firebase', () => ({
  auth: {
    get currentUser() {
      return { getIdToken: mockGetIdToken };
    },
  },
}));

vi.mock('../authFetch', () => ({
  getFirebaseIdToken: () => mockGetFirebaseIdToken(),
}));

vi.mock('browser-image-compression', () => ({
  default: vi.fn(async (file: File) => file),
}));

import {
  isHtmlLikeResponse,
  parseUploadJsonResponse,
  uploadDocumentFile,
} from '../uploadUtils';

describe('uploadUtils', () => {
  const originalXHR = globalThis.XMLHttpRequest;

  beforeEach(() => {
    mockGetFirebaseIdToken.mockResolvedValue('initial-token');
    mockGetIdToken.mockResolvedValue('refreshed-token');
  });

  afterEach(() => {
    globalThis.XMLHttpRequest = originalXHR;
    vi.clearAllMocks();
  });

  it('detects HTML warmup and cookie-check interstitials reliably', () => {
    expect(isHtmlLikeResponse('<!DOCTYPE html><html><body>Warmup</body></html>')).toBe(true);
    expect(isHtmlLikeResponse('<html><title>Cookie check</title></html>')).toBe(true);
    expect(isHtmlLikeResponse('anything', 'text/html; charset=utf-8')).toBe(true);
    expect(isHtmlLikeResponse('{"url":"/api/media/123"}', 'application/json')).toBe(false);
  });

  it('parses valid upload JSON and marks warmup/503/HTML responses as retryable', () => {
    expect(
      parseUploadJsonResponse(200, '{"url":"/api/media/abc","filename":"foto.jpg","size":123}', 'application/json')
    ).toEqual({
      ok: true,
      data: { url: '/api/media/abc', filename: 'foto.jpg', size: 123 },
    });

    const html200 = parseUploadJsonResponse(200, '<!doctype html><html>warmup</html>', 'text/html');
    expect(html200.ok).toBe(false);
    if ('error' in html200) expect(html200.retryable).toBe(true);

    const status503 = parseUploadJsonResponse(503, 'Service Unavailable', 'text/plain');
    expect(status503.ok).toBe(false);
    if ('error' in status503) expect(status503.retryable).toBe(true);

    const status400 = parseUploadJsonResponse(400, '{"error":"Tipe file tidak didukung"}', 'application/json');
    expect(status400).toEqual({
      ok: false,
      retryable: false,
      error: 'Gagal mengunggah berkas: Tipe file tidak didukung',
    });
  });

  it('retries automatically when first upload receives 200 HTML warmup page and succeeds on retry', async () => {
    let callCount = 0;

    class MockXHR {
      status = 200;
      responseText = '';
      timeout = 0;
      headers: Record<string, string> = {};
      listeners: Record<string, Array<(e?: any) => void>> = {};
      upload = {
        addEventListener: vi.fn(),
      };

      addEventListener(event: string, cb: (e?: any) => void) {
        this.listeners[event] = this.listeners[event] || [];
        this.listeners[event].push(cb);
      }

      setRequestHeader(k: string, v: string) {
        this.headers[k] = v;
      }

      getResponseHeader(name: string) {
        if (name.toLowerCase() === 'content-type') {
          return callCount === 1 ? 'text/html' : 'application/json';
        }
        return null;
      }

      open() {}

      send() {
        callCount++;
        if (callCount === 1) {
          this.status = 200;
          this.responseText = '<!doctype html><html><title>Warmup</title></html>';
        } else {
          this.status = 200;
          this.responseText = JSON.stringify({
            url: '/api/media/story-123',
            filename: 'story.jpg',
            mimeType: 'image/jpeg',
            size: 1024,
          });
        }
        queueMicrotask(() => {
          for (const cb of this.listeners.load || []) cb();
        });
      }
    }

    globalThis.XMLHttpRequest = MockXHR as any;

    const blob = new Blob(['test'], { type: 'image/jpeg' });
    const progressCalls: number[] = [];
    const res = await uploadDocumentFile(blob, 'stories', 'user-1', (p) => progressCalls.push(p));

    expect(callCount).toBe(2);
    expect(res.url).toBe('/api/media/story-123');
    expect(progressCalls).toContain(100);
  });

  it('refreshes Firebase ID token and retries once on 401', async () => {
    const authHeadersSent: Array<string | undefined> = [];

    class MockXHR {
      status = 200;
      responseText = '';
      timeout = 0;
      headers: Record<string, string> = {};
      listeners: Record<string, Array<(e?: any) => void>> = {};
      upload = { addEventListener: vi.fn() };

      addEventListener(event: string, cb: (e?: any) => void) {
        this.listeners[event] = this.listeners[event] || [];
        this.listeners[event].push(cb);
      }

      setRequestHeader(k: string, v: string) {
        this.headers[k] = v;
      }

      getResponseHeader() {
        return 'application/json';
      }

      open() {}

      send() {
        authHeadersSent.push(this.headers.Authorization);
        if (authHeadersSent.length === 1) {
          this.status = 401;
          this.responseText = JSON.stringify({ error: 'Token kedaluwarsa' });
        } else {
          this.status = 200;
          this.responseText = JSON.stringify({ url: '/api/media/ok-401', filename: 'ok.jpg', size: 10 });
        }
        queueMicrotask(() => {
          for (const cb of this.listeners.load || []) cb();
        });
      }
    }

    globalThis.XMLHttpRequest = MockXHR as any;

    const blob = new Blob(['img'], { type: 'image/jpeg' });
    const res = await uploadDocumentFile(blob, 'stories', 'user-1');

    expect(mockGetIdToken).toHaveBeenCalledWith(true);
    expect(authHeadersSent).toEqual(['Bearer initial-token', 'Bearer refreshed-token']);
    expect(res.url).toBe('/api/media/ok-401');
  });
});
