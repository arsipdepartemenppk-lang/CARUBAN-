import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Lock,
  Package,
  RefreshCw,
  Store,
} from 'lucide-react';
import { auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { isSafeHttpUrl } from '../../types/marketplacePayment';
import { cn } from '../../lib/utils';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg|bmp)(\?|#|$)/i;

const KNOWN_STORE_DOMAINS = [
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
  'bukalapak.com',
  'm.bukalapak.com',
  'bukalapak.id',
  'bl.id',
  'lazada.co.id',
  'm.lazada.co.id',
  's.lazada.co.id',
  'lazada.com',
  'blibli.com',
  'm.blibli.com',
  's.blibli.com',
  'blib.li',
  'tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'shop.tiktok.com',
  'instagram.com',
  'linktr.ee',
  'lynk.id',
  'desty.page',
  'bio.link',
  'beacons.ai',
  'campsite.bio',
  'bento.me',
  'wa.me',
  'wa.link',
  'bit.ly',
  'tinyurl.com',
  's.id',
];

export const KNOWN_BLOCKED_IFRAME_DOMAINS = [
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
  'lynk.id',
  'desty.page',
  'bio.link',
  'beacons.ai',
  'campsite.bio',
  'bento.me',
  'wa.me',
  'wa.link',
];

export interface HomepageLinkItem {
  label: string;
  url: string;
}

export interface DetectedStoreProductPreview {
  title: string;
  price?: number;
  unit?: string;
  category?: string;
  status?: 'Tersedia' | 'Pre-Order' | 'Habis';
  description?: string;
  imageUrl?: string;
  promoBadge?: string;
}

export interface StorePreviewData {
  sourceUrl: string;
  imageUrl: string;
  proxiedImageUrl: string;
  iconUrl: string;
  faviconUrl: string;
  host: string;
  siteName: string;
  storeName?: string;
  platformName: string;
  title: string;
  description: string;
  price?: number;
  whatsapp?: string;
  storeAddress?: string;
  storeHours?: string;
  suggestedCategory?: string;
  suggestedUnit?: string;
  suggestedStatus?: 'Tersedia' | 'Pre-Order';
  homepageLinks: HomepageLinkItem[];
  detectedProducts?: DetectedStoreProductPreview[];
  iframeAllowed: boolean;
}

const PREVIEW_STORAGE_KEY = 'caruban_store_preview_cache_v2';
const PREVIEW_STORAGE_TTL_MS = 60 * 60 * 1000;
const MAX_PERSISTED_PREVIEWS = 40;

const previewCache = new Map<string, StorePreviewData>();
const inflightRequests = new Map<string, Promise<StorePreviewData | null>>();

function readPersistedPreviewMap(): Record<string, { ts: number; data: StorePreviewData }> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getPreviewFromCache(normalizedUrl: string): StorePreviewData | null {
  const mem = previewCache.get(normalizedUrl);
  if (mem) return mem;
  const map = readPersistedPreviewMap();
  const entry = map[normalizedUrl];
  if (!entry || !entry.data || typeof entry.ts !== 'number') return null;
  if (Date.now() - entry.ts > PREVIEW_STORAGE_TTL_MS) return null;
  const d = entry.data;
  const sanitized: StorePreviewData = {
    sourceUrl: isSafeHttpUrl(d.sourceUrl) ? d.sourceUrl : normalizedUrl,
    imageUrl: isSafeHttpUrl(d.imageUrl) ? d.imageUrl : '',
    proxiedImageUrl:
      typeof d.proxiedImageUrl === 'string' && d.proxiedImageUrl.startsWith('/api/marketplace/image-proxy')
        ? d.proxiedImageUrl
        : '',
    iconUrl: isSafeHttpUrl(d.iconUrl) && !d.iconUrl.includes('google.com/s2/favicons') ? d.iconUrl : '',
    faviconUrl: isSafeHttpUrl(d.faviconUrl) && !d.faviconUrl.includes('google.com/s2/favicons') ? d.faviconUrl : '',
    host: String(d.host || ''),
    siteName: String(d.siteName || ''),
    storeName: typeof d.storeName === 'string' ? d.storeName : undefined,
    platformName: String(d.platformName || 'Website Toko'),
    title: String(d.title || ''),
    description: String(d.description || ''),
    price: typeof d.price === 'number' ? d.price : undefined,
    whatsapp: typeof d.whatsapp === 'string' ? d.whatsapp : undefined,
    storeAddress: typeof d.storeAddress === 'string' ? d.storeAddress : undefined,
    storeHours: typeof d.storeHours === 'string' ? d.storeHours : undefined,
    suggestedCategory: typeof d.suggestedCategory === 'string' ? d.suggestedCategory : undefined,
    suggestedUnit: typeof d.suggestedUnit === 'string' ? d.suggestedUnit : undefined,
    suggestedStatus: d.suggestedStatus === 'Pre-Order' ? 'Pre-Order' : 'Tersedia',
    homepageLinks: Array.isArray(d.homepageLinks)
      ? d.homepageLinks.filter(
          (item) => item && typeof item.label === 'string' && typeof item.url === 'string' && isSafeHttpUrl(item.url)
        ).slice(0, 6)
      : [],
    detectedProducts: Array.isArray(d.detectedProducts) ? d.detectedProducts.slice(0, 20) : [],
    iframeAllowed: Boolean(d.iframeAllowed),
  };
  previewCache.set(normalizedUrl, sanitized);
  return sanitized;
}

function persistPreviewToCache(normalizedUrl: string, data: StorePreviewData): void {
  previewCache.set(normalizedUrl, data);
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const map = readPersistedPreviewMap();
    map[normalizedUrl] = { ts: Date.now(), data };
    const entries = Object.entries(map)
      .filter(([, v]) => v && typeof v.ts === 'number' && Date.now() - v.ts <= PREVIEW_STORAGE_TTL_MS)
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, MAX_PERSISTED_PREVIEWS);
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota / storage errors
  }
}

