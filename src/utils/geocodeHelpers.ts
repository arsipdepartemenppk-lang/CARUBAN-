import { DESA_PER_KECAMATAN, KECAMATAN_CIREBON } from '../data/cirebonWilayahData';

export type GeocodePrecision = 'address' | 'village' | 'kecamatan' | 'fallback';

export interface GeocodeQueryInput {
  address?: string;
  kecamatan?: string;
  namaLembaga?: string;
}

export interface GeocodeCandidateQuery {
  query: string;
  precision: 'address' | 'village' | 'kecamatan';
  structured?: {
    street?: string;
    city?: string;
    county?: string;
    state?: string;
  };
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

const KECAMATAN_DISPLAY_LABELS: Array<{ key: string; label: string; lower: string }> =
  KECAMATAN_CIREBON.map((k) => {
    const spaced =
      k === 'ARJAWINANGUN' ? 'Arjawinangun' :
      k === 'ASTANAJAPURA' ? 'Astanajapura' :
      k === 'GUNUNGJATI' ? 'Gunung Jati' :
      k === 'KARANGSEMBUNG' ? 'Karangsembung' :
      k === 'KARANGWARENG' ? 'Karangwareng' :
      k === 'LEMAHABANG' ? 'Lemahabang' :
      k === 'SUSUKANLEBAK' ? 'Susukan Lebak' :
      k === 'TENGAHTANI' ? 'Tengah Tani' :
      k.charAt(0) + k.slice(1).toLowerCase();
    return { key: k, label: spaced, lower: spaced.toLowerCase() };
  });

const VILLAGE_LOOKUP_LIST: Array<{ desa: string; desaLower: string; kecKey: string; kecLabel: string }> = (() => {
  const list: Array<{ desa: string; desaLower: string; kecKey: string; kecLabel: string }> = [];
  for (const [kecKey, desas] of Object.entries(DESA_PER_KECAMATAN)) {
    const kecMeta = KECAMATAN_DISPLAY_LABELS.find((k) => k.key === kecKey);
    const kecLabel = kecMeta ? kecMeta.label : kecKey.charAt(0) + kecKey.slice(1).toLowerCase();
    for (const desa of desas) {
      list.push({
        desa,
        desaLower: desa.toLowerCase(),
        kecKey,
        kecLabel,
      });
    }
  }
  // Longest village names first to avoid substring collisions (e.g. "Tegalgubug Lor" before "Tegalgubug")
  return list.sort((a, b) => b.desaLower.length - a.desaLower.length);
})();

function findKnownVillageInText(
  rawText: string,
  preferredKec?: string
): { desa: string; kecamatan: string } | null {
  const normalized = rawText
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;

  const prefKey = (preferredKec || '').toUpperCase().replace(/[^A-Z]/g, '');

  const matches: Array<{ desa: string; kecamatan: string; isPreferredKec: boolean; len: number }> = [];
  for (const entry of VILLAGE_LOOKUP_LIST) {
    // Avoid matching generic names identical to kecamatan unless prefixed with Desa/Kel or another word
    const escaped = entry.desaLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(normalized)) {
      const sameAsKec = entry.desaLower === entry.kecLabel.toLowerCase();
      const hasExplicitVillagePrefix = new RegExp(`\\b(?:desa|ds|kel|kelurahan)\\.?\\s+${escaped}\\b`, 'i').test(
        normalized
      );
      if (sameAsKec && !hasExplicitVillagePrefix && !prefKey) continue;
      matches.push({
        desa: entry.desa,
        kecamatan: entry.kecLabel,
        isPreferredKec: Boolean(prefKey && entry.kecKey === prefKey),
        len: entry.desaLower.length,
      });
    }
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    if (a.isPreferredKec !== b.isPreferredKec) return a.isPreferredKec ? -1 : 1;
    return b.len - a.len;
  });
  return { desa: matches[0].desa, kecamatan: matches[0].kecamatan };
}

function findKnownKecamatanInText(rawText: string): string {
  const normalized = rawText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const sorted = [...KECAMATAN_DISPLAY_LABELS].sort((a, b) => b.lower.length - a.lower.length);
  for (const entry of sorted) {
    const compact = entry.key.toLowerCase();
    const reSpaced = new RegExp(`\\b${entry.lower}\\b`, 'i');
    const reCompact = new RegExp(`\\b${compact}\\b`, 'i');
    if (reSpaced.test(normalized) || reCompact.test(normalized)) {
      return entry.label;
    }
  }
  return '';
}

