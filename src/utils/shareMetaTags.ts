export function resolveShareOrigin(headers: {
  forwardedProto?: string | string[];
  forwardedHost?: string | string[];
  host?: string | string[];
  protocol?: string;
  fallbackUrl?: string;
}): string {
  const pickFirst = (val?: string | string[]): string => {
    if (!val) return '';
    const raw = Array.isArray(val) ? val[0] : val;
    return raw.split(',')[0].trim();
  };

  const host = pickFirst(headers.forwardedHost) || pickFirst(headers.host);
  const protoHeader = pickFirst(headers.forwardedProto);
  if (host) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto = protoHeader || (isLocal ? headers.protocol || 'http' : 'https');
    return `${proto}://${host}`.replace(/\/+$/, '');
  }

  const fallback = (headers.fallbackUrl || '').trim().replace(/\/+$/, '');
  return fallback || 'https://caruban-core.app';
}

export function injectShareMetaTags(
  html: string,
  origin: string,
  requestPath: string = '/login'
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const normalizedPath = requestPath.startsWith('/') ? requestPath : `/${requestPath}`;
  const fullUrl = `${cleanOrigin}${normalizedPath === '/' ? '/login' : normalizedPath}`;
  const ogImageUrl = `${cleanOrigin}/og-share-card.png`;

  return html
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${fullUrl}" />`
    )
    .replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${ogImageUrl}" />`
    )
    .replace(
      /<meta\s+property="og:image:secure_url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image:secure_url" content="${ogImageUrl}" />`
    )
    .replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${ogImageUrl}" />`
    )
    .replace(
      /"image":\s*"\/og-share-card\.png"/g,
      `"image": "${ogImageUrl}"`
    );
}
