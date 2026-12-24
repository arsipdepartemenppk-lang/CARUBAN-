import { describe, it, expect } from 'vitest';
import {
  detectFileCategory,
  getDownloadHref,
  isSameOriginMediaUrl,
} from '../../components/FilePreviewModal';
import { normalizePreviewUrl } from '../favoriteNavigation';

describe('FilePreviewModal helpers', () => {
  it('detects PDF category from MIME type, extension, and data URL', () => {
    expect(detectFileCategory('/api/media/abc123', 'SP_MA_NU', 'application/pdf')).toBe('pdf');
    expect(detectFileCategory('/api/media/abc123', 'SP_MA_NU.pdf')).toBe('pdf');
    expect(detectFileCategory('https://example.com/file.PDF?token=1')).toBe('pdf');
    expect(detectFileCategory('data:application/pdf;base64,JVBERi0xLjQ=')).toBe('pdf');
  });

  it('detects image category from MIME type, extension, data URL, and Cloudinary', () => {
    expect(detectFileCategory('/api/media/img1', 'SP_SCAN', 'image/jpeg')).toBe('image');
    expect(detectFileCategory('/api/media/img1', 'SP_SCAN.png')).toBe('image');
    expect(detectFileCategory('data:image/webp;base64,AAAA')).toBe('image');
    expect(
      detectFileCategory('https://res.cloudinary.com/demo/image/upload/v1/sp_scan')
    ).toBe('image');
    expect(
      detectFileCategory('https://res.cloudinary.com/demo/raw/upload/v1/sp_scan.pdf')
    ).toBe('pdf');
  });

  it('falls back to document for non-image/non-pdf files', () => {
    expect(detectFileCategory('/api/media/doc1', 'Susunan_Pengurus.docx')).toBe('document');
    expect(detectFileCategory('/api/media/doc2', 'SP_MA_NU')).toBe('document');
  });

  it('detects same-origin media URLs accurately', () => {
    expect(isSameOriginMediaUrl('/api/media/12345')).toBe(true);
    expect(isSameOriginMediaUrl('/files/sp.pdf')).toBe(true);
    expect(isSameOriginMediaUrl('https://drive.google.com/file/d/abc/view')).toBe(false);
    expect(isSameOriginMediaUrl('data:application/pdf;base64,JVBERi0=')).toBe(false);
    expect(isSameOriginMediaUrl('blob:https://example.com/uuid')).toBe(false);
    expect(isSameOriginMediaUrl('//cdn.example.com/sp.pdf')).toBe(false);
  });

  it('appends download=1 for same-origin /api/media/ links', () => {
    expect(getDownloadHref('/api/media/xyz')).toBe('/api/media/xyz?download=1');
    expect(getDownloadHref('/api/media/xyz?v=2')).toBe('/api/media/xyz?v=2&download=1');
    expect(getDownloadHref('https://drive.google.com/file/d/xyz/view')).toBe(
      'https://drive.google.com/file/d/xyz/view'
    );
  });

  it('normalizes Google Drive file links to embeddable preview URLs', () => {
    const target = normalizePreviewUrl(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing'
    );
    expect(target.isGoogleDriveLink).toBe(true);
    expect(target.isEmbeddableIframe).toBe(true);
    expect(target.embedUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview');
  });
});
