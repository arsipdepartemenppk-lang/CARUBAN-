import { describe, expect, it } from 'vitest';
import {
  isAllowedLinktreeUrlStrict,
  isBotChallengeHtml,
  normalizeAndValidateLinktreeInput,
  parseLinktreeHtml,
} from '../linktreeParser';

describe('linktreeParser URL validation & SSRF protection', () => {
  it('accepts official https linktr.ee URLs and bare handles', () => {
    expect(isAllowedLinktreeUrlStrict('https://linktr.ee/kaderisasikabcirebon')).toBe(true);
    expect(isAllowedLinktreeUrlStrict('https://www.linktr.ee/kaderisasikabcirebon')).toBe(true);

    const bare = normalizeAndValidateLinktreeInput('@kaderisasikabcirebon');
    expect(bare.ok).toBe(true);
    if (bare.ok) {
      expect(bare.url.toString()).toBe('https://linktr.ee/kaderisasikabcirebon');
      expect(bare.handleFallback).toBe('kaderisasikabcirebon');
    }

    const full = normalizeAndValidateLinktreeInput('https://linktr.ee/kaderisasikabcirebon');
    expect(full.ok).toBe(true);
  });

  it('rejects non-linktr.ee hosts, private IPs, and credentialed URLs', () => {
    expect(isAllowedLinktreeUrlStrict('http://linktr.ee/kaderisasikabcirebon')).toBe(false);
    expect(isAllowedLinktreeUrlStrict('https://127.0.0.1/admin')).toBe(false);
    expect(isAllowedLinktreeUrlStrict('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedLinktreeUrlStrict('https://user:pass@linktr.ee/test')).toBe(false);
    expect(isAllowedLinktreeUrlStrict('https://linktr.ee.evil.com/test')).toBe(false);

    expect(normalizeAndValidateLinktreeInput('https://evil.example.com/kaderisasi').ok).toBe(false);
    expect(normalizeAndValidateLinktreeInput('javascript:alert(1)').ok).toBe(false);
    expect(normalizeAndValidateLinktreeInput('https://linktr.ee/').ok).toBe(false);
  });
});

describe('parseLinktreeHtml extraction across Linktree formats', () => {
  it('extracts profile and links from Next.js __NEXT_DATA__', () => {
    const html = `
      <html>
        <head><title>Kaderisasi Kab Cirebon | Linktree</title></head>
        <body>
          <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
            props: {
              pageProps: {
                account: {
                  pageTitle: 'Kaderisasi PC IPNU IPPNU Kab. Cirebon',
                  username: 'kaderisasikabcirebon',
                  description: 'Pusat pendaftaran dan modul kaderisasi',
                  profilePictureUrl: 'https://ugc.production.linktr.ee/avatar.png',
                },
                links: [
                  {
                    title: 'Daftar MAKESTA 2026',
                    url: 'https://forms.gle/daftarMakesta',
                    active: true,
                  },
                  {
                    title: 'Download Silabus Materi',
                    url: 'https://drive.google.com/drive/folders/abc123',
                    active: true,
                  },
                  {
                    title: 'Unsafe Script',
                    url: 'javascript:alert(1)',
                    active: true,
                  },
                ],
              },
            },
          })}</script>
        </body>
      </html>
    `;

    const profile = parseLinktreeHtml(html, 'https://linktr.ee/kaderisasikabcirebon');
    expect(profile.title).toBe('Kaderisasi PC IPNU IPPNU Kab. Cirebon');
    expect(profile.handle).toBe('kaderisasikabcirebon');
    expect(profile.bio).toBe('Pusat pendaftaran dan modul kaderisasi');
    expect(profile.avatarUrl).toBe('https://ugc.production.linktr.ee/avatar.png');
    expect(profile.links).toHaveLength(2);
    expect(profile.links[0].category).toBe('Pendaftaran');
    expect(profile.links[1].category).toBe('Dokumen & Modul');
  });

  it('extracts links from App Router __next_f RSC payload', () => {
    const chunk = JSON.stringify(
      '"pageTitle":"Kaderisasi Cirebon","description":"Resmi PC","links":[{"title":"Grup WhatsApp Peserta","url":"https://wa.me/6281234567890"},{"title":"Formulir LAKMUD","url":"https://forms.gle/lakmud26"}]'
    );
    const html = `<html><head><meta property="og:image" content="https://ugc.production.linktr.ee/avatar2.png" /></head><body><script>self.__next_f.push([1,${chunk}])</script></body></html>`;

    const profile = parseLinktreeHtml(
      html,
      'https://linktr.ee/kaderisasikabcirebon',
      'kaderisasikabcirebon'
    );
    expect(profile.title).toBe('Kaderisasi Cirebon');
    expect(profile.links).toHaveLength(2);
    expect(profile.links[0].category).toBe('Kontak');
    expect(profile.links[1].category).toBe('Pendaftaran');
  });

  it('detects Cloudflare/bot challenge interstitial HTML cleanly', () => {
    expect(
      isBotChallengeHtml('<title>Just a moment...</title><script>window._cf_chl_opt={};</script>')
    ).toBe(true);
    expect(isBotChallengeHtml('<html><head><title>Kaderisasi | Linktree</title></head></html>')).toBe(
      false
    );
  });
});
