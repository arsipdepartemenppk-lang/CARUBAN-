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
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }

    const normalizedAppUrl = (appUrlEnv || '').trim().replace(/\/+$/, '');
    if (normalizedAppUrl && origin.replace(/\/+$/, '') === normalizedAppUrl) {
      return true;
    }

    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      return true;
    }

    if (
      host.endsWith('.run.app') ||
      host === 'aistudio.google.com' ||
      host.endsWith('.aistudio.google.com')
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