async function waitForAuthReadyBrief(timeoutMs = 1800): Promise<void> {
  try {
    if (auth.currentUser) return;
    const ready = (auth as { authStateReady?: () => Promise<void> }).authStateReady;
    if (typeof ready !== 'function') return;
    await Promise.race([
      ready.call(auth),
      new Promise<void>((resolve) => {
        if (typeof window !== 'undefined') {
          window.setTimeout(resolve, timeoutMs);
        } else {
          setTimeout(resolve, timeoutMs);
        }
      }),
    ]);
  } catch {
    // ignore
  }
}

export function normalizeStoreInputUrl(raw?: string): string {
  let s = (raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!s) return '';
  if (
    s.startsWith('/uploads/') ||
    s.startsWith('/api/media/') ||
    s.startsWith('/api/marketplace/image-proxy')
  ) {
    return s.includes('..') ? '' : s;
  }
  if (/^(javascript|data|vbscript|file):/i.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) {
    const embedded = s.match(/https?:\/\/[^\s<>"'`]+/i);
    if (embedded) {
      s = embedded[0];
    }
  }
  s = s.replace(/[.,;:'")\]}>]+$/, '');
  if (!s) return '';
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(parsed.hostname)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function looksLikeWebpageUrl(raw?: string): boolean {
  const normalized = normalizeStoreInputUrl(raw);
  if (!normalized || normalized.startsWith('/')) return false;
  try {
    const parsed = new URL(normalized);
    const path = parsed.pathname.toLowerCase();
    if (path.startsWith('/uploads/') || path.startsWith('/api/')) return false;
    if (IMAGE_EXT_RE.test(normalized)) return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (
      host.includes('cloudinary.com') ||
      host.includes('googleusercontent.com') ||
      host.includes('unsplash.com') ||
      host.includes('pexels.com') ||
      host.includes('ibb.co') ||
      host.includes('imgur.com') ||
      host.includes('susercontent.com') ||
      host.includes('cf.shopee.co.id') ||
      host.includes('tokopedia.net') ||
      host.includes('tiktokcdn.com') ||
      host.includes('ibyteimg.com') ||
      host.includes('lazcdn.com') ||
      host.includes('static-src.com')
    ) {
      return false;
    }
    if (KNOWN_STORE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    return true;
  } catch {
    return false;
  }
}

export function extractHostname(raw?: string): string {
  const normalized = normalizeStoreInputUrl(raw);
  if (!normalized || normalized.startsWith('/')) return '';
  try {
    return new URL(normalized).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function detectStorePlatformLabel(host: string): string {
  const h = host.toLowerCase();
  if (h.includes('shopee') || h === 'shp.ee') return 'Shopee';
  if (h.includes('tokopedia') || h === 'tokopedia.link') return 'Tokopedia';
  if (h.includes('tiktok')) return 'TikTok Shop';
  if (h.includes('lazada')) return 'Lazada';
  if (h.includes('bukalapak') || h === 'bl.id') return 'Bukalapak';
  if (h.includes('blibli') || h === 'blib.li') return 'Blibli';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('linktr.ee')) return 'Linktree';
  if (
    h === 'lynk.id' ||
    h === 'desty.page' ||
    h === 'bio.link' ||
    h === 'beacons.ai' ||
    h === 'campsite.bio' ||
    h === 'bento.me'
  ) {
    return 'Link Bio Toko';
  }
  if (h === 'wa.me' || h === 'wa.link') return 'WhatsApp Store';
  return 'Website Toko';
}

export function isLikelyIframeEmbeddable(raw?: string): boolean {
  const normalized = normalizeStoreInputUrl(raw);
  if (!normalized || normalized.startsWith('/')) return false;
  if (!looksLikeWebpageUrl(normalized)) return false;
  try {
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return false;
    return !KNOWN_BLOCKED_IFRAME_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export function primeStorePreviewCache(url: string, data: StorePreviewData): void {
  const normalized = normalizeStoreInputUrl(url);
  if (!normalized || normalized.startsWith('/')) return;
  persistPreviewToCache(normalized, data);
}

export function invalidateStorePreviewCache(url?: string): void {
  if (!url) {
    previewCache.clear();
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(PREVIEW_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    return;
  }
  const normalized = normalizeStoreInputUrl(url);
  if (!normalized) return;
  previewCache.delete(normalized);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const map = readPersistedPreviewMap();
      if (normalized in map) {
        delete map[normalized];
        window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(map));
      }
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchStorePreviewCached(
  rawUrl: string,
  forceRefresh = false
): Promise<StorePreviewData | null> {
  const normalized = normalizeStoreInputUrl(rawUrl);
  if (!normalized || normalized.startsWith('/')) return null;

  if (!forceRefresh) {
    const cached = getPreviewFromCache(normalized);
    if (cached && (cached.imageUrl || cached.title || cached.description)) {
      return cached;
    }
  }

  if (!forceRefresh && inflightRequests.has(normalized)) {
    return inflightRequests.get(normalized)!;
  }

  const fallbackHost = extractHostname(normalized);

  const reqPromise = (async () => {
    await waitForAuthReadyBrief();
    const res = await authFetch('/api/marketplace/link-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: normalized, forceRefresh }),
    });
    if (!res.ok) return getPreviewFromCache(normalized);
    const data = await res.json();
    const p = data?.ok ? data.preview : null;
    if (!p) return getPreviewFromCache(normalized);
    const links: HomepageLinkItem[] = Array.isArray(p.homepageLinks)
      ? p.homepageLinks
          .filter(
            (item: any) =>
              item &&
              typeof item.label === 'string' &&
              typeof item.url === 'string' &&
              isSafeHttpUrl(item.url)
          )
          .slice(0, 6)
      : [];
    const host = String(p.host || fallbackHost);
    const entry: StorePreviewData = {
      sourceUrl: isSafeHttpUrl(p.sourceUrl) ? p.sourceUrl : normalized,
      imageUrl: isSafeHttpUrl(p.imageUrl) ? p.imageUrl : '',
      proxiedImageUrl: typeof p.proxiedImageUrl === 'string' ? p.proxiedImageUrl : '',
      iconUrl:
        isSafeHttpUrl(p.iconUrl) && !String(p.iconUrl).includes('google.com/s2/favicons')
          ? p.iconUrl
          : '',
      faviconUrl:
        isSafeHttpUrl(p.faviconUrl) && !String(p.faviconUrl).includes('google.com/s2/favicons')
          ? p.faviconUrl
          : '',
      host,
      siteName: String(p.siteName || host),
      storeName: typeof p.storeName === 'string' ? p.storeName : undefined,
      platformName: String(p.platformName || detectStorePlatformLabel(host)),
      title: String(p.title || ''),
      description: String(p.description || ''),
      price: typeof p.price === 'number' ? p.price : undefined,
      whatsapp: typeof p.whatsapp === 'string' ? p.whatsapp : undefined,
      storeAddress: typeof p.storeAddress === 'string' ? p.storeAddress : undefined,
      storeHours: typeof p.storeHours === 'string' ? p.storeHours : undefined,
      suggestedCategory: typeof p.suggestedCategory === 'string' ? p.suggestedCategory : undefined,
      suggestedUnit: typeof p.suggestedUnit === 'string' ? p.suggestedUnit : undefined,
      suggestedStatus: p.suggestedStatus === 'Pre-Order' ? 'Pre-Order' : 'Tersedia',
      homepageLinks: links,
      detectedProducts: Array.isArray(p.detectedProducts) ? p.detectedProducts.slice(0, 20) : [],
      iframeAllowed: Boolean(p.iframeAllowed),
    };
    persistPreviewToCache(normalized, entry);
    return entry;
  })()
    .catch(() => getPreviewFromCache(normalized))
    .finally(() => {
      inflightRequests.delete(normalized);
    });

  inflightRequests.set(normalized, reqPromise);
  return reqPromise;
}

function isSafeImageOrRelativePath(raw?: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (
    s.startsWith('/uploads/') ||
    s.startsWith('/api/media/') ||
    s.startsWith('/api/marketplace/image-proxy')
  ) {
    return !s.includes('..');
  }
  return Boolean(normalizeStoreInputUrl(s));
}

interface MarketplaceImageProps {
  imageUrl?: string;
  storeUrl?: string;
  storeName?: string;
  storeMode?: 'link' | 'manual';
  alt: string;
  className?: string;
  iconSize?: number;
  compact?: boolean;
}

const VIRTUAL_STOREFRONT_WIDTH = 430;

const StoreFaviconIcon: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  fallbackSize?: number;
}> = ({ src, alt, className, fallbackSize = 20 }) => {
  const isBlockedFavicon = Boolean(src && src.includes('google.com/s2/favicons'));
  const safeSrc = src && !isBlockedFavicon ? src : '';
  const [stage, setStage] = useState<'direct' | 'proxy' | 'failed'>(safeSrc ? 'direct' : 'failed');

  useEffect(() => {
    setStage(safeSrc ? 'direct' : 'failed');
  }, [safeSrc]);

  if (!safeSrc || stage === 'failed') {
    return <Store size={fallbackSize} className="text-emerald-500 shrink-0" />;
  }

  const activeSrc =
    stage === 'proxy' && safeSrc.startsWith('http')
      ? `/api/marketplace/image-proxy?url=${encodeURIComponent(safeSrc)}`
      : safeSrc;

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="strict-origin-when-cross-origin"
      onError={() => {
        if (stage === 'direct' && safeSrc.startsWith('http')) {
          setStage('proxy');
        } else {
          setStage('failed');
        }
      }}
      className={cn('w-full h-full object-contain', className)}
    />
  );
};

interface LiveScaledStoreIframeProps {
  url: string;
  title: string;
  className?: string;
}

const LiveScaledStoreIframe: React.FC<LiveScaledStoreIframeProps> = ({
  url,
  title,
  className,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    const timer = window.setTimeout(() => {
      setLoaded(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [url]);

  useEffect(() => {
    const container = hostRef.current;
    const iframe = frameRef.current;
    if (!container || !iframe) return;

    const applyScale = () => {
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (!cw || !ch) return;
      const scale = cw / VIRTUAL_STOREFRONT_WIDTH;
      const virtualHeight = Math.max(320, Math.round(ch / scale));
      iframe.style.width = `${VIRTUAL_STOREFRONT_WIDTH}px`;
      iframe.style.height = `${virtualHeight}px`;
      iframe.style.transform = `scale(${scale})`;
      iframe.style.transformOrigin = 'top left';
    };

    applyScale();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(applyScale) : null;
    ro?.observe(container);
    window.addEventListener('resize', applyScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', applyScale);
    };
  }, [url]);

  return (
    <div
      ref={hostRef}
      className={cn('relative w-full h-full overflow-hidden bg-white dark:bg-zinc-950', className)}
    >
      {!loaded && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[var(--bg-app)] pointer-events-none">
          <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
            Memuat tampilan toko asli...
          </span>
        </div>
      )}
      <iframe
        ref={frameRef}
        src={url}
        title={title}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        referrerPolicy="strict-origin-when-cross-origin"
        loading="eager"
        scrolling="no"
        onLoad={() => setLoaded(true)}
        className="block border-0 pointer-events-none select-none bg-white"
      />
    </div>
  );
};

export const MarketplaceImage: React.FC<MarketplaceImageProps> = ({
  imageUrl,
  storeUrl,
  storeName,
  storeMode,
  alt,
  className,
  iconSize = 36,
  compact = false,
}) => {
  const safeDirect = useMemo(() => {
    if (!isSafeImageOrRelativePath(imageUrl)) return '';
    const trimmed = imageUrl!.trim();
    return trimmed.startsWith('/') ? trimmed : normalizeStoreInputUrl(trimmed);
  }, [imageUrl]);

  const safeStore = useMemo(() => {
    const normalizedStore = normalizeStoreInputUrl(storeUrl);
    if (normalizedStore && !normalizedStore.startsWith('/')) return normalizedStore;
    if (safeDirect && looksLikeWebpageUrl(safeDirect)) return safeDirect;
    return '';
  }, [storeUrl, safeDirect]);

  const storeHost = useMemo(() => extractHostname(safeStore || safeDirect), [safeStore, safeDirect]);
  const likelyEmbeddable = useMemo(() => isLikelyIframeEmbeddable(safeStore), [safeStore]);

  const initialStage = useMemo<
    'direct' | 'proxy' | 'live' | 'resolve' | 'resolved-direct' | 'icon' | 'fallback'
  >(() => {
    if (safeDirect && !looksLikeWebpageUrl(safeDirect)) return 'direct';
    if (safeStore) {
      const cached = getPreviewFromCache(safeStore);
      if (cached && !cached.iframeAllowed) {
        if (cached.imageUrl) return 'resolved-direct';
        if (cached.title || cached.description || cached.iconUrl) return 'icon';
      }
      if (likelyEmbeddable) return 'live';
      return 'resolve';
    }
    if (safeDirect) return 'direct';
    return 'fallback';
  }, [safeDirect, safeStore, likelyEmbeddable]);

  const [stage, setStage] = useState<
    'direct' | 'proxy' | 'live' | 'resolve' | 'resolved-direct' | 'resolved-proxy' | 'icon' | 'fallback'
  >(initialStage);
  const [resolved, setResolved] = useState<StorePreviewData | null>(() =>
    safeStore ? getPreviewFromCache(safeStore) : null
  );
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    setStage(initialStage);
    setResolved(safeStore ? getPreviewFromCache(safeStore) : null);
    setResolving(false);
  }, [safeDirect, safeStore, initialStage]);

  useEffect(() => {
    if (!safeStore || (stage !== 'resolve' && stage !== 'live')) return;
    if (stage === 'live' && resolved) return;
    let active = true;

    const applyEntry = (entry: StorePreviewData | null) => {
      if (!entry) {
        if (stage === 'resolve') {
          setStage(likelyEmbeddable ? 'live' : storeHost ? 'icon' : 'fallback');
        }
        return;
      }
      setResolved(entry);
      if (entry.iframeAllowed) {
        setStage('live');
      } else if (entry.imageUrl) {
        setStage('resolved-direct');
      } else if (entry.iconUrl || entry.title || entry.host) {
        setStage('icon');
      } else {
        setStage('fallback');
      }
    };

    const cached = getPreviewFromCache(safeStore);
    if (cached && (cached.imageUrl || cached.title || cached.description)) {
      applyEntry(cached);
      return;
    }

    const timer = window.setTimeout(() => {
      if (!active) return;
      if (stage === 'resolve') setResolving(true);
      fetchStorePreviewCached(safeStore)
        .then((entry) => {
          if (!active) return;
          applyEntry(entry);
        })
        .catch(() => {
          if (!active) return;
          if (stage === 'resolve') {
            setStage(likelyEmbeddable ? 'live' : storeHost ? 'icon' : 'fallback');
          }
        })
        .finally(() => {
          if (active && stage === 'resolve') setResolving(false);
        });
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [stage, safeStore, storeHost, likelyEmbeddable, resolved]);

  if (stage === 'direct' && safeDirect) {
    return (
      <img
        src={safeDirect}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => {
          if (safeDirect.startsWith('http')) {
            setStage('proxy');
          } else if (safeStore) {
            setStage(likelyEmbeddable ? 'live' : 'resolve');
          } else {
            setStage('fallback');
          }
        }}
        className={cn('w-full h-full object-cover', className)}
      />
    );
  }

  if (stage === 'proxy' && safeDirect) {
    return (
      <img
        src={`/api/marketplace/image-proxy?url=${encodeURIComponent(safeDirect)}`}
        alt={alt}
        loading="lazy"
        onError={() => {
          if (safeStore) {
            setStage(likelyEmbeddable ? 'live' : 'resolve');
          } else if (storeHost) {
            setStage('icon');
          } else {
            setStage('fallback');
          }
        }}
        className={cn('w-full h-full object-cover', className)}
      />
    );
  }

  if (stage === 'live' && safeStore) {
    return (
      <LiveScaledStoreIframe
        url={resolved?.sourceUrl || safeStore}
        title={resolved?.title || resolved?.siteName || storeName || alt}
        className={className}
      />
    );
  }

  if (
    (stage === 'resolved-direct' && resolved?.imageUrl) ||
    (stage === 'resolved-proxy' && (resolved?.proxiedImageUrl || resolved?.imageUrl))
  ) {
    const imgSrc =
      stage === 'resolved-direct'
        ? resolved!.imageUrl
        : resolved!.proxiedImageUrl || `/api/marketplace/image-proxy?url=${encodeURIComponent(resolved!.imageUrl)}`;
    const platform = resolved?.platformName || detectStorePlatformLabel(storeHost);
    const displayBrand = resolved?.storeName || resolved?.siteName || storeName || storeHost;
    const displayIcon =
      resolved?.iconUrl && !resolved.iconUrl.includes('google.com/s2/favicons')
        ? resolved.iconUrl
        : '';

    return (
      <div className={cn('relative w-full h-full overflow-hidden bg-[var(--bg-app)]', className)}>
        <img
          src={imgSrc}
          alt={displayBrand || alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (stage === 'resolved-direct' && resolved?.imageUrl.startsWith('http')) {
              setStage('resolved-proxy');
            } else if (storeHost) {
              setStage('icon');
            } else {
              setStage('fallback');
            }
          }}
          className="w-full h-full object-cover"
        />
        {!compact && storeHost && (
          <div className="absolute inset-x-0 bottom-0 px-3 pt-6 pb-2.5 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-center gap-2.5 text-left">
            <div className="w-8 h-8 rounded-xl bg-white/95 p-1 shadow-sm flex items-center justify-center overflow-hidden shrink-0">
              <StoreFaviconIcon src={displayIcon} alt={displayBrand} fallbackSize={16} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold text-white truncate leading-tight">
                {displayBrand}
              </p>
              <p className="text-[9px] text-white/80 truncate leading-tight mt-0.5">
                {resolved?.description || `${storeHost} · ${platform}`}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (stage === 'resolve' && resolving) {
    const displayBrand = storeName || alt || storeHost;
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center bg-gradient-to-br from-emerald-500/10 via-[var(--bg-app)] to-teal-500/10">
        <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        {!compact && (
          <span className="text-[10px] font-semibold text-[var(--text-muted)] truncate max-w-[85%]">
            Memuat etalase {displayBrand}...
          </span>
        )}
      </div>
    );
  }

  if (stage === 'icon' || storeHost) {
    const iconSrc =
      resolved?.iconUrl && !resolved.iconUrl.includes('google.com/s2/favicons')
        ? resolved.iconUrl
        : '';
    const platform = resolved?.platformName || detectStorePlatformLabel(storeHost);
    const displayTitle = resolved?.storeName || resolved?.siteName || storeName || alt || storeHost;
    const displaySubtitle = resolved?.title && resolved.title !== displayTitle ? resolved.title : resolved?.description;
    return (
      <div className="w-full h-full flex flex-col bg-gradient-to-br from-emerald-500/12 via-[var(--bg-card)] to-teal-500/10 text-left overflow-hidden">
        <div className="flex-1 flex flex-col items-center justify-center gap-2 px-4 py-3 text-center min-h-0">
          <div className="w-12 h-12 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-sm flex items-center justify-center overflow-hidden p-1.5 shrink-0">
            <StoreFaviconIcon
              src={iconSrc}
              alt={displayTitle}
              fallbackSize={22}
            />
          </div>
          {!compact && (
            <div className="min-w-0 max-w-full space-y-1">
              <p className="text-xs font-black text-[var(--text-main)] line-clamp-1">
                {displayTitle}
              </p>
              {displaySubtitle ? (
                <p className="text-[10px] text-[var(--text-muted)] line-clamp-2 leading-snug max-w-[240px] mx-auto">
                  {displaySubtitle}
                </p>
              ) : (
                <p className="text-[10px] text-[var(--text-muted)] inline-flex items-center justify-center gap-1">
                  <Store size={10} className="text-emerald-500 shrink-0" />
                  <span>{platform} · Halaman Utama Toko</span>
                </p>
              )}
            </div>
          )}
        </div>
        {!compact && (
          <div className="px-2.5 py-1.5 border-t border-[var(--border-main)] bg-[var(--bg-app)]/85 flex items-center gap-1.5 shrink-0">
            <Lock size={9} className="text-emerald-500 shrink-0" />
            <span className="text-[9px] font-mono text-[var(--text-muted)] truncate flex-1">
              {storeHost}
            </span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
              {platform}
            </span>
          </div>
        )}
      </div>
    );
  }

  if (!compact && (storeName || storeMode === 'manual')) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center bg-gradient-to-br from-emerald-500/10 via-[var(--bg-card)] to-teal-500/10">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
          <Store size={20} />
        </div>
        <div className="min-w-0 max-w-full space-y-0.5">
          <p className="text-xs font-bold text-[var(--text-main)] line-clamp-1">
            {storeName || alt}
          </p>
          <p className="text-[10px] text-[var(--text-muted)] line-clamp-1">
            {alt}
          </p>
        </div>
      </div>
    );
  }

  return <Package size={iconSize} className="text-[var(--text-muted)] opacity-35" />;
};

interface StorefrontHomepagePreviewProps {
  storeUrl: string;
  productImageUrl?: string;
  fallbackTitle?: string;
  fallbackSeller?: string;
  compact?: boolean;
}

export const StorefrontHomepagePreview: React.FC<StorefrontHomepagePreviewProps> = ({
  storeUrl,
  fallbackTitle,
  fallbackSeller,
  compact = false,
}) => {
  const normalizedStore = useMemo(() => {
    const n = normalizeStoreInputUrl(storeUrl);
    return n && !n.startsWith('/') ? n : '';
  }, [storeUrl]);

  const host = useMemo(() => extractHostname(normalizedStore), [normalizedStore]);
  const platformLabel = useMemo(() => detectStorePlatformLabel(host), [host]);
  const canEmbedIframe = useMemo(
    () => Boolean(normalizedStore && isSafeHttpUrl(normalizedStore) && isLikelyIframeEmbeddable(normalizedStore)),
    [normalizedStore]
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  useEffect(() => {
    if (!canEmbedIframe) {
      setIframeLoaded(true);
      return;
    }
    setIframeLoaded(false);
    const timer = window.setTimeout(() => {
      setIframeLoaded(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [normalizedStore, reloadKey, canEmbedIframe]);

  if (!normalizedStore || !host || !isSafeHttpUrl(normalizedStore)) return null;

  const displaySiteName = fallbackSeller || fallbackTitle || host;
  const openLabel =
    platformLabel !== 'Website Toko' ? `Buka di ${platformLabel}` : 'Buka Toko Asli';

  const handleReload = () => {
    setIframeLoaded(false);
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden shadow-sm">
      {/* Mini Browser Address Bar */}
      <div className="px-3 py-2 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center gap-2">
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
        </div>

        <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]">
          <Lock size={11} className="text-emerald-500 shrink-0" />
          <span className="truncate font-mono text-[var(--text-main)]">{normalizedStore}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canEmbedIframe && (
            <button
              type="button"
              onClick={handleReload}
              title="Muat ulang halaman web toko"
              className="h-7 w-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw size={11} className={!iframeLoaded ? 'animate-spin' : ''} />
            </button>
          )}
          <a
            href={normalizedStore}
            target="_blank"
            rel="noopener noreferrer"
            className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <span>Buka</span>
            <ExternalLink size={10} />
          </a>
        </div>
      </div>

      {/* Live Website or Branded External Store Card (for platforms that block iframe embedding) */}
      {canEmbedIframe ? (
        <div className={cn('relative bg-white dark:bg-zinc-950 w-full', compact ? 'h-80 sm:h-96' : 'h-[480px] sm:h-[560px]')}>
          {!iframeLoaded && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[var(--bg-app)] pointer-events-none">
              <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Memuat web live toko...
              </span>
            </div>
          )}
          <iframe
            key={`${normalizedStore}-${reloadKey}`}
            src={normalizedStore}
            title={`Web Live ${displaySiteName}`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="eager"
            onLoad={() => setIframeLoaded(true)}
            className="w-full h-full border-0 bg-white"
          />
        </div>
      ) : (
        <div
          className={cn(
            'w-full flex flex-col items-center justify-center text-center px-6 bg-gradient-to-br from-emerald-500/8 via-[var(--bg-card)] to-teal-500/8 space-y-4',
            compact ? 'py-10' : 'py-16 sm:py-20'
          )}
        >
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Store size={30} />
          </div>
          <div className="space-y-1.5 max-w-md">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {platformLabel}
            </p>
            <h4 className="text-base font-black text-[var(--text-main)] leading-snug">
              {displaySiteName}
            </h4>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {platformLabel} tidak mengizinkan halaman toko disematkan langsung di dalam aplikasi demi keamanan akun. Klik tombol di bawah untuk membuka halaman toko asli secara langsung.
            </p>
            <p className="text-[11px] font-mono text-[var(--text-muted)] break-all pt-1">
              {host}
            </p>
          </div>
          <a
            href={normalizedStore}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-colors"
          >
            <ExternalLink size={14} />
            <span>{openLabel}</span>
          </a>
        </div>
      )}
    </div>
  );
};
