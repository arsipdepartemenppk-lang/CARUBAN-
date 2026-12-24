export type LinktreeCategory =
  | 'Pendaftaran'
  | 'Dokumen & Modul'
  | 'Jadwal & Info'
  | 'Media Sosial'
  | 'Kontak'
  | 'Lainnya';

export interface ParsedLinktreeLink {
  id: string;
  label: string;
  url: string;
  description: string;
  category: LinktreeCategory;
  enabled: boolean;
}

export interface ParsedLinktreeProfile {
  title: string;
  handle: string;
  bio: string;
  sourceUrl: string;
  avatarUrl: string;
  links: ParsedLinktreeLink[];
}

export function isAllowedLinktreeUrlStrict(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:') return false;
    if (host !== 'linktr.ee' && host !== 'www.linktr.ee') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeAndValidateLinktreeInput(rawInput: unknown):
  | { ok: true; url: URL; handleFallback: string }
  | { ok: false; error: string } {
  const rawUrl = String(rawInput || '').trim();
  if (!rawUrl) {
    return { ok: false, error: 'URL Linktree wajib diisi.' };
  }

  let normalizedInput: string;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawUrl)) {
    // Reject non-http(s) protocols explicitly; upgrade http://linktr.ee to https://linktr.ee
    normalizedInput = rawUrl.replace(/^http:\/\//i, 'https://');
  } else if (/^(?:www\.)?linktr\.ee(?:\/|$)/i.test(rawUrl)) {
    normalizedInput = `https://${rawUrl.replace(/^\/+/, '')}`;
  } else if (rawUrl.includes('/') || rawUrl.includes('.')) {
    // Looks like a non-linktr.ee domain/path
    normalizedInput = `https://${rawUrl.replace(/^\/+/, '')}`;
  } else {
    // Treat single handle (e.g. "kaderisasikabcirebon" or "@kaderisasikabcirebon") as linktr.ee handle
    const handle = rawUrl.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
    if (!/^[a-zA-Z0-9._-]{1,100}$/.test(handle)) {
      return { ok: false, error: 'Format handle atau URL Linktree tidak valid.' };
    }
    normalizedInput = `https://linktr.ee/${handle}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedInput);
  } catch {
    return { ok: false, error: 'Format URL Linktree tidak valid.' };
  }

  if (!isAllowedLinktreeUrlStrict(parsedUrl.toString())) {
    return {
      ok: false,
      error: 'Hanya URL resmi https://linktr.ee/... yang didukung.',
    };
  }

  const handleFallback = parsedUrl.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
  if (!handleFallback || handleFallback.length > 100) {
    return {
      ok: false,
      error: 'Masukkan alamat profil Linktree lengkap (contoh: https://linktr.ee/kaderisasikabcirebon).',
    };
  }

  return { ok: true, url: parsedUrl, handleFallback };
}

export function guessLinktreeCategory(label: string, url: string): LinktreeCategory {
  const hay = `${label} ${url}`.toLowerCase();
  if (/daftar|registrasi|form|forms\.gle|bit\.ly.*daftar|pendaftaran/.test(hay)) {
    return 'Pendaftaran';
  }
  if (/modul|materi|pdf|drive\.google|silabus|kurikulum|juknis|buku|dokumen/.test(hay)) {
    return 'Dokumen & Modul';
  }
  if (/jadwal|agenda|timeline|info|pengumuman|syahadah|sertifikat/.test(hay)) {
    return 'Jadwal & Info';
  }
  if (/instagram|tiktok|youtube|facebook|twitter|x\.com|threads/.test(hay)) {
    return 'Media Sosial';
  }
  if (/wa\.me|whatsapp|t\.me|telegram|mailto:|kontak|hubungi|cp\b/.test(hay)) {
    return 'Kontak';
  }
  return 'Lainnya';
}

export function sanitizeSafeExternalLinkUrl(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:') {
      return u.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function decodeHtmlEntities(s: string): string {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/');
}

export function isBotChallengeHtml(html: string): boolean {
  if (!html) return false;
  const lower = html.toLowerCase();
  return (
    (lower.includes('just a moment...') && lower.includes('_cf_chl_opt')) ||
    lower.includes('cf-browser-verification') ||
    lower.includes('enable javascript and cookies to continue')
  );
}

function isIgnoredInternalLinktreeUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower === 'https://linktr.ee' ||
    lower === 'https://linktr.ee/' ||
    lower.includes('linktr.ee/s/') ||
    lower.includes('linktr.ee/register') ||
    lower.includes('linktr.ee/login') ||
    lower.includes('linktr.ee/marketplace') ||
    lower.includes('linktr.ee/discover') ||
    lower.includes('linktr.ee/blog') ||
    lower.includes('linktr.ee/help') ||
    lower.includes('linktr.ee/privacy') ||
    lower.includes('linktr.ee/terms') ||
    lower.includes('linktr.ee/?utm') ||
    lower.includes('onetrust.com') ||
    lower.includes('cookielaw.org')
  );
}

function getMetaTagContent(html: string, keyName: string): string {
  const escaped = keyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const pattern2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i'
  );
  return pattern1.exec(html)?.[1] || pattern2.exec(html)?.[1] || '';
}

export function parseLinktreeHtml(
  html: string,
  sourceUrl: string,
  handleFallback = ''
): ParsedLinktreeProfile {
  const cappedHtml = String(html || '').slice(0, 2 * 1024 * 1024);

  let title = '';
  let handle = handleFallback.replace(/^@/, '').trim();
  let bio = '';
  let avatarUrl = '';
  const links: ParsedLinktreeLink[] = [];
  const seenUrls = new Set<string>();
  const nowSeed = Date.now();

  const pushLink = (
    rawUrl: unknown,
    rawLabel: unknown,
    enabled = true,
    rawDesc: unknown = ''
  ) => {
    if (links.length >= 60) return;
    const url = sanitizeSafeExternalLinkUrl(rawUrl);
    const label = decodeHtmlEntities(String(rawLabel || '').trim());
    if (!url || !label || label.length < 2) return;
    if (isIgnoredInternalLinktreeUrl(url) || seenUrls.has(url)) return;
    seenUrls.add(url);
    links.push({
      id: `lt_${nowSeed}_${links.length}`,
      label: label.slice(0, 120),
      url: url.slice(0, 500),
      description: decodeHtmlEntities(String(rawDesc || '').trim()).slice(0, 160),
      category: guessLinktreeCategory(label, url),
      enabled,
    });
  };

  // 1) Next.js Pages Router __NEXT_DATA__
  const nextDataMatch = cappedHtml.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (nextDataMatch?.[1]) {
    try {
      const nextJson = JSON.parse(nextDataMatch[1]);
      const pageProps = nextJson?.props?.pageProps || {};
      const account = pageProps.account || {};
      title = String(
        account.pageTitle || account.title || account.username || pageProps.pageTitle || ''
      ).trim();
      handle = String(account.username || handle || '').trim();
      bio = String(account.description || pageProps.description || '').trim();
      avatarUrl = sanitizeSafeExternalLinkUrl(
        account.profilePictureUrl || pageProps.profilePictureUrl || ''
      );

      const rawLinks: any[] = [
        ...(Array.isArray(pageProps.links) ? pageProps.links : []),
        ...(Array.isArray(account.links) ? account.links : []),
      ];

      for (const item of rawLinks) {
        if (!item || typeof item !== 'object') continue;
        // Skip empty group header containers that don't have a URL
        if (item.url) {
          pushLink(item.url, item.title || item.label, item.active !== false, item.description);
        }
      }

      if (Array.isArray(pageProps.socialLinks)) {
        for (const sItem of pageProps.socialLinks) {
          if (sItem?.url) {
            pushLink(
              sItem.url,
              sItem.type || sItem.label || sItem.title || 'Media Sosial',
              sItem.active !== false
            );
          }
        }
      }
    } catch {
      // Fall through to App Router / HTML fallbacks
    }
  }

  // 2) Next.js App Router RSC payload (self.__next_f.push) fallback for modern Linktree templates
  if (links.length === 0 && cappedHtml.includes('__next_f')) {
    const rscChunks: string[] = [];
    const rscRegex = /self\.__next_f\.push\(\[\s*\d+\s*,\s*"([\s\S]*?)"\s*\]\)/g;
    let m: RegExpExecArray | null;
    while ((m = rscRegex.exec(cappedHtml)) !== null) {
      try {
        rscChunks.push(JSON.parse(`"${m[1]}"`));
      } catch {
        // Ignore unparseable chunk
      }
    }
    const rscJoined = rscChunks.join('\n');
    if (rscJoined) {
      if (!title) {
        const ptMatch = rscJoined.match(/"pageTitle"\s*:\s*"([^"]{1,140})"/);
        if (ptMatch?.[1]) title = ptMatch[1].trim();
      }
      if (!bio) {
        const bioMatch = rscJoined.match(/"description"\s*:\s*"([^"]{1,500})"/);
        if (bioMatch?.[1]) bio = bioMatch[1].trim();
      }
      if (!avatarUrl) {
        const avMatch = rscJoined.match(/"profilePictureUrl"\s*:\s*"(https?:\/\/[^"]{1,1000})"/);
        if (avMatch?.[1]) avatarUrl = sanitizeSafeExternalLinkUrl(avMatch[1]);
      }
      const linkObjRegex =
        /"title"\s*:\s*"([^"]{1,140})"\s*,[^{}]{0,260}"url"\s*:\s*"(https?:\/\/[^"]{1,500})"/g;
      const linkObjReverseRegex =
        /"url"\s*:\s*"(https?:\/\/[^"]{1,500})"\s*,[^{}]{0,260}"title"\s*:\s*"([^"]{1,140})"/g;
      let lm: RegExpExecArray | null;
      while ((lm = linkObjRegex.exec(rscJoined)) !== null) {
        pushLink(lm[2], lm[1], true);
      }
      while ((lm = linkObjReverseRegex.exec(rscJoined)) !== null) {
        pushLink(lm[1], lm[2], true);
      }
    }
  }

  // 3) OpenGraph / Meta fallback for title, bio, avatar
  if (!title) {
    const ogTitle = getMetaTagContent(cappedHtml, 'og:title');
    const titleTag = cappedHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    title = decodeHtmlEntities((ogTitle || titleTag || handle || 'Linktree Kaderisasi').trim())
      .replace(/\s*\|\s*Linktree\s*$/i, '')
      .replace(/\s*-\s*Linktree\s*$/i, '')
      .slice(0, 140);
  }
  if (!bio) {
    const ogDesc = getMetaTagContent(cappedHtml, 'og:description') || getMetaTagContent(cappedHtml, 'description');
    bio = decodeHtmlEntities(ogDesc.trim()).slice(0, 500);
  }
  if (!avatarUrl) {
    const ogImg = getMetaTagContent(cappedHtml, 'og:image');
    avatarUrl = sanitizeSafeExternalLinkUrl(ogImg);
  }

  // 4) Generic rendered anchor fallback
  if (links.length === 0) {
    const anchorRegex = /<a\b[^>]*\bhref=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = anchorRegex.exec(cappedHtml)) !== null && links.length < 40) {
      const url = sanitizeSafeExternalLinkUrl(match[1]);
      if (!url || isIgnoredInternalLinktreeUrl(url)) continue;
      const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (!text || text.length < 2) continue;
      pushLink(url, text, true);
    }
  }

  const safeAvatar = avatarUrl && avatarUrl.length <= 1000 ? avatarUrl : '';

  return {
    title: decodeHtmlEntities(title || handle || 'Linktree Kaderisasi').slice(0, 140),
    handle: handle.replace(/^@/, '').slice(0, 80),
    bio: decodeHtmlEntities(bio).slice(0, 500),
    sourceUrl: sourceUrl.slice(0, 400),
    avatarUrl: safeAvatar,
    links: links.slice(0, 60),
  };
}

export async function fetchAndParseLinktreeProfile(
  rawUrlInput: unknown
): Promise<
  | { ok: true; profile: ParsedLinktreeProfile }
  | { ok: false; status: number; error: string }
> {
  const validated = normalizeAndValidateLinktreeInput(rawUrlInput);
  if (validated.ok === false) {
    return { ok: false, status: 400, error: (validated as { ok: false; error: string }).error };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    let currentUrl = validated.url.toString();
    let upstream: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      const hopRes = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
      if (hopRes.status >= 300 && hopRes.status < 400) {
        const loc = hopRes.headers.get('location');
        await hopRes.body?.cancel().catch(() => {});
        if (!loc || hop === 3) {
          return { ok: false, status: 400, error: 'Terlalu banyak pengalihan URL Linktree.' };
        }
        let nextUrl = '';
        try {
          nextUrl = new URL(loc, currentUrl).toString();
        } catch {
          return { ok: false, status: 400, error: 'Tujuan redirect Linktree tidak valid.' };
        }
        if (!isAllowedLinktreeUrlStrict(nextUrl)) {
          return { ok: false, status: 400, error: 'Redirect di luar domain linktr.ee ditolak.' };
        }
        currentUrl = nextUrl;
        continue;
      }
      upstream = hopRes;
      break;
    }

    if (!upstream || !upstream.ok) {
      return {
        ok: false,
        status: 502,
        error: `Linktree mengembalikan status ${upstream?.status || 502}. Pastikan profil Linktree bersifat publik.`,
      };
    }

    const finalHost = new URL(upstream.url || currentUrl).hostname.toLowerCase();
    if (finalHost !== 'linktr.ee' && finalHost !== 'www.linktr.ee') {
      return { ok: false, status: 400, error: 'Redirect di luar domain linktr.ee ditolak.' };
    }

    const rawText = await upstream.text();
    if (isBotChallengeHtml(rawText)) {
      return {
        ok: false,
        status: 502,
        error:
          'Linktree sementara membatasi akses otomatis. Silakan coba lagi beberapa saat atau tambahkan tautan secara manual.',
      };
    }

    const profile = parseLinktreeHtml(rawText, validated.url.toString(), validated.handleFallback);
    return { ok: true, profile };
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      status: isTimeout ? 504 : 500,
      error: isTimeout
        ? 'Permintaan ke Linktree melewati batas waktu (timeout).'
        : err?.message || 'Gagal membaca isi Linktree.',
    };
  } finally {
    clearTimeout(timer);
  }
}
