import { KECAMATAN_COORDINATES, deterministicOffset, resolveKecamatanInfo } from '../data/cirebonCoordinates';
import { authFetch } from './authFetch';

export const DEFAULT_CIREBON_LAT = -6.7372;
export const DEFAULT_CIREBON_LNG = 108.5507;

export interface GeocodedResult {
  lat: number;
  lng: number;
  displayName: string;
  precision: 'address' | 'kecamatan' | 'fallback';
  matchedKecamatan?: string;
}

export function isValidLatLng(lat: unknown, lng: unknown): lat is number {
  const nLat = typeof lat === 'number' ? lat : Number(lat);
  const nLng = typeof lng === 'number' ? lng : Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return false;
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  return true;
}

export function isDefaultCirebonPlaceholder(lat: unknown, lng: unknown): boolean {
  if (!isValidLatLng(lat, lng)) return true;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Math.abs(nLat - DEFAULT_CIREBON_LAT) < 0.00015 &&
    Math.abs(nLng - DEFAULT_CIREBON_LNG) < 0.00015
  );
}

export function hasCustomCoordinates(lat: unknown, lng: unknown, kecamatan?: string): boolean {
  if (!isValidLatLng(lat, lng)) return false;
  if (isDefaultCirebonPlaceholder(lat, lng)) {
    return !kecamatan || !kecamatan.trim();
  }
  return true;
}

const KECAMATAN_SEARCH_PATTERNS: Array<{ key: string; label: string; patterns: string[] }> = [
  // Multi-word and longer names first to avoid substring collisions (e.g. SUSUKANLEBAK before SUSUKAN)
  { key: 'SUSUKANLEBAK', label: 'Susukan Lebak', patterns: ['SUSUKAN LEBAK', 'SUSUKANLEBAK'] },
  { key: 'GUNUNGJATI', label: 'Gunung Jati', patterns: ['GUNUNG JATI', 'GUNUNGJATI'] },
  { key: 'KARANGWARENG', label: 'Karangwareng', patterns: ['KARANG WARENG', 'KARANGWARENG'] },
  { key: 'LEMAHABANG', label: 'Lemahabang', patterns: ['LEMAH ABANG', 'LEMAHABANG'] },
  { key: 'TENGAHTANI', label: 'Tengah Tani', patterns: ['TENGAH TANI', 'TENGAHTANI'] },
  { key: 'KARANGSEMBUNG', label: 'Karangsembung', patterns: ['KARANGSEMBUNG', 'KARANG SEMBUNG'] },
  { key: 'SURANENGGALA', label: 'Suranenggala', patterns: ['SURANENGGALA'] },
  { key: 'ARJAWINANGUN', label: 'Arjawinangun', patterns: ['ARJAWINANGUN'] },
  { key: 'ASTANAJAPURA', label: 'Astanajapura', patterns: ['ASTANAJAPURA'] },
  { key: 'DUKUPUNTANG', label: 'Dukupuntang', patterns: ['DUKUPUNTANG'] },
  { key: 'PANGURAGAN', label: 'Panguragan', patterns: ['PANGURAGAN'] },
  { key: 'CIWARINGIN', label: 'Ciwaringin', patterns: ['CIWARINGIN'] },
  { key: 'KAPETAKAN', label: 'Kapetakan', patterns: ['KAPETAKAN'] },
  { key: 'KLANGENAN', label: 'Klangenan', patterns: ['KLANGENAN'] },
  { key: 'PABEDILAN', label: 'Pabedilan', patterns: ['PABEDILAN'] },
  { key: 'PALIMANAN', label: 'Palimanan', patterns: ['PALIMANAN'] },
  { key: 'PASALEMAN', label: 'Pasaleman', patterns: ['PASALEMAN'] },
  { key: 'JAMBLANG', label: 'Jamblang', patterns: ['JAMBLANG'] },
  { key: 'KALIWEDI', label: 'Kaliwedi', patterns: ['KALIWEDI'] },
  { key: 'KEDAWUNG', label: 'Kedawung', patterns: ['KEDAWUNG'] },
  { key: 'PABUARAN', label: 'Pabuaran', patterns: ['PABUARAN'] },
  { key: 'PANGENAN', label: 'Pangenan', patterns: ['PANGENAN'] },
  { key: 'BABAKAN', label: 'Babakan', patterns: ['BABAKAN'] },
  { key: 'CILEDUG', label: 'Ciledug', patterns: ['CILEDUG'] },
  { key: 'GEGESIK', label: 'Gegesik', patterns: ['GEGESIK'] },
  { key: 'PLUMBON', label: 'Plumbon', patterns: ['PLUMBON'] },
  { key: 'SUSUKAN', label: 'Susukan', patterns: ['SUSUKAN'] },
  { key: 'GEBANG', label: 'Gebang', patterns: ['GEBANG'] },
  { key: 'GEMPOL', label: 'Gempol', patterns: ['GEMPOL'] },
  { key: 'GREGED', label: 'Greged', patterns: ['GREGED'] },
  { key: 'LOSARI', label: 'Losari', patterns: ['LOSARI'] },
  { key: 'PLERED', label: 'Plered', patterns: ['PLERED'] },
  { key: 'SEDONG', label: 'Sedong', patterns: ['SEDONG'] },
  { key: 'SUMBER', label: 'Sumber', patterns: ['SUMBER'] },
  { key: 'BEBER', label: 'Beber', patterns: ['BEBER'] },
  { key: 'DEPOK', label: 'Depok', patterns: ['DEPOK'] },
  { key: 'MUNDU', label: 'Mundu', patterns: ['MUNDU'] },
  { key: 'TALUN', label: 'Talun', patterns: ['TALUN'] },
  { key: 'WALED', label: 'Waled', patterns: ['WALED'] },
  { key: 'WERU', label: 'Weru', patterns: ['WERU'] },
];

