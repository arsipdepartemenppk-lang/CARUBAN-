import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Globe,
  Lock,
  Monitor,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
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
  'tokopedia.com',
  'bukalapak.com',
  'lazada.co.id',
  'blibli.com',
  'tiktok.com',
  'instagram.com',
  'linktr.ee',
  's.shopee.co.id',
  'shp.ee',
  'vt.tiktok.com',
  'wa.me',
  'wa.link',
  'bit.ly',
  'tinyurl.com',
  's.id',
];

export const KNOWN_BLOCKED_IFRAME_DOMAINS = [
  'shopee.co.id',
  'shopee.com',
  's.shopee.co.id',
  'shp.ee',
  'tokopedia.com',
  'lazada.co.id',
  'bukalapak.com',
  'blibli.com',
  'tiktok.com',
  'vt.tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.com',
  'linktr.ee',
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

const PREVIEW_STORAGE_KEY = 'caruban_store_preview_cache_v1';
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
    iconUrl: isSafeHttpUrl(d.iconUrl) ? d.iconUrl : '',
    faviconUrl: isSafeHttpUrl(d.faviconUrl) ? d.faviconUrl : '',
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
  const s = (raw || '').trim();
  if (!s) return '';
  if (
    s.startsWith('/uploads/') ||
    s.startsWith('/api/media/') ||
    s.startsWith('/api/marketplace/image-proxy')
  ) {
    return s.includes('..') ? '' : s;
  }
  if (/^(javascript|data|vbscript|file):/i.test(s)) return '';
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
    if (KNOWN_STORE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    if (
      host.includes('cloudinary.com') ||
      host.includes('googleusercontent.com') ||
      host.includes('unsplash.com') ||
      host.includes('pexels.com') ||
      host.includes('ibb.co') ||
      host.includes('imgur.com') ||
      host.includes('down-id.img.susercontent.com') ||
      host.includes('images.tokopedia.net')
    ) {
      return false;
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
  if (h.includes('tokopedia')) return 'Tokopedia';
  if (h.includes('tiktok')) return 'TikTok Shop';
  if (h.includes('lazada')) return 'Lazada';
  if (h.includes('bukalapak')) return 'Bukalapak';
  if (h.includes('blibli')) return 'Blibli';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('linktr.ee')) return 'Linktree';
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
      iconUrl: isSafeHttpUrl(p.iconUrl) ? p.iconUrl : '',
      faviconUrl: isSafeHttpUrl(p.faviconUrl) ? p.faviconUrl : '',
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

const StoreFaviconIcon: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  fallbackSize?: number;
}> = ({ src, alt, className, fallbackSize = 20 }) => {
  const [stage, setStage] = useState<'direct' | 'proxy' | 'failed'>('direct');

  useEffect(() => {
    setStage(src ? 'direct' : 'failed');
  }, [src]);

  if (!src || stage === 'failed') {
    return <Store size={fallbackSize} className="text-emerald-500 shrink-0" />;
  }

  const isGoogleFavicon = src.includes('google.com/s2/favicons');
  const activeSrc =
    stage === 'proxy' && src.startsWith('http')
      ? `/api/marketplace/image-proxy?url=${encodeURIComponent(src)}`
      : src;

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onLoad={(e) => {
        const img = e.currentTarget as HTMLImageElement;
        // Google S2 returns a blurry 16x16 generic globe when a domain has no favicon
        if (isGoogleFavicon && img.naturalWidth > 0 && img.naturalWidth <= 16) {
          setStage('failed');
        }
      }}
      onError={() => {
        if (stage === 'direct' && src.startsWith('http') && !isGoogleFavicon) {
          setStage('proxy');
        } else {
          setStage('failed');
        }
      }}
      className={cn('w-full h-full object-contain', className)}
    />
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

  const initialStage = useMemo<
    'direct' | 'proxy' | 'resolve' | 'resolved-direct' | 'icon' | 'fallback'
  >(() => {
    if (safeDirect && !looksLikeWebpageUrl(safeDirect)) return 'direct';
    if (safeStore) {
      const cached = getPreviewFromCache(safeStore);
      if (cached) {
        if (cached.imageUrl) return 'resolved-direct';
        if (cached.title || cached.description || cached.iconUrl) return 'icon';
      }
      return 'resolve';
    }
    if (safeDirect) return 'direct';
    return 'fallback';
  }, [safeDirect, safeStore]);

  const [stage, setStage] = useState<
    'direct' | 'proxy' | 'resolve' | 'resolved-direct' | 'resolved-proxy' | 'icon' | 'fallback'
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
    if (stage !== 'resolve' || !safeStore) return;
    let active = true;

    const applyEntry = (entry: StorePreviewData | null) => {
      if (!entry) {
        setStage(storeHost ? 'icon' : 'fallback');
        return;
      }
      setResolved(entry);
      if (entry.imageUrl) {
        setStage('resolved-direct');
      } else if (entry.iconUrl || entry.faviconUrl || entry.title || entry.host) {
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
      setResolving(true);
      fetchStorePreviewCached(safeStore)
        .then((entry) => {
          if (!active) return;
          applyEntry(entry);
        })
        .catch(() => {
          if (!active) return;
          setStage(storeHost ? 'icon' : 'fallback');
        })
        .finally(() => {
          if (active) setResolving(false);
        });
    }, 100);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [stage, safeStore, storeHost]);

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
            setStage('resolve');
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
            setStage('resolve');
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
      resolved?.iconUrl ||
      resolved?.faviconUrl ||
      (storeHost ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(storeHost)}&sz=128` : '');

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
            } else if (resolved?.iconUrl || resolved?.faviconUrl || storeHost) {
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

  if ((stage === 'icon' || storeHost) && (resolved?.iconUrl || resolved?.faviconUrl || storeHost)) {
    const iconSrc =
      resolved?.iconUrl ||
      resolved?.faviconUrl ||
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(storeHost)}&sz=128`;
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
  productImageUrl,
  fallbackTitle,
  fallbackSeller,
  compact = false,
}) => {
  const normalizedStore = useMemo(() => {
    const n = normalizeStoreInputUrl(storeUrl);
    return n && !n.startsWith('/') ? n : '';
  }, [storeUrl]);

  const host = useMemo(() => extractHostname(normalizedStore), [normalizedStore]);
  const canTryLive = useMemo(() => isLikelyIframeEmbeddable(normalizedStore), [normalizedStore]);
  const [preview, setPreview] = useState<StorePreviewData | null>(() =>
    normalizedStore ? getPreviewFromCache(normalizedStore) : null
  );
  const [loading, setLoading] = useState(false);
  // Default to the 100%-stable storefront card; let users switch to Web Live on demand
  const [viewMode, setViewMode] = useState<'storefront' | 'live'>('storefront');
  const [heroImgStage, setHeroImgStage] = useState<'direct' | 'proxy' | 'none'>('direct');

  useEffect(() => {
    setHeroImgStage('direct');
    setViewMode('storefront');
    if (!normalizedStore) {
      setPreview(null);
      setLoading(false);
      return;
    }

    const cached = getPreviewFromCache(normalizedStore);
    if (cached && (cached.imageUrl || cached.title || cached.description)) {
      setPreview(cached);
      setLoading(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setLoading(true);
      fetchStorePreviewCached(normalizedStore)
        .then((data) => {
          if (!active || !data) return;
          setPreview(data);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 100);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [normalizedStore]);

  const handleRefresh = async () => {
    if (!normalizedStore || loading) return;
    setLoading(true);
    setHeroImgStage('direct');
    try {
      const data = await fetchStorePreviewCached(normalizedStore, true);
      if (data) {
        setPreview(data);
      }
    } finally {
      setLoading(false);
    }
  };

  if (!normalizedStore || !host) return null;

  const platformName = preview?.platformName || detectStorePlatformLabel(host);
  const iconSrc =
    preview?.iconUrl ||
    preview?.faviconUrl ||
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  const heroCandidate =
    preview?.imageUrl ||
    (productImageUrl && !looksLikeWebpageUrl(productImageUrl) ? productImageUrl.trim() : '');
  const activeHeroSrc =
    heroImgStage === 'direct'
      ? heroCandidate
      : heroImgStage === 'proxy' && preview?.proxiedImageUrl
        ? preview.proxiedImageUrl
        : heroImgStage === 'proxy' && heroCandidate.startsWith('http')
          ? `/api/marketplace/image-proxy?url=${encodeURIComponent(heroCandidate)}`
          : '';
  const displaySiteName = preview?.siteName || fallbackSeller || host;
  const displayHeadline = preview?.title || fallbackTitle || `Selamat Datang di ${displaySiteName}`;
  const displayDesc =
    preview?.description ||
    `Halaman utama toko online ${displaySiteName} pada ${host}. Klik kunjungi toko untuk melihat seluruh etalase produk.`;

  return (
    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden shadow-sm">
      {/* Mini Browser Address Bar */}
      <div className="px-3 py-2 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center gap-2 flex-wrap">
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
        </div>

        <div className="flex-1 min-w-[160px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px]">
          <Lock size={11} className="text-emerald-500 shrink-0" />
          <span className="truncate font-mono text-[var(--text-main)]">{normalizedStore}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(preview ? preview.iframeAllowed : canTryLive) && (
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'storefront' ? 'live' : 'storefront'))}
              className={cn(
                'h-7 px-2.5 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer',
                viewMode === 'live'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40'
              )}
              title="Beralih antara tampilan ringkas dan halaman web langsung"
            >
              <Monitor size={11} />
              <span>{viewMode === 'live' ? 'Ringkasan' : 'Web Live'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            title="Muat ulang tampilan halaman utama toko"
            className="h-7 w-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          </button>
          <a
            href={normalizedStore}
            target="_blank"
            rel="noopener noreferrer"
            className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
          >
            <span>Buka</span>
            <ExternalLink size={10} />
          </a>
        </div>
      </div>

      {/* Live Website Frame matching the actual store page (opt-in for stability on mobile/WebView) */}
      {viewMode === 'live' && (preview ? preview.iframeAllowed : canTryLive) ? (
        <div className="bg-[var(--bg-card)]">
          <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-2 text-[10px] text-amber-700 dark:text-amber-300">
            <span className="truncate">
              Jika tampilan live gagal dimuat di perangkat ini, klik Ringkasan atau Buka.
            </span>
            <button
              type="button"
              onClick={() => setViewMode('storefront')}
              className="font-bold underline shrink-0 cursor-pointer"
            >
              Ringkasan
            </button>
          </div>
          <div className={cn('relative bg-white dark:bg-zinc-950 w-full', compact ? 'h-72 sm:h-80' : 'h-[400px] sm:h-[460px]')}>
            <iframe
              src={preview?.sourceUrl || normalizedStore}
              title={`Halaman Utama ${displaySiteName}`}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy="no-referrer"
              loading="eager"
              className="w-full h-full border-0"
            />
          </div>
        </div>
      ) : (
        /* Storefront Homepage Preview */
        <div className="bg-[var(--bg-card)]">
          {/* Storefront Navbar */}
          <div className="px-3.5 py-2.5 border-b border-[var(--border-main)] flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-500/8 via-transparent to-teal-500/8">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-center overflow-hidden p-1 shrink-0">
                <StoreFaviconIcon
                  src={iconSrc}
                  alt={displaySiteName}
                  fallbackSize={16}
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black text-[var(--text-main)] truncate">
                  {displaySiteName}
                </p>
                <p className="text-[10px] text-[var(--text-muted)] truncate flex items-center gap-1">
                  <Globe size={9} className="text-emerald-500 shrink-0" />
                  <span>{host}</span>
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold shrink-0">
              {platformName} · Beranda
            </span>
          </div>

          {/* Storefront Hero Banner (separate layouts so fallback text never overlaps) */}
          {activeHeroSrc && heroImgStage !== 'none' ? (
            <div className={cn('relative overflow-hidden bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-900', compact ? 'h-36' : 'h-48 sm:h-52')}>
              <img
                src={activeHeroSrc}
                alt={displayHeadline}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (heroImgStage === 'direct' && heroCandidate.startsWith('http')) {
                    setHeroImgStage('proxy');
                  } else {
                    setHeroImgStage('none');
                  }
                }}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col justify-end p-3.5 text-white">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/90 text-white text-[9px] font-bold">
                    <Sparkles size={9} /> Halaman Utama Toko
                  </span>
                  {loading && (
                    <span className="text-[10px] text-white/80">Memuat pratinjau...</span>
                  )}
                </div>
                <h4 className="text-xs sm:text-sm font-black line-clamp-1 leading-snug">
                  {displayHeadline}
                </h4>
                <p className="text-[11px] text-white/85 line-clamp-2 mt-0.5 leading-snug">
                  {displayDesc}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col justify-between gap-4 p-4 bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-900 text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                  <StoreFaviconIcon src={iconSrc} alt={displaySiteName} fallbackSize={20} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/90 text-white text-[9px] font-bold">
                    <Sparkles size={9} /> Halaman Utama Toko
                  </span>
                  {loading && (
                    <span className="text-[10px] text-white/80">Memuat...</span>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black leading-snug">
                  {displayHeadline}
                </h4>
                <p className="text-[11px] text-white/80 line-clamp-3 leading-relaxed">
                  {displayDesc}
                </p>
              </div>
            </div>
          )}

          {/* Storefront Homepage Navigation / Featured Sections */}
          <div className="p-3 space-y-2.5 bg-[var(--bg-card)]">
            {preview && preview.homepageLinks.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  Bagian Halaman Utama Toko
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {preview.homepageLinks.map((lnk) => (
                    <a
                      key={lnk.url}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] transition-colors"
                    >
                      <ShoppingBag size={10} className="text-emerald-500 shrink-0" />
                      <span className="truncate max-w-[160px]">{lnk.label}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] text-[var(--text-muted)] truncate">
                Etalase terhubung ke {host}
              </span>
              <a
                href={normalizedStore}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
              >
                <span>Kunjungi Halaman Utama</span>
                <ExternalLink size={11} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
