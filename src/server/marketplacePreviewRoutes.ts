import dns from 'dns/promises';
import net from 'net';
import type express from 'express';

const PREVIEW_TIMEOUT_MS = 8000;
const PROXY_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 6;
const PREVIEW_CACHE_TTL_MS = 15 * 60 * 1000;
const PREVIEW_PARTIAL_CACHE_TTL_MS = 60 * 1000;
const MAX_PREVIEW_CACHE_ENTRIES = 100;

interface ServerPreviewCacheEntry {
  expiresAt: number;
  payload: Record<string, any>;
}

const serverPreviewCache = new Map<string, ServerPreviewCacheEntry>();

function getCachedPreviewResponse(normalizedUrl: string): Record<string, any> | null {
  const entry = serverPreviewCache.get(normalizedUrl);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    serverPreviewCache.delete(normalizedUrl);
    return null;
  }
  return entry.payload;
}

function setCachedPreviewResponse(
  normalizedUrl: string,
  payload: Record<string, any>,
  isPartial: boolean
): void {
  if (serverPreviewCache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
    const oldestKey = serverPreviewCache.keys().next().value;
    if (oldestKey) serverPreviewCache.delete(oldestKey);
  }
  serverPreviewCache.set(normalizedUrl, {
    expiresAt: Date.now() + (isPartial ? PREVIEW_PARTIAL_CACHE_TTL_MS : PREVIEW_CACHE_TTL_MS),
    payload,
  });
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg|bmp|ico)(\?|#|$)/i;

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
    if (normalized.startsWith('fe80') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

export function normalizeExternalUrl(raw: string): string | null {
  let cleaned = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!cleaned || cleaned.length > 1000) return null;
  if (/^(javascript|data|vbscript|file):/i.test(cleaned)) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    const embedded = cleaned.match(/https?:\/\/[^\s<>"'`]+/i);
    if (embedded) {
      cleaned = embedded[0];
    }
  }
  cleaned = cleaned.replace(/[.,;:'")\]}>]+$/, '');
  if (!cleaned) return null;
  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function assertPublicHost(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya tautan http/https yang diizinkan.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Alamat lokal atau internal tidak diizinkan.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Alamat IP internal tidak diizinkan.');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Domain toko tidak dapat dijangkau.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Domain mengarah ke alamat internal yang diblokir.');
    }
  }
  return parsed;
}

async function safeFetchWithRedirects(
  startUrl: string,
  opts: {
    timeoutMs: number;
    accept: string;
    method?: 'GET' | 'HEAD';
    headers?: Record<string, string>;
    userAgent?: string;
  }
): Promise<{ response: Response; finalUrl: string; clearTimer: () => void }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const checkedUrl = await assertPublicHost(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    const clearTimer = () => clearTimeout(timer);
    let response: Response;
    try {
      response = await fetch(checkedUrl.toString(), {
        method: opts.method || 'GET',
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            opts.userAgent ||
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: opts.accept,
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
          ...(opts.headers || {}),
        },
      });
    } catch (err) {
      clearTimer();
      throw err;
    }

    if (response.status >= 300 && response.status < 400) {
      clearTimer();
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: checkedUrl.toString(), clearTimer: () => {} };
      }
      currentUrl = new URL(location, checkedUrl).toString();
      continue;
    }
    return { response, finalUrl: checkedUrl.toString(), clearTimer };
  }
  throw new Error('Terlalu banyak pengalihan (redirect) pada tautan toko.');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : '';
    });
}

function resolveSafeCandidateUrl(raw: string | null | undefined, baseUrl: string): string {
  if (!raw) return '';
  const cleaned = decodeHtmlEntities(String(raw).trim());
  if (!cleaned || /^(javascript|data|vbscript|file):/i.test(cleaned)) return '';
  try {
    const abs = new URL(cleaned, baseUrl);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return '';
    return abs.toString().slice(0, 1000);
  } catch {
    return '';
  }
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reA = new RegExp(
    `<meta\\b[^>]*?\\b${attrName}\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})[^>]*?\\bcontent\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))[^>]*>`,
    'i'
  );
  const reB = new RegExp(
    `<meta\\b[^>]*?\\bcontent\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))[^>]*?\\b${attrName}\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})[^>]*>`,
    'i'
  );
  const m = html.match(reA) || html.match(reB);
  const val = m?.[1] || m?.[2] || m?.[3] || '';
  return val ? decodeHtmlEntities(val.trim()) : '';
}

function extractLinkHref(html: string, relPattern: RegExp): string {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const relMatch = tag.match(/rel\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/href\s*=\s*["']([^"']+)["']/i);
    if (relMatch?.[1] && hrefMatch?.[1] && relPattern.test(relMatch[1])) {
      return decodeHtmlEntities(hrefMatch[1].trim());
    }
  }
  return '';
}

function parseIconSizeScore(tag: string): number {
  const sizesMatch = tag.match(/\bsizes\s*=\s*["']([^"']+)["']/i);
  if (!sizesMatch?.[1]) return 0;
  const raw = sizesMatch[1].toLowerCase().trim();
  if (raw === 'any') return 1024;
  let best = 0;
  const matches = raw.match(/\d+/g) || [];
  for (const n of matches) {
    const val = Number(n);
    if (Number.isFinite(val) && val > best) best = val;
  }
  return best;
}

