export type GeocodePrecision = 'address' | 'village' | 'kecamatan' | 'fallback';

export interface GeocodeQueryInput {
  address?: string;
  kecamatan?: string;
  namaLembaga?: string;
}

export interface GeocodeCandidateQuery {
  query: string;
  precision: 'address' | 'village' | 'kecamatan';
}

export interface GeocodePlaceResult {
  lat: number;
  lng: number;
  displayName: string;
  shortName?: string;
  precision: GeocodePrecision;
  queryUsed?: string;
  source?: 'nominatim' | 'photon' | 'preset' | 'kecamatan';
}

const ADMIN_NOISE_TOKEN_RE = /^(?:rt|rw|no|blok|dusun|dsn|gang|gg|km|kode\s*pos)\b/i;

export function stripAdministrativeNoise(input: string): string {
  return input
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bRT\.?\s*\d+\s*\/?\s*RW\.?\s*\d+\b/gi, ' ')
    .replace(/\bRT\.?\s*\d+\b/gi, ' ')
    .replace(/\bRW\.?\s*\d+\b/gi, ' ')
    .replace(/\bNo\.?\s*\d+[A-Za-z0-9/-]*\b/gi, ' ')
    .replace(/\b\d{5}\b/g, ' ')
    .replace(/\b(Desa|Ds\.?|Kelurahan|Kel\.?|Dusun|Dsn\.?|Blok|Kecamatan|Kec\.?)\b/gi, ' ')
    .replace(/\bJln?\.?\b/gi, 'Jalan')
    .replace(/\bKab\.?\b/gi, 'Kabupaten')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

