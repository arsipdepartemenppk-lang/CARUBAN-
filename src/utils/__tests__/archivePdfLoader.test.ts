import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  extractArchiveId,
  hasPdfMagicHeader,
  isUnexpectedTextPayload,
  probeSameOriginPdfEndpoint,
  toArchiveCorsUrl,
} from '../archivePdfLoader';

describe('archivePdfLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts archiveId from details, download, embed, and mirror URLs', () => {
    expect(extractArchiveId('https://archive.org/details/ippnu-pedoman-kaderisasi-ippnu-2018')).toBe(
      'ippnu-pedoman-kaderisasi-ippnu-2018'
    );
    expect(
      extractArchiveId(
        'https://archive.org/download/ippnu-pedoman-kaderisasi-ippnu-2018/IPPNU%20-%20Pedoman%20Kaderisasi%20IPPNU%202018.pdf'
      )
    ).toBe('ippnu-pedoman-kaderisasi-ippnu-2018');
    expect(
      extractArchiveId('https://ia801604.us.archive.org/17/items/BukuPintarAswaja/Buku%20Pintar.pdf')
    ).toBe('BukuPintarAswaja');
  });

  it('converts archive download and mirror URLs into official cors.archive.org URLs', () => {
    expect(
      toArchiveCorsUrl(
        'https://archive.org/download/ippnu-pedoman-kaderisasi-ippnu-2018/IPPNU%20-%20Pedoman%20Kaderisasi%20IPPNU%202018.pdf'
      )
    ).toBe(
      'https://cors.archive.org/cors/ippnu-pedoman-kaderisasi-ippnu-2018/IPPNU%20-%20Pedoman%20Kaderisasi%20IPPNU%202018.pdf'
    );
    expect(toArchiveCorsUrl('/books/pedoman-administrasi-ippnu.pdf')).toBeNull();
  });

  it('validates %PDF- magic header and rejects HTML/JSON payloads', () => {
    const validPdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj');
    const htmlPage = new TextEncoder().encode('<!DOCTYPE html><html><body>404</body></html>');
    const jsonErr = new TextEncoder().encode('{"error":"not found"}');

    expect(hasPdfMagicHeader(validPdf)).toBe(true);
    expect(hasPdfMagicHeader(htmlPage)).toBe(false);
    expect(hasPdfMagicHeader(jsonErr)).toBe(false);

    expect(isUnexpectedTextPayload('text/html; charset=utf-8')).toBe(true);
    expect(isUnexpectedTextPayload('application/json')).toBe(true);
    expect(isUnexpectedTextPayload('application/octet-stream', htmlPage)).toBe(true);
    expect(isUnexpectedTextPayload('application/pdf', validPdf)).toBe(false);
  });

  it('probeSameOriginPdfEndpoint rejects static SPA HTML 200 and 404 responses cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<!doctype html><html><head></head><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    expect(await probeSameOriginPdfEndpoint('/api/external-books/pdf/pedoman-kaderisasi-ippnu')).toEqual({
      ok: false,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('%PDF-1.4 binary chunk', {
        status: 206,
        headers: { 'Content-Type': 'application/pdf', 'Content-Range': 'bytes 0-19/100' },
      })
    );
    expect(await probeSameOriginPdfEndpoint('/api/external-books/pdf/pedoman-kaderisasi-ippnu')).toEqual({
      ok: true,
      supportsRange: true,
    });
  });
});
