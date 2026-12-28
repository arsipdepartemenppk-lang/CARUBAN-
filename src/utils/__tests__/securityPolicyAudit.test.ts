import { describe, expect, it } from 'vitest';
import {
  isAllowedLinktreeUrl,
  isCorsOriginAllowed,
  isDisallowedUploadMimeOrExtension,
  isStaticAssetOrSpecialPath,
  isValidWebAuthnOrigin,
  shouldForceAttachmentDisposition,
} from '../../server/securityPolicy';
import { sanitizeTajweedHtml } from '../safeRender';

describe('Full-app security & stability audit protections', () => {
  it('enforces strict CORS origin allowlist and blocks untrusted origins', () => {
    expect(isCorsOriginAllowed('https://ais-dev-example.asia-southeast1.run.app')).toBe(true);
    expect(isCorsOriginAllowed('https://aistudio.google.com')).toBe(true);
    expect(isCorsOriginAllowed('http://localhost:3000')).toBe(true);
    expect(isCorsOriginAllowed('capacitor://localhost')).toBe(true);
    expect(isCorsOriginAllowed('ionic://localhost')).toBe(true);
    expect(isCorsOriginAllowed('https://custom.example.org', 'custom.example.org')).toBe(true);
    expect(isCorsOriginAllowed('https://myapp.id', '', 'https://myapp.id')).toBe(true);

    expect(isCorsOriginAllowed('https://evil-attacker.com', 'caruban.example.id')).toBe(false);
    expect(isCorsOriginAllowed('https://evil-tenant.run.app', 'caruban.example.id')).toBe(false);
    expect(isCorsOriginAllowed('https://run.app.evil.com', 'caruban.example.id')).toBe(false);
    expect(isCorsOriginAllowed('capacitor://evil.com')).toBe(false);
    expect(isCorsOriginAllowed('javascript:alert(1)')).toBe(false);
  });

  it('prevents SPA HTML fallback from masquerading as missing static JS/CSS/manifest assets', () => {
    expect(isStaticAssetOrSpecialPath('/assets/index-C6aEVCMR.js')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/assets/index-DtAF1hgu.css')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/sw.js')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/manifest.webmanifest')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/favicon.ico')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/books/pedoman.pdf')).toBe(true);
    expect(isStaticAssetOrSpecialPath('/api/unknown')).toBe(true);

    expect(isStaticAssetOrSpecialPath('/')).toBe(false);
    expect(isStaticAssetOrSpecialPath('/login')).toBe(false);
    expect(isStaticAssetOrSpecialPath('/marketplace')).toBe(false);
    expect(isStaticAssetOrSpecialPath('/ruang-kerja')).toBe(false);
    expect(isStaticAssetOrSpecialPath('/verify/SK-2026-01')).toBe(false);
  });

  it('blocks SVG, HTML, XML, and scriptable uploads while allowing raster/doc files', () => {
    expect(isDisallowedUploadMimeOrExtension('avatar.svg', 'image/svg+xml')).toBe(true);
    expect(isDisallowedUploadMimeOrExtension('logo.png', 'image/svg+xml')).toBe(true);
    expect(isDisallowedUploadMimeOrExtension('page.html', 'text/html')).toBe(true);
    expect(isDisallowedUploadMimeOrExtension('payload.js', 'application/javascript')).toBe(true);

    expect(isDisallowedUploadMimeOrExtension('foto.webp', 'image/webp')).toBe(false);
    expect(isDisallowedUploadMimeOrExtension('sk.pdf', 'application/pdf')).toBe(false);

    expect(shouldForceAttachmentDisposition('image/svg+xml', 'legacy.svg')).toBe(true);
    expect(shouldForceAttachmentDisposition('text/html', 'index.html')).toBe(true);
    expect(shouldForceAttachmentDisposition('image/png', 'photo.png')).toBe(false);
  });

  it('validates WebAuthn origins strictly against expected rpId', () => {
    expect(
      isValidWebAuthnOrigin('https://caruban.run.app', 'caruban.run.app')
    ).toBe(true);
    expect(
      isValidWebAuthnOrigin('https://sub.caruban.run.app', 'caruban.run.app')
    ).toBe(true);
    expect(isValidWebAuthnOrigin('http://localhost:3000', 'localhost')).toBe(true);

    expect(
      isValidWebAuthnOrigin('https://evil.com', 'caruban.run.app')
    ).toBe(false);
    expect(
      isValidWebAuthnOrigin('http://caruban.run.app', 'caruban.run.app')
    ).toBe(false);
    expect(
      isValidWebAuthnOrigin('https://caruban.run.app.evil.com', 'caruban.run.app')
    ).toBe(false);
  });

  it('validates Linktree URLs and rejects lookalike/HTTP redirect targets', () => {
    expect(isAllowedLinktreeUrl('https://linktr.ee/lakpesdam')).toBe(true);
    expect(isAllowedLinktreeUrl('https://www.linktr.ee/pcipnu')).toBe(true);
    expect(isAllowedLinktreeUrl('http://linktr.ee/pcipnu')).toBe(false);
    expect(isAllowedLinktreeUrl('https://linktr.ee.attacker.com/x')).toBe(false);
    expect(isAllowedLinktreeUrl('http://127.0.0.1:8080/internal')).toBe(false);
  });

  it('sanitizes Tajwid HTML using an allowlist while preserving Arabic & classes', () => {
    const clean = sanitizeTajweedHtml(
      '<tajweed class="ham_wasl">ٱ</tajweed>للَّهُ <span class="end">١</span>'
    );
    expect(clean).toBe('<tajweed class="ham_wasl">ٱ</tajweed>للَّهُ <span class="end">١</span>');

    const malicious = sanitizeTajweedHtml(
      '<tajweed class="madda_normal" onclick="alert(1)">قَالُوا</tajweed><script>fetch("https://evil.test")</script><img src=x onerror=alert(2)><svg onload=alert(3)></svg>'
    );
    expect(malicious).toBe('<tajweed class="madda_normal">قَالُوا</tajweed>');
    expect(malicious).not.toContain('script');
    expect(malicious).not.toContain('onerror');
    expect(malicious).not.toContain('onclick');
  });
});