function extractBestSizedLinkHref(html: string, relPattern: RegExp): string {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  let bestHref = '';
  let bestScore = -1;
  for (const tag of tags) {
    const relMatch = tag.match(/\brel\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!relMatch?.[1] || !hrefMatch?.[1] || !relPattern.test(relMatch[1])) continue;
    const href = decodeHtmlEntities(hrefMatch[1].trim());
    if (!href || /^(javascript|vbscript|file):/i.test(href)) continue;
    // Skip tiny 16x16 favicons when better ones exist, and slightly boost png/svg
    let score = parseIconSizeScore(tag);
    if (/\.svg(\?|#|$)/i.test(href)) score = Math.max(score, 512);
    else if (/\.png(\?|#|$)/i.test(href)) score += 4;
    else if (/\.webp(\?|#|$)/i.test(href)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestHref = href;
    }
  }
  return bestHref;
}

function extractImgSrcFromTag(tag: string): string {
  const srcMatch =
    tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i) ||
    tag.match(/\bdata-src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const raw = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
  if (!raw || /^(data:|blob:|javascript:|vbscript:)/i.test(raw)) return '';
  if (/spacer|pixel|1x1|blank\.gif|transparent|emoji|badge-wa|whatsapp/i.test(raw)) return '';
  return raw;
}

export type ExtractedLogoSource =
  | 'header_img'
  | 'apple_touch_icon'
  | 'favicon'
  | 'og_image'
  | 'bundle'
  | 'none';

export function extractLogoUrlFromHtml(
  html: string,
  baseUrl: string,
  fallbackOgImage = ''
): { logoUrl: string; logoSource: ExtractedLogoSource } {
  // 1. Priority: <img> logo inside <header> or <nav>
  const headerRegions = [
    ...(html.match(/<header\b[^>]*>[\s\S]*?<\/header>/gi) || []),
    ...(html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi) || []),
  ];
  const logoAttrRe = /\b(logo|brand|emblem|store[-_]?icon|shop[-_]?icon|site[-_]?logo)\b/i;

  for (const region of headerRegions) {
    const imgs = region.match(/<img\b[^>]*>/gi) || [];
    // Prefer img with explicit logo/brand attribute inside header/nav
    for (const tag of imgs) {
      const candidate = extractImgSrcFromTag(tag);
      if (!candidate) continue;
      if (logoAttrRe.test(tag) || /logo|brand/i.test(candidate)) {
        const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
        if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
      }
    }
    // Otherwise first valid img inside header/nav is commonly the store logo
    for (const tag of imgs) {
      const candidate = extractImgSrcFromTag(tag);
      if (!candidate) continue;
      if (/banner|hero|cover|slide|menu_|food|ayam|nasi/i.test(candidate)) continue;
      const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
      if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
    }
  }

  // Fallback within priority 1: any <img> outside header explicitly labeled logo/brand
  const allImgs = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of allImgs.slice(0, 40)) {
    const candidate = extractImgSrcFromTag(tag);
    if (!candidate) continue;
    if (logoAttrRe.test(tag) || /(?:^|\/)(?:logo|brand)[-_a-z0-9]*\.(?:png|jpe?g|webp|svg|avif)/i.test(candidate)) {
      const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
      if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
    }
  }

  // 2. Priority: apple-touch-icon (largest size)
  const appleIcon = extractBestSizedLinkHref(html, /apple-touch-icon/i);
  if (appleIcon) {
    const resolved = resolveSafeCandidateUrl(appleIcon, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'apple_touch_icon' };
  }

  // 3. Priority: link rel="icon" / shortcut icon (largest size)
  const favIcon = extractBestSizedLinkHref(html, /\bicon\b/i);
  if (favIcon) {
    const resolved = resolveSafeCandidateUrl(favIcon, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'favicon' };
  }

  // 4. Priority: og:image / twitter:image fallback
  if (fallbackOgImage) {
    const resolved = resolveSafeCandidateUrl(fallbackOgImage, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'og_image' };
  }

  return { logoUrl: '', logoSource: 'none' };
}

const BLOCKED_IFRAME_DOMAINS = [
  'shopee.co.id',
  'shopee.com',
  'm.shopee.co.id',
  'shopee.sg',
  'shopee.com.my',
  's.shopee.co.id',
  'shp.ee',
  'tokopedia.com',
  'm.tokopedia.com',
  'tokopedia.link',
  'vt.tokopedia.com',
  'tk.tokopedia.com',
  'shop-id.tokopedia.com',
  'lazada.co.id',
  'm.lazada.co.id',
  's.lazada.co.id',
  'lazada.com',
  'bukalapak.com',
  'm.bukalapak.com',
  'bukalapak.id',
  'bl.id',
  'blibli.com',
  'm.blibli.com',
  's.blibli.com',
  'blib.li',
  'tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'shop.tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.com',
  'linktr.ee',
  'wa.me',
  'wa.link',
  'lynk.id',
  'desty.page',
  'bio.link',
  'beacons.ai',
  'campsite.bio',
  'bento.me',
];

function detectPlatformName(host: string): string {
  const h = host.toLowerCase();
  if (h.includes('shopee') || h === 'shp.ee') return 'Shopee';
  if (h.includes('tokopedia') || h === 'tokopedia.link') return 'Tokopedia';
  if (h.includes('tiktok')) return 'TikTok Shop';
  if (h.includes('lazada')) return 'Lazada';
  if (h.includes('bukalapak') || h === 'bl.id') return 'Bukalapak';
  if (h.includes('blibli') || h === 'blib.li') return 'Blibli';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('linktr.ee')) return 'Linktree';
  if (h === 'lynk.id' || h === 'desty.page' || h === 'bio.link' || h === 'beacons.ai' || h === 'campsite.bio' || h === 'bento.me') {
    return 'Link Bio Toko';
  }
  if (h === 'wa.me' || h === 'wa.link') return 'WhatsApp Store';
  return 'Website Toko';
}

function humanizeUrlSlug(rawSlug: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(rawSlug);
    } catch {
      return rawSlug;
    }
  })();
  const cleaned = decoded
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3) return '';
  if (/^\d+$/.test(cleaned)) return '';
  // Skip shortener / opaque ID codes (mostly random alphanumeric without spaces)
  if (!cleaned.includes(' ') && cleaned.length >= 6 && /^[a-z0-9]+$/i.test(cleaned) && /[A-Z]/.test(decoded) && /[a-z]/.test(decoded) && /\d/.test(decoded)) {
    return '';
  }
  return cleaned
    .split(' ')
    .slice(0, 14)
    .map((w) => (w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ')
    .trim()
    .slice(0, 140);
}

export function isAntiBotChallengePage(html: string, title = ''): boolean {
  const t = String(title || '').toLowerCase().trim();
  if (
    /^(just a moment|attention required|security check|access denied|verify to continue|robot check|are you a robot|loading\.{0,3}|error\s*\d{3}|login|sign in|masuk ke|captcha)/.test(
      t
    )
  ) {
    return true;
  }
  const sample = String(html || '').slice(0, 25_000).toLowerCase();
  if (
    sample.includes('cf-chl-') ||
    sample.includes('challenge-platform') ||
    sample.includes('enable javascript and cookies to continue') ||
    sample.includes('please verify you are a human') ||
    sample.includes('tiktok-verify-page') ||
    sample.includes('captcha_verify_container') ||
    sample.includes('baxia-dialog') ||
    sample.includes('sec-if-cpt-container')
  ) {
    return true;
  }
  return false;
}

export function extractFallbackFromStoreUrl(rawUrl: string): {
  host: string;
  platformName: string;
  storeName: string;
  title: string;
  description: string;
} {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const platformName = detectPlatformName(host);
    const parts = parsed.pathname.split('/').filter(Boolean);
    let storeName = '';
    let title = '';

    const isShortener =
      host === 's.shopee.co.id' ||
      host === 'shp.ee' ||
      host === 'vt.tiktok.com' ||
      host === 'vm.tiktok.com' ||
      host === 'vt.tokopedia.com' ||
      host === 'tk.tokopedia.com' ||
      host === 'tokopedia.link' ||
      host === 's.lazada.co.id' ||
      host === 'bl.id' ||
      host === 's.blibli.com' ||
      host === 'blib.li' ||
      host === 'bit.ly' ||
      host === 'tinyurl.com' ||
      host === 's.id';

    if (!isShortener && parts.length > 0) {
      if (platformName === 'Shopee') {
        const last = parts[parts.length - 1];
        const productMatch = last.match(/^(.+)-i\.\d+\.\d+$/i);
        if (productMatch?.[1]) {
          title = humanizeUrlSlug(productMatch[1]);
          if (parts.length >= 2 && !/^(product|shop|search|mall|m|universal-link)$/i.test(parts[0])) {
            storeName = humanizeUrlSlug(parts[0]);
          }
        } else if (parts[0] === 'product' || parts[0] === 'shop' || parts[0] === 'universal-link') {
          storeName = '';
        } else if (parts.length === 1 && !/^(search|flash_sale|m|mall|buyer|cart|user)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
        } else if (parts.length >= 2 && !/^(product|shop|search|mall|m)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
          const maybeProd = last.replace(/-i\.\d+\.\d+$/i, '');
          if (maybeProd && !/^\d+$/.test(maybeProd)) {
            title = humanizeUrlSlug(maybeProd);
          }
        }
      } else if (platformName === 'Tokopedia') {
        if ((parts[0] === 'p' || parts[0] === 'pdp' || parts[0] === 'view') && parts[1]) {
          const slugCandidate = parts.find(
            (seg, idx) => idx > 0 && !/^(product|pdp|view|id|shop)$/i.test(seg) && !/^\d+$/.test(seg)
          );
          if (slugCandidate) title = humanizeUrlSlug(slugCandidate);
        } else if (!/^(search|discovery|find|promo|cart|help|blog|rekomendasi|product|pdp|view)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
          if (parts[1] && !/^(product|etalase|review|info)$/i.test(parts[1])) {
            title = humanizeUrlSlug(parts[1]);
          }
        }
      } else if (platformName === 'TikTok Shop') {
        if (parts[0].startsWith('@')) {
          storeName = humanizeUrlSlug(parts[0].slice(1));
        } else if (parts[0] === 'shop' || parts[0] === 'view') {
          const slugCandidate = parts.find(
            (seg, idx) => idx > 0 && !/^(product|pdp|id|shop|view)$/i.test(seg) && !/^\d+$/.test(seg)
          );
          if (slugCandidate) title = humanizeUrlSlug(slugCandidate);
        }
      } else if (platformName === 'Lazada') {
        if (parts[0] === 'products' && parts[1]) {
          title = humanizeUrlSlug(parts[1].replace(/-i\d+.*$/i, ''));
        } else if (parts[0] === 'shop' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Bukalapak') {
        if (parts[0] === 'p' && parts.length >= 2) {
          title = humanizeUrlSlug(parts[parts.length - 1]);
        } else if (parts[0] === 'u' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Blibli') {
        if (parts[0] === 'p' && parts[1]) {
          title = humanizeUrlSlug(parts[1]);
        } else if (parts[0] === 'merchant' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Instagram') {
        if (parts[0] && !/^(p|reel|reels|stories|explore|tv)$/i.test(parts[0])) {
          storeName = `@${parts[0].replace(/^@/, '')}`.slice(0, 140);
        }
      } else {
        const readable = humanizeUrlSlug(parts[parts.length - 1]);
        if (readable) title = readable;
      }
    }

    const description =
      title && storeName
        ? `Produk "${title}" dari toko ${storeName} di ${platformName}.`
        : title
          ? `Produk "${title}" di ${platformName}.`
          : storeName
            ? `Toko ${storeName} di ${platformName}.`
            : `Tautan toko resmi di ${platformName} (${host}).`;

    return {
      host,
      platformName,
      storeName: storeName || (platformName !== 'Website Toko' ? platformName : host),
      title,
      description,
    };
  } catch {
    return {
      host: '',
      platformName: 'Website Toko',
      storeName: '',
      title: '',
      description: '',
    };
  }
}

function getMarketplaceImageReferer(imageUrl: string): string | undefined {
  try {
    const h = new URL(imageUrl).hostname.toLowerCase();
    if (h.endsWith('susercontent.com') || h.endsWith('shopee.co.id') || h.endsWith('shopee.com')) {
      return 'https://shopee.co.id/';
    }
    if (h.endsWith('tokopedia.net') || h.endsWith('tokopedia.com')) {
      return 'https://www.tokopedia.com/';
    }
    if (h.endsWith('tiktokcdn.com') || h.endsWith('ibyteimg.com')) {
      return 'https://www.tiktok.com/';
    }
    if (h.endsWith('lazcdn.com') || h.endsWith('lazada.co.id')) {
      return 'https://www.lazada.co.id/';
    }
    if (h.endsWith('bukalapak.com')) {
      return 'https://www.bukalapak.com/';
    }
    if (h.endsWith('blibli.com') || h.endsWith('static-src.com')) {
      return 'https://www.blibli.com/';
    }
  } catch {
    // ignore
  }
  return undefined;
}

function isIframeAllowedByHeaders(headers: Headers | undefined, finalUrl: string): boolean {
  try {
    const host = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (BLOCKED_IFRAME_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return false;
    }
  } catch {
    return false;
  }
  if (!headers) return false;
  const xfo = String(headers.get('x-frame-options') || '').toUpperCase().trim();
  if (xfo.includes('DENY') || xfo.includes('SAMEORIGIN')) {
    return false;
  }
  const csp = String(headers.get('content-security-policy') || '');
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch?.[1]) {
    const val = faMatch[1].trim();
    if (val !== '*') {
      return false;
    }
  }
  return true;
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}

export interface DetectedStoreProduct {
  title: string;
  price?: number;
  unit?: string;
  category?: string;
  status?: 'Tersedia' | 'Pre-Order' | 'Habis';
  description?: string;
  imageUrl?: string;
  promoBadge?: string;
}

const FOOD_KEYWORDS_RE =
  /\b(rice\s*bowl|ayam|nasi|mie|bakso|soto|sate|geprek|katsu|teriyaki|sambal|kopi|teh|es\s+|jus|minuman|makanan|kuliner|katering|catering|snack|kue|roti|puding|pisang|salad|lauk|bento|prasmanan|warung|resto|cafe|kedai|dapur|cemilan|jajanan)\b/i;

function detectCategoryFromText(text: string): string {
  const s = text.toLowerCase();
  if (FOOD_KEYWORDS_RE.test(s)) return 'Konsumsi & Katering';
  if (/\b(jas|almamater|seragam|batik|baju|kaos|kemeja|peci|kerudung|jilbab|pin|lencana|bendera|bordir|atribut|pdh|pdl)\b/i.test(s)) {
    return 'Atribut & Seragam';
  }
  if (/\b(buku|modul|kitab|pdprt|makesta|lakmud|lakut|panduan|literasi|majalah|buletin|ebook|materi)\b/i.test(s)) {
    return 'Buku & Modul';
  }
  if (/\b(desain|design|video|editing|fotografi|undangan|spanduk|banner|poster|feed|logo|cetak|percetakan|website|aplikasi|jasa)\b/i.test(s)) {
    return 'Jasa Desain & Media';
  }
  if (/\b(gantungan|totebag|tumbler|mug|topi|stiker|merchandise|souvenir|plakat|selempang)\b/i.test(s)) {
    return 'Merchandise';
  }
  return 'Lainnya';
}

function detectUnitFromProduct(title: string, category: string): string {
  const t = title.toLowerCase();
  if (/\b(paket|hampers|parcel)\b/.test(t)) return 'paket';
  if (/\b(cup|gelas|botol|kopi|teh|jus|jeruk|puding)\b/.test(t)) return 'cup';
  if (/\b(rice\s*bowl|bowl|porsi|nasi|mie|bakso|soto|sate|ayam|box|kotak)\b/.test(t)) return 'porsi';
  if (category === 'Buku & Modul') return 'eksemplar';
  if (category === 'Jasa Desain & Media') return 'project';
  return 'pcs';
}

function extractIndonesianWhatsapp(text: string): string {
  const waLinkMatch =
    text.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?[^"'\s>]*?phone=)(\+?\d{8,16})/i) ||
    text.match(/\bwa\.me\/(\+?\d{8,16})/i);
  const raw = waLinkMatch?.[1] || text.match(/(?:WhatsApp|WA|Telp|HP|Hubungi)[^0-9+]{0,16}((?:\+62|62|08)[0-9\-\s]{7,18})/i)?.[1] || text.match(/\b(08\d{2}[\s-]?\d{3,4}[\s-]?\d{3,5})\b/)?.[1] || '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits || digits.length < 9 || digits.length > 16) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function extractAddressSnippet(text: string): string {
  const m =
    text.match(/(?:berlokasi|lokasi|alamat|pesan antar|area|kawasan|kecamatan|kabupaten|kota)\s*(?:di|:)\s*([A-Z0-9][^.!?\n]{6,110})/i) ||
    text.match(/\bdi\s+((?:[A-Z][a-zA-Z]+(?:\s+[A-Z]?[a-zA-Z]+)*,\s*){1,3}(?:Kabupaten|Kota)?\s*[A-Z][a-zA-Z\s]{2,40})/);
  return m?.[1] ? decodeHtmlEntities(m[1].replace(/\s+/g, ' ').trim()).slice(0, 180) : '';
}

function parseJsNumericPrice(raw: string): number | undefined {
  const clean = raw.replace(/[_\s]/g, '').trim();
  const n = Number(clean);
  if (!Number.isFinite(n) || n < 500 || n > 100_000_000) return undefined;
  return Math.round(n);
}

function parseJsStringField(objChunk: string, keys: string[]): string {
  for (const key of keys) {
    const re = new RegExp(`(?:^|[,{\\s])${key}\\s*:\\s*(?:"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"|'([^'\\\\]*(?:\\\\.[^'\\\\]*)*)'|\`([^\`\\\\]*(?:\\\\.[^\`\\\\]*)*)\`)`, 'm');
    const m = objChunk.match(re);
    const val = m?.[1] ?? m?.[2] ?? m?.[3] ?? '';
    if (val) {
      return val.replace(/\\n/g, ' ').replace(/\\(['"`\\])/g, '$1').replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

export function extractProductsFromBundleCode(code: string, baseUrl: string, fallbackStatus: 'Tersedia' | 'Pre-Order'): DetectedStoreProduct[] {
  const results: DetectedStoreProduct[] = [];
  const seenTitles = new Set<string>();
  const objectRe = /\{[^{}]{12,950}\}/g;
  let match: RegExpExecArray | null;
  let scanned = 0;

  while ((match = objectRe.exec(code)) !== null && scanned < 1500 && results.length < 20) {
    scanned++;
    const chunk = match[0];
    if (!/\b(?:price|harga)\s*:/i.test(chunk)) continue;

    const priceMatch = chunk.match(/\b(?:price|harga)\s*:\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
    const price = priceMatch?.[1] ? parseJsNumericPrice(priceMatch[1]) : undefined;
    if (price === undefined) continue;

    const title = parseJsStringField(chunk, ['name', 'title', 'nama', 'productName', 'menuName']);
    if (!title || title.length < 3 || title.length > 140) continue;
    if (/\$\{/.test(title)) continue;
    const key = title.toLowerCase();
    if (seenTitles.has(key)) continue;

    const description =
      parseJsStringField(chunk, ['description', 'desc', 'deskripsi', 'itemsText', 'subtitle', 'meta']) || '';
    const promoBadge = parseJsStringField(chunk, ['badge', 'label', 'promo']) || '';
    const rawCat = parseJsStringField(chunk, ['category', 'kategori']) || '';
    const rawImage = parseJsStringField(chunk, ['image', 'imageUrl', 'img', 'photo', 'thumbnail']);
    let imageUrl = '';
    if (
      rawImage &&
      !rawImage.includes('${') &&
      (IMAGE_EXT_RE.test(rawImage) || /^https?:\/\//i.test(rawImage))
    ) {
      imageUrl = resolveSafeCandidateUrl(rawImage, baseUrl);
    }

    const category = detectCategoryFromText(`${title} ${rawCat} ${description}`);
    const unit = detectUnitFromProduct(title, category);

    seenTitles.add(key);
    results.push({
      title: title.slice(0, 140),
      price,
      unit,
      category,
      status: fallbackStatus,
      description: description ? description.slice(0, 500) : undefined,
      imageUrl: imageUrl || undefined,
      promoBadge: promoBadge ? promoBadge.slice(0, 40) : undefined,
    });
  }

  return results;
}

export function extractImagesFromBundleCode(
  code: string,
  baseUrl: string
): { heroImageUrl: string; logoUrl: string } {
  const candidateRe = /["'`]((?:https?:\/\/[^"'`\s\\]+|\/(?:src\/)?(?:assets|images|img|media|static|uploads)\/[^"'`\s\\]+)\.(?:jpe?g|png|webp|avif)(?:\?[^"'`\s\\]*)?)["'`]/gi;
  const seen = new Set<string>();
  const allCandidates: Array<{ raw: string; abs: string }> = [];
  let match: RegExpExecArray | null;
  let scanned = 0;

  while ((match = candidateRe.exec(code)) !== null && scanned < 200) {
    scanned++;
    const raw = (match[1] || '').trim();
    if (!raw || raw.includes('${') || /node_modules|spacer|pixel|1x1|blank|placeholder/i.test(raw)) {
      continue;
    }
    const abs = resolveSafeCandidateUrl(raw, baseUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    allCandidates.push({ raw, abs });
  }

  const logoCandidate = allCandidates.find((c) => /(?:logo|brand|emblem|avatar|apple-touch|favicon|icon)/i.test(c.raw));
  const heroCandidate =
    allCandidates.find((c) => /(?:hero|banner|cover|header|showcase|featured)/i.test(c.raw)) ||
    allCandidates.find((c) => c.abs !== logoCandidate?.abs && /(?:menu|product|produk|bowl|food|makanan|foto|photo)/i.test(c.raw)) ||
    allCandidates.find((c) => c.abs !== logoCandidate?.abs) ||
    allCandidates[0];

  return {
    heroImageUrl: heroCandidate?.abs || '',
    logoUrl: logoCandidate?.abs || '',
  };
}

async function isReachableImageUrl(candidateUrl: string): Promise<boolean> {
  if (!candidateUrl) return false;
  try {
    const headResult = await safeFetchWithRedirects(candidateUrl, {
      method: 'HEAD',
      timeoutMs: 2500,
      accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
    });
    const ct = String(headResult.response.headers.get('content-type') || '').toLowerCase();
    headResult.clearTimer();
    if (headResult.response.ok && ct.startsWith('image/')) {
      return true;
    }
    if (headResult.response.status === 405 || headResult.response.status === 403) {
      const getResult = await safeFetchWithRedirects(candidateUrl, {
        method: 'GET',
        timeoutMs: 2500,
        accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
        headers: { Range: 'bytes=0-1024' },
      });
      const getCt = String(getResult.response.headers.get('content-type') || '').toLowerCase();
      getResult.response.body?.cancel?.().catch(() => {});
      getResult.clearTimer();
      return getResult.response.ok && getCt.startsWith('image/');
    }
    return false;
  } catch {
    return false;
  }
}

function extractSameOriginModuleScriptUrls(html: string, finalUrl: string): string[] {
  const out: string[] = [];
  let originHost = '';
  try {
    originHost = new URL(finalUrl).hostname.toLowerCase();
  } catch {
    return out;
  }
  const scriptTags = html.match(/<script\b[^>]*src\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi) || [];
  for (const tag of scriptTags.slice(0, 8)) {
    const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const src = srcMatch?.[1] || srcMatch?.[2] || '';
    if (!src) continue;
    const abs = resolveSafeCandidateUrl(src, finalUrl);
    if (!abs) continue;
    try {
      const parsed = new URL(abs);
      if (parsed.hostname.toLowerCase() !== originHost) continue;
      if (!/\.m?js(\?|$)/i.test(parsed.pathname)) continue;
      out.push(abs);
      if (out.length >= 2) break;
    } catch {
      // skip invalid
    }
  }
  return out;
}

function extractStoreHoursFromCodeOrHtml(text: string): string {
  const m = text.match(/start\s*:\s*['"`](\d{2}:\d{2})['"`][^}]{0,40}end\s*:\s*['"`](\d{2}:\d{2})['"`]/i);
  if (m?.[1] && m?.[2]) {
    const m2 = text.match(/start2\s*:\s*['"`](\d{2}:\d{2})['"`][^}]{0,40}end2\s*:\s*['"`](\d{2}:\d{2})['"`]/i);
    return m2?.[1] && m2?.[2]
      ? `${m[1]}–${m[2]} & ${m2[1]}–${m2[2]} WIB`
      : `${m[1]} – ${m[2]} WIB`;
  }
  const hourLine = text.match(/(?:Buka|Jam\s*(?:Buka|Operasional))[:\s]*([0-9]{1,2}[.:][0-9]{2}\s*[-–]\s*[0-9]{1,2}[.:][0-9]{2}(?:\s*WIB)?)/i);
  return hourLine?.[1] ? hourLine[1].trim() : '';
}

function extractBodyHeroImage(html: string): string {
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags.slice(0, 25)) {
    const srcMatch =
      tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i) ||
      tag.match(/\bdata-src\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const candidate = (srcMatch?.[1] || srcMatch?.[2] || '').trim();
    if (!candidate) continue;
    if (/^(data:|blob:|javascript:)/i.test(candidate)) continue;
    if (/favicon|spacer|pixel|1x1|blank\.gif|transparent|emoji/i.test(candidate)) continue;
    return candidate;
  }
  return '';
}

function extractHomepageLinks(
  html: string,
  baseUrl: string,
  jsonLdItems: Array<{ label: string; url: string }>
): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  const seenUrls = new Set<string>();
  const seenLabels = new Set<string>();

  const pushLink = (rawLabel: string, rawUrl: string) => {
    if (out.length >= 6) return;
    const label = rawLabel.replace(/\s+/g, ' ').trim();
    if (label.length < 3 || label.length > 42) return;
    if (/^(login|masuk|daftar|register|sign\s*in|sign\s*up|privacy|kebijakan|terms|syarat|cookie|skip|menu|home|beranda)$/i.test(label)) {
      return;
    }
    const safeUrl = resolveSafeCandidateUrl(rawUrl, baseUrl);
    if (!safeUrl) return;
    const labelKey = label.toLowerCase();
    if (seenUrls.has(safeUrl) || seenLabels.has(labelKey)) return;
    seenUrls.add(safeUrl);
    seenLabels.add(labelKey);
    out.push({ label, url: safeUrl });
  };

  for (const item of jsonLdItems) {
    pushLink(item.label, item.url);
  }

  const anchorRe = /<a\b[^>]*?href\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = anchorRe.exec(html)) !== null && scanned < 80 && out.length < 6) {
    scanned++;
    const href = (m[1] || m[2] || '').trim();
    if (!href || href.startsWith('#') || /^(javascript|mailto|tel):/i.test(href)) continue;
    const label = stripTags(m[3] || '');
    if (!label) continue;
    pushLink(label, href);
  }

  return out;
}

function extractJsonLdStoreData(html: string): {
  image: string;
  title: string;
  description: string;
  price?: number;
  whatsapp: string;
  address: string;
  items: Array<{ label: string; url: string }>;
  products: DetectedStoreProduct[];
} {
  const result = {
    image: '',
    title: '',
    description: '',
    price: undefined as number | undefined,
    whatsapp: '',
    address: '',
    items: [] as Array<{ label: string; url: string }>,
    products: [] as DetectedStoreProduct[],
  };
  const scripts = html.match(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const scriptTag of scripts.slice(0, 8)) {
    const inner = scriptTag.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!inner || inner.length > 200_000) continue;
    try {
      const parsed = JSON.parse(inner);
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed?.['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        let nodeImg = '';
        const img = node.image || node.logo;
        if (typeof img === 'string') nodeImg = img;
        else if (Array.isArray(img) && typeof img[0] === 'string') nodeImg = img[0];
        else if (img && typeof img.url === 'string') nodeImg = img.url;
        if (!result.image && nodeImg) result.image = nodeImg;

        if (!result.title && typeof node.name === 'string') {
          result.title = node.name.trim();
        }
        if (!result.description && typeof node.description === 'string') {
          result.description = node.description.trim();
        }
        if (!result.whatsapp && typeof node.telephone === 'string') {
          result.whatsapp = extractIndonesianWhatsapp(node.telephone);
        }
        if (!result.address && node.address) {
          const addr = node.address;
          if (typeof addr === 'string') result.address = addr.trim();
          else if (typeof addr === 'object') {
            const parts = [addr.streetAddress, addr.addressLocality, addr.addressRegion]
              .filter((x) => typeof x === 'string' && x.trim())
              .map((x) => x.trim());
            if (parts.length) result.address = parts.join(', ').slice(0, 200);
          }
        }
        let nodePrice: number | undefined;
        if (node.offers) {
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const rawPrice = Number(offer?.price ?? offer?.lowPrice);
          if (Number.isFinite(rawPrice) && rawPrice > 0 && rawPrice <= 1_000_000_000) {
            nodePrice = Math.round(rawPrice);
            if (result.price === undefined) result.price = nodePrice;
          }
        }

        const nodeType = String(node['@type'] || '');
        if (/Product|MenuItem|Food|Offer/i.test(nodeType) && typeof node.name === 'string' && node.name.trim()) {
          const cat = detectCategoryFromText(`${node.name} ${node.description || ''}`);
          result.products.push({
            title: node.name.trim().slice(0, 140),
            price: nodePrice,
            unit: detectUnitFromProduct(node.name, cat),
            category: cat,
            description: typeof node.description === 'string' ? node.description.trim().slice(0, 500) : undefined,
            imageUrl: nodeImg || undefined,
          });
        }

        if (Array.isArray(node.itemListElement)) {
          for (const el of node.itemListElement.slice(0, 10)) {
            const target = el?.item || el;
            const name = typeof target?.name === 'string' ? target.name.trim() : '';
            const url = typeof target?.url === 'string' ? target.url.trim() : typeof el?.url === 'string' ? el.url.trim() : '';
            const offer = target?.offers ? (Array.isArray(target.offers) ? target.offers[0] : target.offers) : null;
            const itemPrice = Number(offer?.price ?? offer?.lowPrice);
            if (name && url) {
              result.items.push({ label: name, url });
            }
            if (name && Number.isFinite(itemPrice) && itemPrice > 0) {
              const cat = detectCategoryFromText(`${name} ${target?.description || ''}`);
              result.products.push({
                title: name.slice(0, 140),
                price: Math.round(itemPrice),
                unit: detectUnitFromProduct(name, cat),
                category: cat,
                description: typeof target?.description === 'string' ? target.description.trim().slice(0, 500) : undefined,
              });
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return result;
}

export function extractStorePreviewFromHtml(html: string, finalUrl: string) {
  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./i, '');
  } catch {
    host = '';
  }

  const jsonLd = extractJsonLdStoreData(html);
  const explicitOgMeta =
    extractMetaContent(html, 'property', 'og:image:secure_url') ||
    extractMetaContent(html, 'property', 'og:image:url') ||
    extractMetaContent(html, 'property', 'og:image') ||
    extractMetaContent(html, 'name', 'og:image') ||
    extractMetaContent(html, 'name', 'twitter:image') ||
    extractMetaContent(html, 'property', 'twitter:image') ||
    extractMetaContent(html, 'name', 'twitter:image:src') ||
    '';

  const ogImage =
    explicitOgMeta ||
    extractMetaContent(html, 'itemprop', 'image') ||
    jsonLd.image ||
    extractLinkHref(html, /^image_src$/i) ||
    extractBodyHeroImage(html) ||
    '';

  const extractedLogo = extractLogoUrlFromHtml(html, finalUrl, explicitOgMeta);
  const iconHref =
    extractBestSizedLinkHref(html, /apple-touch-icon/i) ||
    extractBestSizedLinkHref(html, /\bicon\b/i) ||
    '';

  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = (
    extractMetaContent(html, 'property', 'og:title') ||
    extractMetaContent(html, 'name', 'twitter:title') ||
    jsonLd.title ||
    (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1].replace(/\s+/g, ' ').trim()) : '')
  ).replace(/rise\s*bowl\s+syifaudin/gi, 'Rice Bowl Syifaudin');

  const description =
    extractMetaContent(html, 'property', 'og:description') ||
    extractMetaContent(html, 'name', 'description') ||
    jsonLd.description ||
    '';

  const rawSiteName = extractMetaContent(html, 'property', 'og:site_name');
  const titleStorePrefix = rawTitle ? rawTitle.split(/\s*[—|–-]\s*/)[0]?.trim() : '';
  const storeName = (rawSiteName || titleStorePrefix || host)
    .replace(/rise\s*bowl\s+syifaudin/gi, 'Rice Bowl Syifaudin')
    .slice(0, 120);

  const rawThemeColor = extractMetaContent(html, 'name', 'theme-color');
  const themeColor = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawThemeColor) ? rawThemeColor : '';

  const imageUrl = resolveSafeCandidateUrl(ogImage, finalUrl);
  const extractedIconUrl = resolveSafeCandidateUrl(iconHref, finalUrl);
  const fallbackFavicon = '';
  const homepageLinks = extractHomepageLinks(html, finalUrl, jsonLd.items);
  const platformName = detectPlatformName(host);

  const combinedText = `${rawTitle} ${description} ${stripTags(html.slice(0, 25000))}`;
  const whatsapp = jsonLd.whatsapp || extractIndonesianWhatsapp(`${description} ${html.slice(0, 40000)}`);
  const storeAddress = jsonLd.address || extractAddressSnippet(`${description} ${rawTitle}`);
  const storeHours = extractStoreHoursFromCodeOrHtml(html);
  const suggestedStatus: 'Tersedia' | 'Pre-Order' = /\b(pre[\s-]*order|\(po\)|sistem\s+po)\b/i.test(combinedText)
    ? 'Pre-Order'
    : 'Tersedia';
  const suggestedCategory = detectCategoryFromText(`${rawTitle} ${description}`);
  const suggestedUnit = detectUnitFromProduct(`${rawTitle} ${description}`, suggestedCategory);

  return {
    siteName: storeName.slice(0, 80),
    storeName,
    host,
    platformName,
    themeColor,
    title: rawTitle.slice(0, 160),
    description: description.slice(0, 500),
    price: jsonLd.price,
    whatsapp,
    storeAddress,
    storeHours,
    suggestedCategory,
    suggestedUnit,
    suggestedStatus,
    imageUrl,
    bannerUrl: imageUrl && imageUrl !== extractedLogo.logoUrl ? imageUrl : '',
    logoUrl: extractedLogo.logoUrl,
    logoSource: extractedLogo.logoSource,
    iconUrl: extractedLogo.logoUrl || extractedIconUrl || fallbackFavicon,
    faviconUrl: fallbackFavicon,
    homepageLinks,
    detectedProducts: jsonLd.products,
  };
}

export function registerMarketplacePreviewRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler
) {
  app.post('/api/marketplace/link-preview', requireAuth, async (req, res) => {
    try {
      const normalized = normalizeExternalUrl(String(req.body?.url || ''));
      if (!normalized) {
        return res.status(400).json({
          ok: false,
          error: 'Format URL toko/website tidak valid. Gunakan https://...',
        });
      }

      const forceRefresh = Boolean(req.body?.forceRefresh);
      if (!forceRefresh) {
        const cachedPayload = getCachedPreviewResponse(normalized);
        if (cachedPayload) {
          return res.json(cachedPayload);
        }
      }

      const host = new URL(normalized).hostname.replace(/^www\./i, '');
      const platformName = detectPlatformName(host);
      const defaultFavicon = '';

      // Short-circuit direct image URLs
      if (IMAGE_EXT_RE.test(normalized)) {
        return res.json({
          ok: true,
          preview: {
            sourceUrl: normalized,
            siteName: host,
            storeName: host,
            host,
            platformName,
            themeColor: '',
            title: '',
            description: '',
            imageUrl: normalized,
            proxiedImageUrl: `/api/marketplace/image-proxy?url=${encodeURIComponent(normalized)}`,
            iconUrl: defaultFavicon,
            faviconUrl: defaultFavicon,
            homepageLinks: [],
            detectedProducts: [],
            iframeAllowed: false,
            isDirectImage: true,
          },
        });
      }

      const readLimitedText = async (resp: Response, clearTimer: () => void, maxBytes = MAX_HTML_BYTES, stopOnBody = true): Promise<string> => {
        try {
          const reader = resp.body?.getReader();
          if (!reader) return (await resp.text()).slice(0, maxBytes);
          const decoder = new TextDecoder('utf-8');
          let out = '';
          let bytes = 0;
          while (bytes < maxBytes) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            out += decoder.decode(value, { stream: true });
            if (stopOnBody && bytes > 550_000 && /<\/body>/i.test(out)) {
              break;
            }
          }
          reader.cancel().catch(() => {});
          return out;
        } finally {
          clearTimer();
        }
      };

      const attemptAgents = [
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      ];

      const parsedInputUrl = new URL(normalized);
      const originRootUrl = `${parsedInputUrl.origin}/`;
      const candidateFetchUrls =
        normalized !== originRootUrl && (parsedInputUrl.pathname !== '/' || Boolean(parsedInputUrl.search))
          ? [normalized, originRootUrl]
          : [normalized];

      let bestExtracted: ReturnType<typeof extractStorePreviewFromHtml> | null = null;
      let bestHtml = '';
      let bestFinalUrl = normalized;
      let bestResolvedSpecificUrl = '';
      let bestIframeAllowed = false;
      let lastErrorMsg = '';
      let lastStatus = 0;

      for (const targetFetchUrl of candidateFetchUrls) {
        if (bestExtracted) break;
        const isOriginalTarget = targetFetchUrl === normalized;
        for (const ua of attemptAgents) {
          const isBrowserUa = ua.includes('Mozilla/');
          let fetchResult: { response: Response; finalUrl: string; clearTimer: () => void };
          try {
            fetchResult = await safeFetchWithRedirects(targetFetchUrl, {
              timeoutMs: PREVIEW_TIMEOUT_MS,
              accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
              userAgent: ua,
              headers: isBrowserUa
                ? {
                    'Sec-Fetch-Dest': 'document',
                    'Sec-Fetch-Mode': 'navigate',
                    'Sec-Fetch-Site': 'none',
                    'Upgrade-Insecure-Requests': '1',
                  }
                : undefined,
            });
          } catch (err: any) {
            lastErrorMsg =
              err?.name === 'AbortError'
                ? 'Waktu habis saat mengambil pratinjau toko.'
                : err?.message || 'Tidak dapat mengakses situs toko.';
            continue;
          }

          const { response, finalUrl, clearTimer } = fetchResult;
          if (isOriginalTarget && finalUrl) {
            bestResolvedSpecificUrl = finalUrl;
          }
          if (isOriginalTarget || !bestResolvedSpecificUrl) {
            bestFinalUrl = finalUrl;
          }
          lastStatus = response.status;
          const contentType = String(response.headers.get('content-type') || '').toLowerCase();

          if (contentType.startsWith('image/')) {
            clearTimer();
            return res.json({
              ok: true,
              preview: {
                sourceUrl: finalUrl,
                siteName: host,
                storeName: host,
                host,
                platformName,
                themeColor: '',
                title: '',
                description: '',
                imageUrl: finalUrl,
                galleryUrls: [finalUrl],
                proxiedImageUrl: `/api/marketplace/image-proxy?url=${encodeURIComponent(finalUrl)}`,
                iconUrl: defaultFavicon,
                faviconUrl: defaultFavicon,
                homepageLinks: [],
                contactLinks: [],
                deliveryOptions: [],
                detectedProducts: [],
                iframeAllowed: false,
                isDirectImage: true,
              },
            });
          }

          if (!response.ok) {
            clearTimer();
            continue;
          }

          const iframeOk = isIframeAllowedByHeaders(response.headers, finalUrl);
          const html = await readLimitedText(response, clearTimer, MAX_HTML_BYTES, true);
          const extracted = extractStorePreviewFromHtml(html, finalUrl);
          if (isAntiBotChallengePage(html, extracted.title) && !extracted.imageUrl && extracted.detectedProducts.length === 0) {
            lastStatus = lastStatus || 403;
            continue;
          }
          if (!bestExtracted || (!bestExtracted.imageUrl && extracted.imageUrl) || (extracted.detectedProducts.length > bestExtracted.detectedProducts.length)) {
            bestExtracted = extracted;
            bestHtml = html;
            bestFinalUrl = finalUrl;
            bestIframeAllowed = iframeOk;
          }
          if (extracted.imageUrl && extracted.detectedProducts.length > 0) {
            bestExtracted = extracted;
            bestHtml = html;
            bestFinalUrl = finalUrl;
            bestIframeAllowed = iframeOk;
            break;
          }
        }
      }

      if (!bestExtracted) {
        const resolvedFallbackUrl = bestResolvedSpecificUrl || bestFinalUrl || normalized;
        const fallback = extractFallbackFromStoreUrl(resolvedFallbackUrl);
        const resolvedHost = fallback.host || host;
        const resolvedPlatform = fallback.platformName || platformName;
        const isKnownMarketplace = resolvedPlatform !== 'Website Toko';
        const warning = isKnownMarketplace
          ? `Tautan ${resolvedPlatform} terdeteksi. ${resolvedPlatform} membatasi pembacaan otomatis dari luar, sehingga info dasar tautan sudah disiapkan — silakan lengkapi harga, foto, dan detail lainnya.`
          : lastStatus > 0
            ? `Situs toko menolak akses otomatis (HTTP ${lastStatus}). Anda dapat mengisi detail produk secara manual di bawah.`
            : lastErrorMsg || 'Tidak dapat mengakses situs toko.';
        return res.json({
          ok: true,
          partial: true,
          partialReason: lastStatus > 0 ? 'upstream_http_error' : 'network_error',
          upstreamStatus: lastStatus || undefined,
          warning,
          preview: {
            sourceUrl: resolvedFallbackUrl,
            siteName: fallback.storeName || resolvedHost,
            storeName: fallback.storeName || resolvedHost,
            host: resolvedHost,
            platformName: resolvedPlatform,
            themeColor: '',
            title: fallback.title,
            description: fallback.description,
            imageUrl: '',
            galleryUrls: [],
            proxiedImageUrl: '',
            iconUrl: defaultFavicon,
            faviconUrl: defaultFavicon,
            homepageLinks: [],
            contactLinks: [],
            deliveryOptions: [],
            detectedProducts: [],
            iframeAllowed: false,
            isDirectImage: false,
          },
        });
      }

      // Safely inspect same-origin SPA JS bundle(s) for menu/product data, hero/logo images, hours, and WA
      let detectedProducts = [...bestExtracted.detectedProducts];
      let extraHours = bestExtracted.storeHours;
      let extraWhatsapp = bestExtracted.whatsapp;
      let bundleHeroImage = '';
      let bundleLogoImage = '';

      const needsBundleImage =
        !bestExtracted.imageUrl || bestExtracted.iconUrl === bestExtracted.faviconUrl;
      if ((detectedProducts.length === 0 || needsBundleImage) && bestHtml) {
        const scriptUrls = extractSameOriginModuleScriptUrls(bestHtml, bestFinalUrl);
        for (const scriptUrl of scriptUrls) {
          try {
            const { response, clearTimer } = await safeFetchWithRedirects(scriptUrl, {
              timeoutMs: 4500,
              accept: 'application/javascript,text/javascript,*/*',
            });
            if (!response.ok) {
              clearTimer();
              continue;
            }
            const jsCode = await readLimitedText(response, clearTimer, 750_000, false);
            if (detectedProducts.length === 0) {
              const bundleProducts = extractProductsFromBundleCode(
                jsCode,
                bestFinalUrl,
                bestExtracted.suggestedStatus
              );
              if (bundleProducts.length > 0) {
                detectedProducts = bundleProducts;
              }
            }
            if (needsBundleImage && (!bundleHeroImage || !bundleLogoImage)) {
              const imgs = extractImagesFromBundleCode(jsCode, bestFinalUrl);
              if (!bundleHeroImage && imgs.heroImageUrl) bundleHeroImage = imgs.heroImageUrl;
              if (!bundleLogoImage && imgs.logoUrl) bundleLogoImage = imgs.logoUrl;
            }
            if (!extraHours) {
              extraHours = extractStoreHoursFromCodeOrHtml(jsCode);
            }
            if (!extraWhatsapp) {
              extraWhatsapp = extractIndonesianWhatsapp(jsCode);
            }
            if (detectedProducts.length > 0 && (!needsBundleImage || (bundleHeroImage && bundleLogoImage))) {
              break;
            }
          } catch {
            // ignore script inspection failures safely
          }
        }
      }

      // Validate candidate /src/ asset paths so standard Vite builds don't emit dead SPA-fallback URLs
      const sampleSrcProduct = detectedProducts.find((p) => p.imageUrl && /\/src\//i.test(p.imageUrl));
      const [heroReachable, logoReachable, srcProductsReachable] = await Promise.all([
        !bestExtracted.imageUrl && bundleHeroImage ? isReachableImageUrl(bundleHeroImage) : Promise.resolve(false),
        bestExtracted.iconUrl === bestExtracted.faviconUrl && bundleLogoImage
          ? isReachableImageUrl(bundleLogoImage)
          : Promise.resolve(false),
        sampleSrcProduct?.imageUrl ? isReachableImageUrl(sampleSrcProduct.imageUrl) : Promise.resolve(true),
      ]);

      if (!srcProductsReachable) {
        detectedProducts = detectedProducts.map((p) =>
          p.imageUrl && /\/src\//i.test(p.imageUrl) ? { ...p, imageUrl: undefined } : p
        );
      }

      const verifiedHero = heroReachable ? bundleHeroImage : '';
      const verifiedLogo = logoReachable ? bundleLogoImage : '';
      const firstDetected = detectedProducts[0];
      const firstProductWithImg = detectedProducts.find((p) => Boolean(p.imageUrl));
      const bestImage = bestExtracted.imageUrl || verifiedHero || firstProductWithImg?.imageUrl || '';
      const resolvedLogoUrl =
        bestExtracted.logoUrl && bestExtracted.logoSource !== 'og_image'
          ? bestExtracted.logoUrl
          : verifiedLogo || bestExtracted.logoUrl || '';
      const resolvedLogoSource =
        bestExtracted.logoUrl && bestExtracted.logoSource !== 'og_image'
          ? bestExtracted.logoSource
          : verifiedLogo
            ? 'bundle'
            : bestExtracted.logoSource;
      const bestIcon = resolvedLogoUrl || bestExtracted.iconUrl || bestExtracted.faviconUrl;
      const bestPrice = bestExtracted.price ?? firstDetected?.price;
      const bestCategory =
        firstDetected?.category && firstDetected.category !== 'Lainnya'
          ? firstDetected.category
          : bestExtracted.suggestedCategory;
      const bestUnit = firstDetected?.unit || bestExtracted.suggestedUnit;

      const responsePayload = {
        ok: true,
        partial: !bestImage && detectedProducts.length === 0,
        warning:
          detectedProducts.length > 0
            ? `Berhasil mendeteksi ${detectedProducts.length} produk/menu dari link toko.`
            : !bestImage
              ? 'Tampilan halaman awal toko dimuat. Data toko sudah diisi otomatis dan siap dilengkapi.'
              : undefined,
        preview: {
          sourceUrl: bestFinalUrl,
          ...bestExtracted,
          whatsapp: extraWhatsapp || bestExtracted.whatsapp,
          storeHours: extraHours || bestExtracted.storeHours,
          suggestedCategory: bestCategory,
          suggestedUnit: bestUnit,
          price: bestPrice,
          imageUrl: bestImage,
          bannerUrl: bestImage && bestImage !== resolvedLogoUrl ? bestImage : '',
          logoUrl: resolvedLogoUrl,
          logoSource: resolvedLogoSource,
          iconUrl: bestIcon,
          proxiedImageUrl: bestImage
            ? `/api/marketplace/image-proxy?url=${encodeURIComponent(bestImage)}`
            : '',
          detectedProducts,
          iframeAllowed: bestIframeAllowed,
          isDirectImage: false,
        },
      };

      setCachedPreviewResponse(normalized, responsePayload, responsePayload.partial);
      return res.json(responsePayload);
    } catch (err: any) {
      console.error('Marketplace link preview error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat pratinjau link toko.' });
    }
  });

  // SSRF-safe image proxy to load hotlink-protected store images cleanly
  app.get('/api/marketplace/image-proxy', async (req, res) => {
    let clearTimer = () => {};
    try {
      const normalized = normalizeExternalUrl(String(req.query.url || ''));
      if (!normalized) {
        return res.status(400).send('Invalid image URL');
      }

      const referer = getMarketplaceImageReferer(normalized);
      const result = await safeFetchWithRedirects(normalized, {
        timeoutMs: PROXY_TIMEOUT_MS,
        accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        ...(referer ? { headers: { Referer: referer } } : {}),
      });
      clearTimer = result.clearTimer;
      const { response } = result;

      if (!response.ok) {
        return res.status(502).send('Upstream image error');
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        return res.status(415).send('Not an image');
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > MAX_IMAGE_BYTES) {
        return res.status(413).send('Image too large');
      }

      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.byteLength > MAX_IMAGE_BYTES) {
        return res.status(413).send('Image too large');
      }

      const cleanContentType = contentType.split(';')[0] || 'image/jpeg';
      res.setHeader('Content-Type', cleanContentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      if (cleanContentType.includes('svg') || cleanContentType.includes('xml')) {
        res.setHeader('Content-Disposition', 'attachment');
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(buf);
    } catch {
      return res.status(502).send('Failed to load image');
    } finally {
      clearTimer();
    }
  });
}