export function extractGeocodeTokens(input: GeocodeQueryInput) {
  const rawAddressFull = String(input.address || '').trim();
  const rawAddress = rawAddressFull.split(/[·|\n]/)[0].trim();
  const rawKecamatan = String(input.kecamatan || '').trim();
  const rawNamaLembaga = String(input.namaLembaga || '').trim();

  const parenLandmarks: string[] = [];
  for (const m of rawAddress.matchAll(/\(([^)]+)\)/g)) {
    const cleanedLandmark = m[1]
      .replace(
        /\b(depan|samping|sebelah|dekat|belakang|seberang|komplek|area|timur|barat|utara|selatan|pojok|pertigaan|perempatan)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanedLandmark.length >= 4 && !/^\d+$/.test(cleanedLandmark)) {
      parenLandmarks.push(cleanedLandmark);
    }
  }

  const villageMatch = rawAddress.match(
    /\b(?:Desa|Ds\.?|Kelurahan|Kel\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$)/i
  );
  const extractedVillage = villageMatch
    ? villageMatch[1].replace(/\b(Kec|Kecamatan|Kab|Kabupaten)\b.*$/i, '').trim()
    : '';

  const kecMatch = rawAddress.match(
    /\b(?:Kecamatan|Kec\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$)/i
  );
  const cleanKec = (rawKecamatan || (kecMatch ? kecMatch[1] : ''))
    .replace(/\b(Kecamatan|Kec\.?)\b/gi, '')
    .trim();

  const streetMatch = rawAddress.match(
    /\b(?:Jalan|Jln?\.?)\s+([^,(]+?)(?=\s*(?:\(|,|\bNo\.?\b|$))/i
  );
  const streetOnly = streetMatch ? `Jalan ${streetMatch[1].trim()}` : '';

  const osmCleanAddress = stripAdministrativeNoise(rawAddress)
    .replace(/,\s*,+/g, ', ')
    .trim();

  return {
    rawAddress,
    rawKecamatan,
    rawNamaLembaga,
    parenLandmarks,
    extractedVillage,
    cleanKec,
    streetOnly,
    osmCleanAddress,
  };
}

/**
 * Builds an ordered list of geocoding candidate queries from most specific
 * (exact POI/street/address) down to village, keeping kecamatan centroid strictly last.
 */
export function buildGeocodeCandidates(input: GeocodeQueryInput): GeocodeCandidateQuery[] {
  const {
    rawAddress,
    rawNamaLembaga,
    parenLandmarks,
    extractedVillage,
    cleanKec,
    streetOnly,
    osmCleanAddress,
  } = extractGeocodeTokens(input);

  const candidates: GeocodeCandidateQuery[] = [];
  const hasExplicitCityOrProvince =
    /\b(cirebon|kota cirebon|kabupaten cirebon|indramayu|majalengka|kuningan|bandung|jakarta|jawa barat|indonesia)\b/i.test(
      rawAddress
    );

  const regionSuffix = cleanKec
    ? `${extractedVillage && !cleanKec.toLowerCase().includes(extractedVillage.toLowerCase()) ? `${extractedVillage}, ` : ''}${cleanKec}, Kabupaten Cirebon, Jawa Barat, Indonesia`
    : `${extractedVillage ? `${extractedVillage}, ` : ''}Kabupaten Cirebon, Jawa Barat, Indonesia`;

  // 1. Exact cleaned address with original regional context (or Cirebon context if unspecified)
  if (osmCleanAddress) {
    if (hasExplicitCityOrProvince) {
      candidates.push({
        query: /indonesia/i.test(osmCleanAddress) ? osmCleanAddress : `${osmCleanAddress}, Indonesia`,
        precision: 'address',
      });
    } else if (cleanKec) {
      candidates.push({
        query: `${osmCleanAddress}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
        precision: 'address',
      });
      candidates.push({
        query: `${osmCleanAddress}, Cirebon, Indonesia`,
        precision: 'address',
      });
    } else {
      // Free-form place/street search (e.g. "MAN 1 Cirebon", "Jl. Tuparev", "Alun-alun Kejaksan")
      candidates.push({
        query: `${osmCleanAddress}, Cirebon, Indonesia`,
        precision: 'address',
      });
      candidates.push({
        query: `${osmCleanAddress}, Jawa Barat, Indonesia`,
        precision: 'address',
      });
      candidates.push({
        query: osmCleanAddress,
        precision: 'address',
      });
    }
  }

  // 2. Raw query directly when it contains landmarks/names stripped by cleanAddress
  const rawCompact = rawAddress.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (rawCompact && rawCompact.toLowerCase() !== osmCleanAddress.toLowerCase()) {
    candidates.push({
      query: hasExplicitCityOrProvince ? rawCompact : `${rawCompact}, Cirebon, Indonesia`,
      precision: 'address',
    });
  }

  // 3. Street + Village + Kecamatan (without RT/RW/Blok/No)
  if (streetOnly) {
    if (extractedVillage || cleanKec) {
      candidates.push({
        query: `${streetOnly}, ${regionSuffix}`,
        precision: 'address',
      });
    }
    candidates.push({
      query: `${streetOnly}${cleanKec ? `, ${cleanKec}` : ''}, Cirebon, Indonesia`,
      precision: 'address',
    });
  }

  // 4. Parenthetical landmarks (e.g. "MAN 1 Cirebon")
  for (const lm of parenLandmarks) {
    if (extractedVillage) {
      candidates.push({
        query: `${lm}, ${extractedVillage}, Cirebon, Indonesia`,
        precision: 'address',
      });
    }
    if (cleanKec) {
      candidates.push({
        query: `${lm}, ${cleanKec}, Cirebon, Indonesia`,
        precision: 'address',
      });
    }
    candidates.push({
      query: `${lm}, Cirebon, Indonesia`,
      precision: 'address',
    });
  }

  // 5. Institution / venue name
  if (rawNamaLembaga) {
    const cleanSchool = rawNamaLembaga
      .replace(
        /\b(PK|PR|PAC|PC|IPNU|IPPNU|PIMPINAN KOMISARIAT|PIMPINAN RANTING|PIMPINAN ANAK CABANG|PIMPINAN CABANG|KABUPATEN|KAB\.?|CIREBON)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanSchool.length >= 4 && (!cleanKec || cleanSchool.toLowerCase() !== cleanKec.toLowerCase())) {
      candidates.push({
        query: `${cleanSchool}${extractedVillage ? `, ${extractedVillage}` : ''}${cleanKec ? `, ${cleanKec}` : ''}, Cirebon, Indonesia`,
        precision: 'address',
      });
    }
  }

  // 6. Comma-segment breakdown (catches Desa/Kelurahan/Dusun/POI written WITHOUT "Desa" prefix)
  const rawSegments = rawAddress
    .split(',')
    .map((s) => stripAdministrativeNoise(s))
    .filter(
      (s) =>
        s.length >= 3 &&
        !ADMIN_NOISE_TOKEN_RE.test(s) &&
        !/^(kabupaten\s*cirebon|kota\s*cirebon|cirebon|jawa\s*barat|indonesia)$/i.test(s) &&
        (!cleanKec || s.toLowerCase() !== cleanKec.toLowerCase())
    );

  for (const seg of rawSegments) {
    const looksLikeStreetOrPoi = /\b(jalan|masjid|mushola|pondok|pesantren|ponpes|sekolah|sman|smkn|man|mts|smp|gedung|kantor|balai|pasar|stasiun|alun|rsud|klinik|kampus|uin|iain|hotel|gor|stadion)\b/i.test(
      seg
    );
    const segPrecision: 'address' | 'village' = looksLikeStreetOrPoi ? 'address' : 'village';
    if (cleanKec) {
      candidates.push({
        query: `${seg}, ${cleanKec}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
        precision: segPrecision,
      });
    }
    candidates.push({
      query: `${seg}, Cirebon, Jawa Barat, Indonesia`,
      precision: segPrecision,
    });
  }

  // 7. Explicit Village / Kelurahan fallback
  if (extractedVillage) {
    candidates.push({
      query: `${extractedVillage}${cleanKec ? `, ${cleanKec}` : ''}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
      precision: 'village',
    });
    candidates.push({
      query: `${extractedVillage}, Cirebon, Indonesia`,
      precision: 'village',
    });
  }

  // 8. Strictly last resort: Kecamatan centroid
  if (cleanKec) {
    candidates.push({
      query: `${cleanKec}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
      precision: 'kecamatan',
    });
  }

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = c.query.toLowerCase().trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Classifies a Nominatim search result so administrative district/subdistrict boundaries
 * are never misrepresented as exact street/building coordinates.
 */
export function classifyNominatimResultPrecision(
  item: any,
  candidatePrecision: 'address' | 'village' | 'kecamatan'
): GeocodePrecision {
  const addresstype = String(item?.addresstype || '').toLowerCase();
  const osmClass = String(item?.class || item?.category || '').toLowerCase();
  const osmType = String(item?.type || '').toLowerCase();

  if (
    ['subdistrict', 'district', 'county', 'municipality', 'state', 'country', 'region'].includes(
      addresstype
    ) ||
    (osmClass === 'boundary' &&
      osmType === 'administrative' &&
      !['village', 'suburb', 'quarter', 'neighbourhood', 'hamlet'].includes(addresstype))
  ) {
    return 'kecamatan';
  }

  if (['village', 'suburb', 'quarter', 'town', 'city'].includes(addresstype)) {
    return candidatePrecision === 'kecamatan' ? 'kecamatan' : 'village';
  }

  if (candidatePrecision === 'kecamatan') return 'kecamatan';
  if (candidatePrecision === 'village') return 'village';
  return 'address';
}

export function formatPhotonDisplayName(props: any): string {
  if (!props || typeof props !== 'object') return '';
  const parts = [
    props.name,
    props.street ? (props.housenumber ? `${props.street} No. ${props.housenumber}` : props.street) : '',
    props.locality || props.district || '',
    props.city || props.county || '',
    props.state || '',
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  // Deduplicate adjacent identical strings
  return parts.filter((part, idx) => idx === 0 || part.toLowerCase() !== parts[idx - 1].toLowerCase()).join(', ');
}

export function classifyPhotonPrecision(props: any): GeocodePrecision {
  const osmValue = String(props?.osm_value || '').toLowerCase();
  const type = String(props?.type || '').toLowerCase();
  if (['district', 'county', 'state', 'country'].includes(type) || osmValue === 'administrative') {
    return 'kecamatan';
  }
  if (['village', 'suburb', 'locality', 'city'].includes(osmValue) || type === 'city' || type === 'locality') {
    return 'village';
  }
  return 'address';
}

export function isMatchingGeoCandidate(
  r: { lat: number; lng: number; displayName: string },
  context: {
    rawAddress: string;
    cleanKec: string;
    extractedVillage: string;
  }
): boolean {
  if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return false;

  const mentionsExplicitNonCirebonCity =
    /\b(kota\s*cirebon|kesambi|harjamukti|kejaksan|lemahwungkuk|pekali?pan|indramayu|majalengka|kuningan|bandung|jakarta|bekasi|bogor|semarang|surabaya|yogyakarta|tegal|brebes)\b/i.test(
      context.rawAddress
    );
  const expectsKabupatenCirebon =
    !mentionsExplicitNonCirebonCity &&
    (/kab\.?\s*cirebon|kabupaten\s*cirebon/i.test(context.rawAddress) || Boolean(context.cleanKec));

  // If query is Cirebon-scoped, stay within Ciayumajakuning; otherwise allow anywhere in Indonesia
  if (expectsKabupatenCirebon || /cirebon/i.test(context.rawAddress)) {
    if (r.lat < -7.35 || r.lat > -6.15 || r.lng < 107.75 || r.lng > 109.25) return false;
  } else {
    if (r.lat < -11.2 || r.lat > 6.2 || r.lng < 94.8 || r.lng > 141.2) return false;
  }

  const disp = r.displayName.toLowerCase();
  const villageLower = context.extractedVillage.toLowerCase();
  const kecLower = context.cleanKec.toLowerCase();

  // Guard against Kota Cirebon street collisions only when Kabupaten Cirebon kecamatan/village was requested
  if (expectsKabupatenCirebon && disp.includes('kota cirebon') && !disp.includes('kabupaten cirebon')) {
    const matchesVillage = villageLower && disp.includes(villageLower);
    const matchesKec = kecLower && disp.includes(kecLower);
    if (!matchesVillage && !matchesKec) {
      return false;
    }
  }
  return true;
}

export function scoreGeoResult(
  item: GeocodePlaceResult,
  context: { rawAddress: string; cleanKec: string; extractedVillage: string; cleanSchool?: string }
): number {
  let score = 0;
  if (item.precision === 'address') score += 100;
  else if (item.precision === 'village') score += 60;
  else if (item.precision === 'kecamatan') score += 10;

  const disp = item.displayName.toLowerCase();
  const words = context.rawAddress
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['jalan', 'desa', 'kec', 'kecamatan', 'kab', 'kabupaten', 'jawa', 'barat', 'indonesia'].includes(w));

  for (const w of words) {
    if (disp.includes(w)) score += 12;
  }
  if (context.extractedVillage && disp.includes(context.extractedVillage.toLowerCase())) {
    score += 25;
  }
  if (context.cleanKec && disp.includes(context.cleanKec.toLowerCase())) {
    score += 18;
  }
  if (disp.includes('cirebon')) {
    score += 10;
  }
  return score;
}

export function deduplicateGeoResults(items: GeocodePlaceResult[], limit = 6): GeocodePlaceResult[] {
  const out: GeocodePlaceResult[] = [];
  for (const item of items) {
    const duplicate = out.some(
      (existing) =>
        Math.abs(existing.lat - item.lat) < 0.00035 && Math.abs(existing.lng - item.lng) < 0.00035
    );
    if (!duplicate) {
      out.push(item);
    }
    if (out.length >= limit) break;
  }
  return out;
}
