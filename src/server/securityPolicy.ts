/**
 * Shared server-side HTTP & WebAuthn security policy helpers.
 */

export function isCorsOriginAllowed(
  origin: string | undefined,
  reqHostHeader?: string,
  appUrlEnv?: string
): boolean {
  if (!origin) return true; // Non-browser or same-origin requests without Origin header
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();

    // Allow Capacitor / Cordova / Ionic Android & iOS WebView wrapper origins
    if ((parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') && host === 'localhost') {
      return true;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }

    const normalizedAppUrl = (appUrlEnv || '').trim().replace(/\/+$/, '');
    if (normalizedAppUrl && origin.replace(/\/+$/, '') === normalizedAppUrl) {
      return true;
    }

    if (host === 'localhost' || host === '127.0.0.1') {
      return true;
    }

    if (
      host === 'aistudio.google.com' ||
      host.endsWith('.aistudio.google.com') ||
      ((host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) && host.endsWith('.run.app'))
    ) {
      return true;
    }

    if (reqHostHeader) {
      const reqHostname = reqHostHeader.split(',')[0].trim().split(':')[0].toLowerCase();
      if (reqHostname && host === reqHostname) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function isStaticAssetOrSpecialPath(rawPath: string | undefined): boolean {
  const cleanPath = String(rawPath || '').split('?')[0].split('#')[0].trim();
  if (!cleanPath || cleanPath === '/') return false;
  if (
    cleanPath.startsWith('/api/') ||
    cleanPath.startsWith('/assets/') ||
    cleanPath.startsWith('/@') ||
    cleanPath.startsWith('/src/') ||
    cleanPath.startsWith('/node_modules/') ||
    cleanPath.startsWith('/uploads/') ||
    cleanPath.startsWith('/books/') ||
    cleanPath.startsWith('/cmaps/') ||
    cleanPath.startsWith('/standard_fonts/') ||
    cleanPath.startsWith('/data/')
  ) {
    return true;
  }
  const lastSegment = cleanPath.split('/').pop() || '';
  return /\.[a-z0-9]{1,12}$/i.test(lastSegment);
}

export function isDisallowedUploadMimeOrExtension(
  filename: string | undefined,
  mimeType: string | undefined
): boolean {
  const mimeLower = String(mimeType || '').trim().toLowerCase();
  const nameLower = String(filename || '').trim().toLowerCase();

  if (
    mimeLower.includes('svg') ||
    mimeLower.includes('html') ||
    mimeLower.includes('xhtml') ||
    mimeLower.includes('xml') ||
    mimeLower.includes('javascript') ||
    mimeLower.includes('ecmascript')
  ) {
    return true;
  }

  if (/\.(svgz?|html?|xhtml|xml|js|mjs|cjs|php|phtml|jsp|asp|aspx|sh|bat|cmd|exe|dll)(?:$|\?)/i.test(nameLower)) {
    return true;
  }

  return false;
}

export function shouldForceAttachmentDisposition(
  mimeType?: string,
  filename?: string
): boolean {
  const mimeLower = String(mimeType || '').trim().toLowerCase();
  const nameLower = String(filename || '').trim().toLowerCase();
  return (
    mimeLower.includes('svg') ||
    mimeLower.includes('html') ||
    mimeLower.includes('xhtml') ||
    mimeLower.includes('xml') ||
    mimeLower.includes('javascript') ||
    /\.(svgz?|html?|xhtml|xml|js|mjs)(?:$|\?)/i.test(nameLower)
  );
}

export function isValidWebAuthnOrigin(originRaw: unknown, rpId: string): boolean {
  if (typeof originRaw !== 'string' || !originRaw.trim()) return false;
  const normalizedRp = String(rpId || '').trim().toLowerCase();
  if (!normalizedRp) return false;

  try {
    const parsed = new URL(originRaw);
    const host = parsed.hostname.toLowerCase();
    const hostMatches = host === normalizedRp || host.endsWith(`.${normalizedRp}`);
    if (!hostMatches) return false;

    if (host === 'localhost' || host === '127.0.0.1') {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isAllowedLinktreeUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      (host === 'linktr.ee' || host === 'www.linktr.ee')
    );
  } catch {
    return false;
  }
}
