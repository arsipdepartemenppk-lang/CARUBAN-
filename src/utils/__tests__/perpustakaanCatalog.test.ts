import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { assertNonHtmlDownloadPayload } from '../safeDownload';
import { DIGITAL_BOOKS } from '../../data/perpustakaanData';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

describe('Perpustakaan Digital catalog integrity', () => {
  it('ensures every local coverImage path exists on disk with zero 404s', () => {
    const missingCovers: string[] = [];

    for (const book of DIGITAL_BOOKS) {
      if (book.coverImage.startsWith('/books/covers/')) {
        const diskPath = path.join(PUBLIC_DIR, book.coverImage);
        if (!fs.existsSync(diskPath)) {
          missingCovers.push(`${book.id} -> ${book.coverImage}`);
        }
      }
    }

    expect(missingCovers).toEqual([]);
  });

  it('ensures external books without local PNG fall back to valid Archive.org thumbnails', () => {
    const externalBooks = DIGITAL_BOOKS.filter((b) =>
      b.pdfUrl.startsWith('/api/external-books/pdf/')
    );
    expect(externalBooks.length).toBeGreaterThan(100);

    for (const book of externalBooks) {
      const validLocal =
        book.coverImage.startsWith('/books/covers/') &&
        fs.existsSync(path.join(PUBLIC_DIR, book.coverImage));
      const validArchiveThumb = book.coverImage.startsWith(
        'https://archive.org/services/img/'
      );
      expect(validLocal || validArchiveThumb).toBe(true);
    }
  });

  it('ensures all 9 core local PDFs exist on disk and all book IDs are unique', () => {
    const seenIds = new Set<string>();
    const coreLocalPdfs: string[] = [];

    for (const book of DIGITAL_BOOKS) {
      expect(seenIds.has(book.id)).toBe(false);
      seenIds.add(book.id);

      if (book.pdfUrl.startsWith('/books/')) {
        coreLocalPdfs.push(book.pdfUrl);
        expect(fs.existsSync(path.join(PUBLIC_DIR, book.pdfUrl))).toBe(true);
      }
    }

    expect(coreLocalPdfs.length).toBe(9);
  });

  it('includes Back to School PP IPNU-IPPNU and Modul Pimpinan Komisariat in Rak Pedoman Organisasi', () => {
    const backToSchool = DIGITAL_BOOKS.find(
      (b) => b.id === 'back-to-school-pedoman-komisariat-pp-ipnu'
    );
    const modulKomisariat = DIGITAL_BOOKS.find(
      (b) => b.id === 'modul-pimpinan-komisariat-ipnu-ippnu'
    );

    expect(backToSchool).toBeDefined();
    expect(backToSchool?.shelf).toBe('Rak Pedoman Organisasi');
    expect(backToSchool?.pdfUrl).toBe(
      '/api/external-books/pdf/back-to-school-pedoman-komisariat-pp-ipnu'
    );
    expect(backToSchool?.coverImage).toBe(
      'https://archive.org/services/img/ipnu-ipnu-back-to-school-pedoman-komisariat-sekolah-2022'
    );

    expect(modulKomisariat).toBeDefined();
    expect(modulKomisariat?.shelf).toBe('Rak Pedoman Organisasi');
    expect(modulKomisariat?.pdfUrl).toBe(
      '/api/external-books/pdf/modul-pimpinan-komisariat-ipnu-ippnu'
    );
    expect(modulKomisariat?.coverImage).toBe(
      'https://archive.org/services/img/ippnu-ippnu-wilayah-jawa-timur-modul-pimpinan-komisariat-2019'
    );
  });

  it('rejects HTML Cookie check payloads while accepting genuine PDF payloads', async () => {
    const cookieHtml = new Blob(
      ['<!doctype html><title>Cookie check</title><body>Checking cookies...</body>'],
      { type: 'text/html' }
    );
    await expect(
      assertNonHtmlDownloadPayload(cookieHtml, 'text/html', 'pedoman-administrasi-ippnu.pdf')
    ).rejects.toThrow(/cookie/i);

    const disguisedHtml = new Blob(
      ['<!doctype html><html><title>Cookie check</title></html>'],
      { type: 'application/octet-stream' }
    );
    await expect(
      assertNonHtmlDownloadPayload(disguisedHtml, 'application/octet-stream', 'book.pdf')
    ).rejects.toThrow(/cookie/i);

    const validPdf = new Blob(['%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'], {
      type: 'application/pdf',
    });
    await expect(
      assertNonHtmlDownloadPayload(validPdf, 'application/pdf', 'pedoman-administrasi-ippnu.pdf')
    ).resolves.toBeUndefined();
  });
});