export function stripAdministrativeNoise(input: string): string {
  return input
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bRT\.?\s*\d+\s*\/?\s*RW\.?\s*\d+\b/gi, ' ')
    .replace(/\bRT\.?\s*\d+\b/gi, ' ')
    .replace(/\bRW\.?\s*\d+\b/gi, ' ')
    .replace(/\bNo\.?\s*\d+[A-Za-z0-9/-]*\b/gi, ' ')
    .replace(/\b\d{5}\b/g, ' ')
    .replace(
      /\bBlok\s+(?:Manis|Pahing|Pon|Wage|Kliwon|Kamis|Jumat|Sabtu|Minggu|Ahad|Timur|Barat|Utara|Selatan|Tengah|Krajan|[IVX]+|\d+)\b/gi,
      ' '
    )
    .replace(/\b(?:Dusun|Dsn\.?)\s+(?:[IVX]+|\d+|Krajan|Manis|Pahing|Pon|Wage|Kliwon|[A-Za-z0-9]+)\b/gi, ' ')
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

  const kecMatch = rawAddress.match(
    /\b(?:Kecamatan|Kec\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$|\bKab\b|\bKabupaten\b|\bKota\b)/i
  );
  const explicitOrDetectedKec = (
    rawKecamatan ||
    (kecMatch ? kecMatch[1] : '') ||
    findKnownKecamatanInText(rawAddress)
  )
    .replace(/\b(Kecamatan|Kec\.?)\b/gi, '')
    .trim();

  const villageMatch = rawAddress.match(
    /\b(?:Desa|Ds\.?|Kelurahan|Kel\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$|\bKec\b|\bKecamatan\b|\bKab\b|\bKabupaten\b)/i
  );
  const matchedKnownVillage = findKnownVillageInText(rawAddress, explicitOrDetectedKec);

  const extractedVillage = (
    (villageMatch
      ? villageMatch[1].replace(/\b(Kec|Kecamatan|Kab|Kabupaten)\b.*$/i, '').trim()
      : '') ||
    matchedKnownVillage?.desa ||
    ''
  ).trim();

  const cleanKec = explicitOrDetectedKec || matchedKnownVillage?.kecamatan || '';

  const streetMatch = rawAddress.match(
    /\b(?:Jalan|Jln?\.?)\s+([^,(]+?)(?=\s*(?:\(|,|\bNo\.?\b|\bRT\b|\bRW\b|\bDesa\b|\bDs\b|\bKel\b|\bKec\b|$))/i
  );
  const streetOnly = streetMatch ? `Jalan ${streetMatch[1].trim()}` : '';

  const perumMatch = rawAddress.match(
    /\b(?:Perumahan|Perum\.?|Komplek|Kp\.?|Kampung)\s+([^,(]+?)(?=\s*(?:\(|,|\bBlok\b|\bRT\b|\bNo\.?\b|\bDesa\b|\bKec\b|$))/i
  );
  const perumahanOnly = perumMatch ? perumMatch[0].trim() : '';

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
    perumahanOnly,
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
    perumahanOnly,
    osmCleanAddress,
  } = extractGeocodeTokens(input);

  const candidates: GeocodeCandidateQuery[] = [];
  const isExplicitKotaCirebon = /\bkota\s+cirebon\b/i.test(rawAddress);
  const hasExplicitCityOrProvince =
    /\b(cirebon|kota cirebon|kabupaten cirebon|indramayu|majalengka|kuningan|bandung|jakarta|jawa barat|indonesia)\b/i.test(
      rawAddress
    );

  const cityDistrictLabel = isExplicitKotaCirebon ? 'Kota Cirebon' : 'Kabupaten Cirebon';
  const regionSuffix = cleanKec
    ? `${extractedVillage && !cleanKec.toLowerCase().includes(extractedVillage.toLowerCase()) ? `${extractedVillage}, ` : ''}${cleanKec}, ${cityDistrictLabel}, Jawa Barat, Indonesia`
    : `${extractedVillage ? `${extractedVillage}, ` : ''}${cityDistrictLabel}, Jawa Barat, Indonesia`;

  // 0. When user explicitly provides a full external/Kota Cirebon address, prioritize cleaned full address first
  if (hasExplicitCityOrProvince && osmCleanAddress && streetOnly) {
    candidates.push({
      query: /indonesia/i.test(osmCleanAddress) ? osmCleanAddress : `${osmCleanAddress}, Indonesia`,
      precision: 'address',
      structured: {
        street: streetOnly,
        city: isExplicitKotaCirebon ? 'Kota Cirebon' : extractedVillage || cleanKec || 'Cirebon',
        county: isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon',
        state: 'Jawa Barat',
      },
    });
  }

  // 1. Specific street / perumahan with village + kecamatan + structured query
  if (streetOnly) {
    if (extractedVillage || cleanKec || isExplicitKotaCirebon) {
      candidates.push({
        query: `${streetOnly}, ${regionSuffix}`,
        precision: 'address',
        structured: {
          street: streetOnly,
          city: isExplicitKotaCirebon ? 'Kota Cirebon' : extractedVillage || cleanKec,
          county: isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon',
          state: 'Jawa Barat',
        },
      });
    }
    candidates.push({
      query: `${streetOnly}${cleanKec ? `, ${cleanKec}` : ''}, ${isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon'}, Jawa Barat, Indonesia`,
      precision: 'address',
      structured: {
        street: streetOnly,
        city: isExplicitKotaCirebon ? 'Kota Cirebon' : cleanKec || undefined,
        county: isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon',
        state: 'Jawa Barat',
      },
    });
  }

  if (perumahanOnly) {
    candidates.push({
      query: `${perumahanOnly}${extractedVillage ? `, ${extractedVillage}` : ''}${cleanKec ? `, ${cleanKec}` : ''}, Kabupaten Cirebon, Indonesia`,
      precision: 'address',
    });
  }

  // 2. Exact cleaned address (without RT/RW/Blok noise)
  if (osmCleanAddress) {
    if (hasExplicitCityOrProvince) {
      candidates.push({
        query: /indonesia/i.test(osmCleanAddress) ? osmCleanAddress : `${osmCleanAddress}, Indonesia`,
        precision: 'address',
      });
    } else if (cleanKec || extractedVillage) {
      candidates.push({
        query: `${osmCleanAddress}${extractedVillage && !osmCleanAddress.toLowerCase().includes(extractedVillage.toLowerCase()) ? `, ${extractedVillage}` : ''}${cleanKec && !osmCleanAddress.toLowerCase().includes(cleanKec.toLowerCase()) ? `, ${cleanKec}` : ''}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
        precision: 'address',
      });
      candidates.push({
        query: `${osmCleanAddress}, Cirebon, Indonesia`,
        precision: 'address',
      });
    } else {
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

  // 3. Raw query directly when it contains landmarks/names stripped by cleanAddress
  const rawCompact = rawAddress.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (rawCompact && rawCompact.toLowerCase() !== osmCleanAddress.toLowerCase()) {
    candidates.push({
      query: hasExplicitCityOrProvince ? rawCompact : `${rawCompact}, Cirebon, Indonesia`,
      precision: 'address',
    });
  }

  // 4. Parenthetical landmarks (e.g. "MAN 1 Cirebon", "Masjid Agung")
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

  // 6. Comma-segment breakdown (catches Desa/Kelurahan/POI)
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
    const looksLikeStreetOrPoi = /\b(jalan|masjid|mushola|pondok|pesantren|ponpes|sekolah|sman|smkn|man|mts|smp|gedung|kantor|balai|pasar|stasiun|alun|rsud|klinik|kampus|uin|iain|hotel|gor|stadion|perum|perumahan)\b/i.test(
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

  // 7. Explicit Village / Kelurahan match (anchored by Kecamatan to prevent cross-district collisions)
  if (extractedVillage) {
    candidates.push({
      query: `${extractedVillage}${cleanKec ? `, ${cleanKec}` : ''}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
      precision: 'village',
    });
    candidates.push({
      query: `Desa ${extractedVillage}${cleanKec ? `, Kecamatan ${cleanKec}` : ''}, Cirebon, Indonesia`,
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
    const key = `${c.structured ? 'S:' : ''}${c.query.toLowerCase().trim()}`;
    if (!c.query.trim() || seen.has(key)) return false;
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
  return parts.filter((part, idx) => idx === 0 || part.toLowerCase() !== parts[idx - 1].toLowerCase()).join(', ');
}

export function formatNominatimDisplayName(item: any): string {
  const addr = item?.address;
  if (!addr || typeof addr !== 'object') return String(item?.display_name || '');
  const primaryName =
    item?.name && item.name !== addr.road && item.name !== addr.village
      ? String(item.name).trim()
      : '';
  const road = addr.road || addr.pedestrian || addr.residential || addr.footway || '';
  const village = addr.village || addr.suburb || addr.quarter || addr.hamlet || '';
  const kec = addr.city_district || addr.subdistrict || addr.town || '';
  const cityOrCounty = addr.county || addr.city || addr.municipality || '';
  const state = addr.state || '';

  const parts = [
    primaryName,
    road,
    village,
    kec && !village.toLowerCase().includes(kec.toLowerCase()) ? `Kec. ${kec}` : '',
    cityOrCounty,
    state,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  const deduped = parts.filter((p, idx) => idx === 0 || p.toLowerCase() !== parts[idx - 1].toLowerCase());
  return deduped.length >= 2 ? deduped.join(', ') : String(item?.display_name || '');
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

export function isExplicitNonCirebonQuery(rawAddress: string): boolean {
  return /\b(indramayu|majalengka|kuningan|bandung|jakarta|bekasi|bogor|depok|tangerang|semarang|surabaya|yogyakarta|tegal|brebes|subang|sumedang|garut|tasikmalaya|banjar|pangandaran|solo|surakarta|malang)\b/i.test(
    rawAddress
  );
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

  const nonCirebonCity = isExplicitNonCirebonQuery(context.rawAddress);
  const mentionsKotaCirebon = /\b(kota\s*cirebon|kesambi|harjamukti|kejaksan|lemahwungkuk|pekali?pan)\b/i.test(
    context.rawAddress
  );
  const expectsKabupatenCirebon =
    !nonCirebonCity &&
    !mentionsKotaCirebon &&
    (/kab\.?\s*cirebon|kabupaten\s*cirebon/i.test(context.rawAddress) || Boolean(context.cleanKec));

  // Strict Cirebon-ray box unless user specifically asked outside Ciayumajakuning
  if (expectsKabupatenCirebon || (!nonCirebonCity && /cirebon/i.test(context.rawAddress))) {
    if (r.lat < -7.02 || r.lat > -6.44 || r.lng < 108.18 || r.lng > 108.95) return false;
  } else if (!nonCirebonCity) {
    // Default Ciayumajakuning box for unspecified local searches
    if (r.lat < -7.30 || r.lat > -6.20 || r.lng < 107.80 || r.lng > 109.20) return false;
  } else {
    if (r.lat < -11.2 || r.lat > 6.2 || r.lng < 94.8 || r.lng > 141.2) return false;
  }

  const disp = r.displayName.toLowerCase();
  const villageLower = context.extractedVillage.toLowerCase();
  const kecLower = context.cleanKec.toLowerCase();

  // Reject Kota Cirebon street hits when Kabupaten Cirebon kecamatan/desa was explicitly requested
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
  context: {
    rawAddress: string;
    cleanKec: string;
    extractedVillage: string;
    cleanSchool?: string;
    streetOnly?: string;
  }
): number {
  let score = 0;
  if (item.precision === 'address') score += 95;
  else if (item.precision === 'village') score += 70;
  else if (item.precision === 'kecamatan') score += 10;

  const disp = item.displayName.toLowerCase();
  const stopWords = new Set([
    'jalan', 'jln', 'desa', 'kel', 'kelurahan', 'kec', 'kecamatan', 'kab', 'kabupaten',
    'jawa', 'barat', 'indonesia', 'blok', 'dusun', 'dsn', 'manis', 'pahing', 'pon', 'wage', 'kliwon',
  ]);
  const words = context.rawAddress
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));

  let matchedWords = 0;
  for (const w of words) {
    if (disp.includes(w)) {
      score += 14;
      matchedWords += 1;
    }
  }

  // Require street tokens to boost real street match
  if (context.streetOnly) {
    const streetWords = context.streetOnly
      .toLowerCase()
      .replace(/^jalan\s+/i, '')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const streetMatched = streetWords.filter((w) => disp.includes(w)).length;
    if (streetMatched > 0) {
      score += streetMatched * 26;
    }
  }

  if (context.extractedVillage && disp.includes(context.extractedVillage.toLowerCase())) {
    score += 48;
  }

  const targetKecLower = context.cleanKec.toLowerCase();
  if (targetKecLower) {
    if (disp.includes(targetKecLower)) {
      score += 42;
    } else {
      // Penalize hits that clearly land in a DIFFERENT kecamatan of Cirebon!
      const hitKec = findKnownKecamatanInText(disp);
      if (hitKec && hitKec.toLowerCase() !== targetKecLower) {
        score -= 85;
      }
    }
  }

  if (disp.includes('kabupaten cirebon')) {
    score += 18;
  } else if (disp.includes('cirebon')) {
    score += 10;
  }

  if (words.length >= 2 && matchedWords === 0 && item.precision === 'address') {
    score -= 40;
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