export function extractPrimaryAddressSegment(text?: string): string {
  if (!text || !text.trim()) return '';
  return text.split(/[·|\n]/)[0].trim();
}

export function extractKecamatanFromText(text?: string): string | undefined {
  const primary = extractPrimaryAddressSegment(text);
  const source = primary || text;
  if (!source || !source.trim()) return undefined;
  const upper = source
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!upper) return undefined;

  for (const entry of KECAMATAN_SEARCH_PATTERNS) {
    for (const pat of entry.patterns) {
      const regex = new RegExp(`\\b${pat}\\b`, 'i');
      if (regex.test(upper)) {
        return entry.label;
      }
    }
  }
  return undefined;
}

export function getKecamatanBaseCoords(
  kecamatan?: string,
  addressFallback?: string
): { lat: number; lng: number; matchedKecamatan?: string } {
  const candidateKec = kecamatan?.trim() || extractKecamatanFromText(addressFallback);
  if (candidateKec) {
    const key = candidateKec.toUpperCase().replace(/[^A-Z]/g, '');
    const coords = KECAMATAN_COORDINATES[key];
    if (coords) {
      return {
        lat: coords.lat,
        lng: coords.lng,
        matchedKecamatan: candidateKec,
      };
    }
  }
  return {
    lat: DEFAULT_CIREBON_LAT,
    lng: DEFAULT_CIREBON_LNG,
  };
}

export function resolveEntityCoordinates(params: {
  primaryLat?: unknown;
  primaryLng?: unknown;
  secondaryLat?: unknown;
  secondaryLng?: unknown;
  kecamatan?: string;
  alamat?: string;
  organisasi?: 'IPNU' | 'IPPNU';
  fallbackSeed?: string;
  fallbackRadiusDeg?: number;
}): { lat: number; lng: number; isApproximate: boolean } {
  const effectiveKec = params.kecamatan?.trim() || extractKecamatanFromText(params.alamat);

  // 1. Primary custom coordinates (non-placeholder)
  if (isValidLatLng(params.primaryLat, params.primaryLng) && !isDefaultCirebonPlaceholder(params.primaryLat, params.primaryLng)) {
    return {
      lat: Number(params.primaryLat),
      lng: Number(params.primaryLng),
      isApproximate: false,
    };
  }

  // 2. Secondary custom coordinates (non-placeholder, e.g. from Master PK if Pimpinan lacks coords)
  if (isValidLatLng(params.secondaryLat, params.secondaryLng) && !isDefaultCirebonPlaceholder(params.secondaryLat, params.secondaryLng)) {
    return {
      lat: Number(params.secondaryLat),
      lng: Number(params.secondaryLng),
      isApproximate: false,
    };
  }

  // 3. Kecamatan centroid (or deterministic spiral around kecamatan centroid when rendering dense map pins)
  if (effectiveKec) {
    const info = resolveKecamatanInfo(effectiveKec, params.organisasi || 'IPNU');
    if (params.fallbackSeed) {
      const offset = deterministicOffset(
        info.lat,
        info.lng,
        params.fallbackSeed,
        params.fallbackRadiusDeg ?? 0.012
      );
      return { lat: offset.lat, lng: offset.lng, isApproximate: true };
    }
    return { lat: info.lat, lng: info.lng, isApproximate: true };
  }

  // 4. Keep any valid explicit coordinates if no kecamatan was set
  if (isValidLatLng(params.primaryLat, params.primaryLng)) {
    return { lat: Number(params.primaryLat), lng: Number(params.primaryLng), isApproximate: true };
  }
  if (isValidLatLng(params.secondaryLat, params.secondaryLng)) {
    return { lat: Number(params.secondaryLat), lng: Number(params.secondaryLng), isApproximate: true };
  }

  return {
    lat: DEFAULT_CIREBON_LAT,
    lng: DEFAULT_CIREBON_LNG,
    isApproximate: true,
  };
}

export async function geocodeAddress(params: {
  address?: string;
  kecamatan?: string;
  namaLembaga?: string;
}): Promise<GeocodedResult> {
  const primaryAddress = extractPrimaryAddressSegment(params.address) || params.address?.trim() || '';
  const effectiveKec =
    params.kecamatan?.trim() ||
    extractKecamatanFromText(primaryAddress) ||
    extractKecamatanFromText(params.address);

  try {
    const res = await authFetch('/api/maps/geocode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: primaryAddress,
        kecamatan: effectiveKec || '',
        namaLembaga: params.namaLembaga?.trim() || '',
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.ok && isValidLatLng(data.lat, data.lng)) {
        return {
          lat: Number(Number(data.lat).toFixed(6)),
          lng: Number(Number(data.lng).toFixed(6)),
          displayName: String(data.displayName || primaryAddress || effectiveKec || 'Kabupaten Cirebon'),
          precision: data.precision === 'kecamatan' ? 'kecamatan' : 'address',
          matchedKecamatan: effectiveKec,
        };
      }
    }
  } catch {
    // Fall back to kecamatan centroid below
  }

  const base = getKecamatanBaseCoords(effectiveKec, primaryAddress || params.address);
  return {
    lat: base.lat,
    lng: base.lng,
    displayName: base.matchedKecamatan
      ? `Pusat Kec. ${base.matchedKecamatan}, Kabupaten Cirebon`
      : 'Kabupaten Cirebon',
    precision: base.matchedKecamatan ? 'kecamatan' : 'fallback',
    matchedKecamatan: base.matchedKecamatan,
  };
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await authFetch('/api/maps/reverse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lng }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && data?.displayName) {
        return String(data.displayName);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

