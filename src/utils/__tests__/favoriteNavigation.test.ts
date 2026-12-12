import { describe, expect, it } from 'vitest';
import {
  buildFavoriteRoute,
  normalizePreviewUrl,
  resolveFavoriteOpenRoute,
} from '../favoriteNavigation';

describe('favoriteNavigation utilities', () => {
  it('builds favorite routes with encoded open parameter', () => {
    expect(buildFavoriteRoute('/surat-masuk', 'doc_123')).toBe('/surat-masuk?open=doc_123');
    expect(buildFavoriteRoute('/templates?tab=umum', 'tpl/abc')).toBe(
      '/templates?tab=umum&open=tpl%2Fabc'
    );
    expect(buildFavoriteRoute('/perpustakaan', '')).toBe('/perpustakaan');
  });

  it('resolves legacy favorites missing open param or route', () => {
    expect(
      resolveFavoriteOpenRoute({
        type: 'surat_masuk',
        itemId: 'sm_1',
        route: '/surat-masuk',
      })
    ).toBe('/surat-masuk?open=sm_1');

    expect(
      resolveFavoriteOpenRoute({
        type: 'dokumen_perpustakaan',
        itemId: 'book_99',
        route: '',
      })
    ).toBe('/perpustakaan?open=book_99');

    expect(
      resolveFavoriteOpenRoute({
        type: 'template_surat',
        itemId: 'tpl_7',
        route: '/templates?open=tpl_7',
      })
    ).toBe('/templates?open=tpl_7');
  });

  it('normalizes Google Drive and Docs links for safe modal preview', () => {
    const fileRes = normalizePreviewUrl(
      'https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing'
    );
    expect(fileRes.embedUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjK/preview');
    expect(fileRes.isEmbeddableIframe).toBe(true);
    expect(fileRes.isGoogleDriveLink).toBe(true);

    const openIdRes = normalizePreviewUrl('https://drive.google.com/open?id=XYZ_789');
    expect(openIdRes.embedUrl).toBe('https://drive.google.com/file/d/XYZ_789/preview');
    expect(openIdRes.externalUrl).toBe('https://drive.google.com/file/d/XYZ_789/view');
    expect(openIdRes.isEmbeddableIframe).toBe(true);

    const docsRes = normalizePreviewUrl(
      'https://docs.google.com/document/d/DOC_555/edit?usp=drivesdk'
    );
    expect(docsRes.embedUrl).toBe('https://docs.google.com/document/d/DOC_555/preview');
    expect(docsRes.isEmbeddableIframe).toBe(true);

    const folderRes = normalizePreviewUrl('https://drive.google.com/drive/folders/FOLDER_123');
    expect(folderRes.isEmbeddableIframe).toBe(false);
    expect(folderRes.isGoogleDriveLink).toBe(true);

    const emptyRes = normalizePreviewUrl('');
    expect(emptyRes.isEmbeddableIframe).toBe(false);
    expect(emptyRes.embedUrl).toBe('');
  });
});
