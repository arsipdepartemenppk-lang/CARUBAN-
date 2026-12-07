import { KECAMATAN_COORDINATES, deterministicOffset, resolveKecamatanInfo } from '../data/cirebonCoordinates';
import { authFetch } from './authFetch';
import {
  buildGeocodeCandidates,
  classifyNominatimResultPrecision,
  classifyPhotonPrecision,
  deduplicateGeoResults,
  extractGeocodeTokens,
  formatNominatimDisplayName,
  formatPhotonDisplayName,
  getDynamicCirebonViewbox,
  isExplicitNonCirebonQuery,
  isMatchingGeoCandidate,
  scoreGeoResult,
  type GeocodeCandidateQuery,
  type GeocodePlaceResult,
  type GeocodePrecision,
} from './geocodeHelpers';

export type { GeocodePlaceResult, GeocodePrecision };

export const DEFAULT_CIREBON_LAT = -6.7372;
export const DEFAULT_CIREBON_LNG = 108.5507;

export interface GeocodedResult {
  lat: number;
  lng: number;
  displayName: string;
  shortName?: string;
  precision: GeocodePrecision;
  matchedKecamatan?: string;
  results?: GeocodePlaceResult[];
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
  return text
    .split(/[·|]/)[0]
    .replace(/\r?\n+/g, ', ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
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

async function searchDirectOsmFallback(params: {
  address?: string;
  kecamatan?: string;
  namaLembaga?: string;
}): Promise<GeocodePlaceResult[]> {
  const tokens = extractGeocodeTokens(params);
  const candidates = buildGeocodeCandidates(params);
  if (candidates.length === 0) return [];

  const matchContext = {
    rawAddress: tokens.rawAddress,
    cleanKec: tokens.cleanKec,
    extractedVillage: tokens.extractedVillage,
  };

  const isOutsideCirebon = isExplicitNonCirebonQuery(tokens.rawAddress);
  const viewboxMeta = getDynamicCirebonViewbox(tokens.anchorCoords);

  const fetchClientNominatim = async (
    cand: GeocodeCandidateQuery,
    useBoundedCirebon: boolean
  ): Promise<GeocodePlaceResult[]> => {
    try {
      const qParams = new URLSearchParams({
        format: 'jsonv2',
        limit: '6',
        addressdetails: '1',
        countrycodes: 'id',
        'accept-language': 'id,en',
        q: cand.query,
      });
      if (!isOutsideCirebon) {
        qParams.set('viewbox', viewboxMeta.nominatimViewbox);
        qParams.set('bounded', useBoundedCirebon ? '1' : '0');
      }

      const res = await fetch(`https://nominatim.openstreetmap.org/search?${qParams.toString()}`);
      if (!res.ok) return [];
      const data: any = await res.json();
      if (!Array.isArray(data)) return [];
      const out: GeocodePlaceResult[] = [];
      for (const r of data) {
        const lat = Number(r?.lat);
        const lng = Number(r?.lon);
        const displayName = formatNominatimDisplayName(r) || String(r?.display_name || cand.query);
        const matchDisplayName = `${displayName} ${String(r?.display_name || '')}`.trim();
        if (!isMatchingGeoCandidate({ lat, lng, displayName: matchDisplayName }, matchContext)) continue;
        out.push({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          displayName,
          shortName: String(r?.name || displayName.split(',')[0] || displayName).trim(),
          precision: classifyNominatimResultPrecision(r, cand.precision),
          queryUsed: cand.query,
          source: 'nominatim',
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  const fetchClientPhoton = async (queryText: string): Promise<GeocodePlaceResult[]> => {
    try {
      const qParams = new URLSearchParams({
        q: queryText,
        lat: viewboxMeta.biasLat,
        lon: viewboxMeta.biasLon,
        limit: '6',
      });
      if (!isOutsideCirebon) {
        qParams.set('bbox', viewboxMeta.photonBbox);
      }
      const res = await fetch(`https://photon.komoot.io/api/?${qParams.toString()}`);
      if (!res.ok) return [];
      const data: any = await res.json();
      if (!Array.isArray(data?.features)) return [];
      const out: GeocodePlaceResult[] = [];
      for (const feat of data.features) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        const props = feat?.properties || {};
        if (props.countrycode && String(props.countrycode).toUpperCase() !== 'ID') continue;
        const displayName = formatPhotonDisplayName(props) || queryText;
        if (!isMatchingGeoCandidate({ lat, lng, displayName }, matchContext)) continue;
        out.push({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          displayName,
          shortName: String(props.name || props.street || displayName.split(',')[0] || displayName).trim(),
          precision: classifyPhotonPrecision(props),
          queryUsed: queryText,
          source: 'photon',
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  const nonKecCandidates = candidates.filter((c) => c.precision !== 'kecamatan');
  const kecCandidates = candidates.filter((c) => c.precision === 'kecamatan');

  const specificPool: GeocodePlaceResult[] = [];
  const kecamatanPool: GeocodePlaceResult[] = [];

  const addressCands = nonKecCandidates.filter((c) => c.precision === 'address').slice(0, 4);
  const villageCands = nonKecCandidates.filter((c) => c.precision === 'village').slice(0, 2);
  const nominatimQueue = [...addressCands, ...villageCands];

  for (const cand of nominatimQueue) {
    const found = await fetchClientNominatim(cand, !isOutsideCirebon);
    for (const item of found) {
      if (item.precision === 'kecamatan') kecamatanPool.push(item);
      else specificPool.push(item);
    }
    if (specificPool.filter((i) => i.precision === 'address' && scoreGeoResult(i, tokens) >= 150).length >= 2) break;
  }

  // Unbounded retry if bounded Cirebon search returned no specific hits
  if (specificPool.length === 0 && !isOutsideCirebon) {
    for (const cand of nominatimQueue.slice(0, 2)) {
      const found = await fetchClientNominatim(cand, false);
      for (const item of found) {
        if (item.precision === 'kecamatan') kecamatanPool.push(item);
        else specificPool.push(item);
      }
      if (specificPool.length >= 2) break;
    }
  }

  if (specificPool.filter((i) => scoreGeoResult(i, tokens) >= 135).length < 2) {
    const primaryLandmark = tokens.landmarks[0] || '';
    const primaryWay = tokens.streetOnly || tokens.gangOnly || '';
    const photonQueries = Array.from(
      new Set(
        [
          primaryWay && tokens.extractedVillage
            ? `${primaryWay}, ${tokens.extractedVillage}, Cirebon`
            : '',
          primaryWay && tokens.cleanKec
            ? `${primaryWay}, ${tokens.cleanKec}, Cirebon`
            : '',
          primaryLandmark && tokens.extractedVillage
            ? `${primaryLandmark}, ${tokens.extractedVillage}, Cirebon`
            : '',
          primaryLandmark && tokens.cleanKec
            ? `${primaryLandmark}, ${tokens.cleanKec}, Cirebon`
            : '',
          primaryLandmark ? `${primaryLandmark}, Cirebon` : '',
          tokens.extractedVillage && tokens.cleanKec
            ? `${tokens.extractedVillage}, ${tokens.cleanKec}, Cirebon`
            : '',
          tokens.osmCleanAddress && tokens.cleanKec
            ? `${tokens.osmCleanAddress}, ${tokens.cleanKec}, Cirebon`
            : '',
          tokens.osmCleanAddress ? `${tokens.osmCleanAddress}, Cirebon` : '',
        ]
          .map((q) => q.trim())
          .filter((q) => q.length >= 3)
      )
    ).slice(0, 4);

    for (const pq of photonQueries) {
      const ph = await fetchClientPhoton(pq);
      for (const item of ph) {
        if (item.precision === 'kecamatan') kecamatanPool.push(item);
        else specificPool.push(item);
      }
      if (specificPool.filter((i) => scoreGeoResult(i, tokens) >= 145).length >= 2) break;
    }
  }

  if (specificPool.length > 0) {
    const ranked = [...specificPool].sort((a, b) => scoreGeoResult(b, tokens) - scoreGeoResult(a, tokens));
    return deduplicateGeoResults(ranked, 6);
  }

  for (const cand of kecCandidates) {
    const found = await fetchClientNominatim(cand, !isOutsideCirebon);
    kecamatanPool.push(...found);
  }

  if (kecamatanPool.length > 0) {
    const ranked = [...kecamatanPool].sort((a, b) => scoreGeoResult(b, tokens) - scoreGeoResult(a, tokens));
    return deduplicateGeoResults(ranked, 4);
  }

  return [];
}

/**
 * Searches matching real-world places/streets/villages from OSM (via backend proxy + client fallback)
 * before falling back to any kecamatan centroid.
 */
export async function searchLocationCandidates(params: {
  address?: string;
  kecamatan?: string;
  namaLembaga?: string;
}): Promise<GeocodePlaceResult[]> {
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
      if (data?.ok) {
        const list: GeocodePlaceResult[] = Array.isArray(data.results) && data.results.length > 0
          ? data.results
              .filter((r: any) => isValidLatLng(r?.lat, r?.lng))
              .map((r: any) => ({
                lat: Number(Number(r.lat).toFixed(6)),
                lng: Number(Number(r.lng).toFixed(6)),
                displayName: String(r.displayName || primaryAddress || effectiveKec || 'Cirebon'),
                shortName: r.shortName ? String(r.shortName) : undefined,
                precision: (['address', 'village', 'kecamatan', 'fallback'].includes(r.precision)
                  ? r.precision
                  : 'address') as GeocodePrecision,
                queryUsed: r.queryUsed ? String(r.queryUsed) : undefined,
                source: r.source,
              }))
          : isValidLatLng(data.lat, data.lng)
            ? [
                {
                  lat: Number(Number(data.lat).toFixed(6)),
                  lng: Number(Number(data.lng).toFixed(6)),
                  displayName: String(data.displayName || primaryAddress || effectiveKec || 'Cirebon'),
                  shortName: data.shortName ? String(data.shortName) : undefined,
                  precision: (['address', 'village', 'kecamatan', 'fallback'].includes(data.precision)
                    ? data.precision
                    : 'address') as GeocodePrecision,
                  source: data.source,
                },
              ]
            : [];

        if (list.length > 0) {
          return list;
        }
      }
    }
  } catch {
    // Fall through to direct OSM browser fallback
  }

  return searchDirectOsmFallback({
    address: primaryAddress,
    kecamatan: effectiveKec,
    namaLembaga: params.namaLembaga,
  });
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

  const candidates = await searchLocationCandidates({
    address: primaryAddress,
    kecamatan: effectiveKec,
    namaLembaga: params.namaLembaga,
  });

  if (candidates.length > 0) {
    const best = candidates[0];
    return {
      lat: Number(Number(best.lat).toFixed(6)),
      lng: Number(Number(best.lng).toFixed(6)),
      displayName: best.displayName || primaryAddress || effectiveKec || 'Kabupaten Cirebon',
      shortName: best.shortName,
      precision: best.precision,
      matchedKecamatan: effectiveKec,
      results: candidates,
    };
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
    results: [],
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
    // Try direct Nominatim reverse below
  }

  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: 'jsonv2',
      'accept-language': 'id,en',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`);
    if (res.ok) {
      const data: any = await res.json();
      if (data?.display_name) {
        return String(data.display_name);
      }
    }
  } catch {
    // ignore
  }
  return null;
}
