import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { toJSDate, formatDisplayDate, toISODateString } from '../dateUtils';
import { toSafeText } from '../safeRender';
import { waf } from '../../server/waf';

describe('regression fixes: dateUtils, safeRender, and library WAF exemption', () => {
  beforeEach(() => {
    waf.clearStats();
  });

  afterEach(() => {
    waf.clearStats();
  });

  describe('dateUtils', () => {
    it('handles null, undefined, and Invalid Date without throwing or returning NaN date', () => {
      expect(Number.isNaN(toJSDate(null).getTime())).toBe(false);
      expect(Number.isNaN(toJSDate(undefined).getTime())).toBe(false);
      expect(Number.isNaN(toJSDate(new Date('invalid-date')).getTime())).toBe(false);
      expect(Number.isNaN(toJSDate('not-a-real-date').getTime())).toBe(false);

      expect(typeof formatDisplayDate(null)).toBe('string');
      expect(typeof formatDisplayDate(new Date('invalid-date'))).toBe('string');
      expect(toISODateString(new Date('invalid-date'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('converts Firestore-like {seconds, nanoseconds}, duck-typed toDate(), and ISO strings accurately', () => {
      const epochSec = 1735689600; // 2025-01-01T00:00:00.000Z
      expect(toJSDate({ seconds: epochSec, nanoseconds: 0 }).toISOString()).toBe('2025-01-01T00:00:00.000Z');
      expect(
        toJSDate({
          toDate: () => new Date('2025-02-15T10:30:00.000Z'),
        }).toISOString()
      ).toBe('2025-02-15T10:30:00.000Z');
      expect(toISODateString('2025-03-20T08:00:00.000Z')).toBe('2025-03-20');
    });
  });

  describe('toSafeText', () => {
    it('never returns an object and formats Dates, Timestamps, arrays, and nested objects safely', () => {
      expect(toSafeText(null, 'N/A')).toBe('N/A');
      expect(toSafeText(undefined, 'Fallback')).toBe('Fallback');
      expect(toSafeText(42)).toBe('42');
      expect(toSafeText(true)).toBe('Ya');
      expect(toSafeText(false)).toBe('Tidak');

      const tsResult = toSafeText({ seconds: 1735689600, nanoseconds: 0 });
      expect(typeof tsResult).toBe('string');
      expect(tsResult.length).toBeGreaterThan(0);

      const dateResult = toSafeText(new Date('2025-01-10T00:00:00.000Z'));
      expect(typeof dateResult).toBe('string');
      expect(dateResult.length).toBeGreaterThan(0);

      expect(toSafeText(['Makesta', { label: 'Lakmud' }, null])).toBe('Makesta, Lakmud');
      expect(toSafeText({ nama: 'PKPT IPNU', kode: 1 })).toBe('PKPT IPNU');
      expect(toSafeText({ foo: 'bar' })).toBe('{"foo":"bar"}');
      expect(toSafeText({})).toBe('');
    });
  });

  describe('WAF library routes exemption', () => {
    it('allows >= 120 rapid GET/HEAD requests to external-books and drive-library routes without 429', () => {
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

      const routes = [
        { method: 'HEAD', url: '/api/external-books/pdf/test-id' },
        { method: 'GET', url: '/api/external-books/pdf/test-id' },
        { method: 'GET', url: '/api/drive-library/public' },
        { method: 'GET', url: '/api/drive-library/public-thumb/1234567890' },
        { method: 'GET', url: '/api/drive-library/public-file/1234567890' },
      ];

      for (let i = 0; i < 130; i++) {
        const reqInfo = routes[i % routes.length];
        let nextCalled = false;
        const res = mockRes();
        waf.middleware(
          {
            method: reqInfo.method,
            originalUrl: reqInfo.url,
            url: reqInfo.url,
            headers: {
              'x-forwarded-for': '198.51.100.77',
              'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36',
            },
            socket: { remoteAddress: '198.51.100.77' },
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
});
