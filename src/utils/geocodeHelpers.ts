import { DESA_PER_KECAMATAN, KECAMATAN_CIREBON } from '../data/cirebonWilayahData';
import { KECAMATAN_COORDINATES } from '../data/cirebonCoordinates';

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

const ADMIN_NOISE_TOKEN_RE = /^(?:rt|rw|no|nomor|blok|dusun|dsn|gang|gg|km|kode\s*pos|patokan|rumah)\b/i;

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

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getKecamatanAnchorCoords(kecamatan?: string): { lat: number; lng: number } | null {
  if (!kecamatan || !kecamatan.trim()) return null;
  const key = kecamatan.toUpperCase().replace(/[^A-Z]/g, '');
  return KECAMATAN_COORDINATES[key] || null;
}

export function getDynamicCirebonViewbox(anchor?: { lat: number; lng: number } | null): {
  nominatimViewbox: string;
  photonBbox: string;
  biasLat: string;
  biasLon: string;
} {
  if (anchor) {
    const minLat = Math.max(-7.05, anchor.lat - 0.14);
    const maxLat = Math.min(-6.42, anchor.lat + 0.14);
    const minLng = Math.max(108.15, anchor.lng - 0.15);
    const maxLng = Math.min(108.97, anchor.lng + 0.15);
    return {
      nominatimViewbox: `${minLng.toFixed(4)},${minLat.toFixed(4)},${maxLng.toFixed(4)},${maxLat.toFixed(4)}`,
      photonBbox: `${minLng.toFixed(4)},${minLat.toFixed(4)},${maxLng.toFixed(4)},${maxLat.toFixed(4)}`,
      biasLat: String(anchor.lat),
      biasLon: String(anchor.lng),
    };
  }
  return {
    nominatimViewbox: '108.18,-7.02,108.95,-6.44',
    photonBbox: '108.18,-7.02,108.95,-6.44',
    biasLat: '-6.7372',
    biasLon: '108.5507',
  };
}

export function hasDetailedAddressTokens(text?: string): boolean {
  if (!text || !text.trim()) return false;
  return /\b(?:rt\.?\s*\d|rw\.?\s*\d|blok\b|no\.?\s*(?:rumah)?\s*\d|patokan\b|dusun\b|dsn\.?\b)/i.test(text);
}

function normalizeMultiLineAddress(raw: string): string {
  // Split metadata suffix separated by middot or pipe (e.g. "Alamat utama · Komplek PCNU ..."),
  // while preserving multi-line user address inputs by joining newlines with commas.
  const primarySegment = raw.split(/[·|]/)[0] || '';
  return primarySegment
    .replace(/\r?\n+/g, ', ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function cleanLandmarkPhrase(raw: string): string {
  return raw
    .replace(/\b(?:patokan|lokasi|ancer-ancer|ancer)\s*[:=\-]?\s*/gi, ' ')
    .replace(
      /\b(?:di\s+)?(?:depan|samping|sebelah|dekat|belakang|seberang|sebrang|arah|komplek|kompleks|area|timur|barat|utara|selatan|pojok|pertigaan|perempatan|sekitar|lingkungan|persis|tepat)\b/gi,
      ' '
    )
    .replace(/\b(?:desa|ds\.?|kelurahan|kel\.?|kecamatan|kec\.?|kabupaten|kab\.?|kota|jawa\s*barat|indonesia)\b.*$/i, '')
    .replace(/\b(?:rt|rw|blok|no\.?\s*rumah|nomor|no\.?)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s\-:]+|[,\s\-:]+$/g, '')
    .trim();
}

function extractLandmarksFromAddress(rawAddress: string): string[] {
  const found: string[] = [];
  const pushUnique = (candidate: string) => {
    const cleaned = cleanLandmarkPhrase(candidate);
    if (cleaned.length >= 4 && !/^\d+$/.test(cleaned)) {
      if (!found.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
        found.push(cleaned);
      }
    }
  };

  // 1. Parenthetical landmarks: "(Depan MAN 1 Cirebon)", "(patokan dekat Masjid)"
  for (const m of rawAddress.matchAll(/\(([^)]+)\)/g)) {
    pushUnique(m[1]);
  }

  // 2. Explicit "patokan ..." outside parentheses: "patokan depan Masjid Baiturrahman"
  for (const m of rawAddress.matchAll(/\b(?:patokan|ancer-ancer)\s*[:=\-]?\s*([^,|\n·;()]+)/gi)) {
    pushUnique(m[1]);
  }

  // 3. Relational landmark phrases preceded by delimiter/start: ", depan Balai Desa Sende"
  for (const m of rawAddress.matchAll(
    /(?:^|[,;\-])\s*(?:di\s+)?(?:depan|samping|sebelah|dekat|belakang|seberang|sebrang)\s+([^,|\n·;()]+)/gi
  )) {
    pushUnique(m[1]);
  }

  return found;
}

export function stripAdministrativeNoise(input: string): string {
  return input
    .replace(/\r?\n+/g, ', ')
    .replace(/\([^)]*\)/g, ' ')
    // Remove explicit "patokan ..." and relational landmark clauses so they are queried cleanly as POIs
    .replace(/\b(?:patokan|ancer-ancer)\s*[:=\-]?\s*[^,;]+/gi, ' ')
    .replace(/(?:^|,\s*)(?:di\s+)?(?:depan|samping|sebelah|dekat|belakang|seberang|sebrang)\s+[^,;]+/gi, ' ')
    // RT / RW variations: "RT 02 RW 01", "RT.002/RW.001", "RT/RW 02/05", "RT 02 / 05", "RT02 RW05"
    .replace(/\bRT\.?\s*\/?\s*RW\.?\s*[:.\-]?\s*\d{1,3}\s*[/\-]\s*\d{1,3}\b/gi, ' ')
    .replace(/\bRT\.?\s*[:.\-]?\s*\d{1,3}\s*[/\-.,]?\s*RW\.?\s*[:.\-]?\s*\d{1,3}\b/gi, ' ')
    .replace(/\bRT\.?\s*[:.\-]?\s*\d{1,3}\b/gi, ' ')
    .replace(/\bRW\.?\s*[:.\-]?\s*\d{1,3}\b/gi, ' ')
    .replace(/\b\d{2,3}\s*\/\s*\d{2,3}\b/g, ' ')
    // House numbers & kavling: "No. Rumah 14", "No. 14A", "Nomor 12", "Kav. A3"
    .replace(/\b(?:no\.?\s*rumah|nomor\s*rumah|no\.?\s*rmh|nomor|no|kav|kavling)\.?\s*[:.\-]?\s*[A-Za-z]?\d+[A-Za-z0-9/\-]*\b/gi, ' ')
    // Postal code
    .replace(/\b\d{5}\b/g, ' ')
    // Blok & Dusun: strip "Blok A2", "Blok 03", "Blok Pahing", "Blok Kebon", "Dusun Krajan", "Dusun II"
    .replace(/\bBlok\.?\s+[A-Za-z0-9]{1,4}\s*[/\-]\s*[A-Za-z0-9]+\b/gi, ' ')
    .replace(/\bBlok\.?\s+(?:[A-Z]?\d+[A-Za-z]?|[IVX]+|[A-Za-z]+)\b/gi, ' ')
    .replace(/\b(?:Dusun|Dsn)\.?\s+(?:[IVX]+|\d+|[A-Za-z]+)\b/gi, ' ')
    // Administrative prefix words that often return 0 results in OSM Nominatim
    .replace(/\b(?:Desa|Ds|Kelurahan|Kel|Dusun|Dsn|Blok|Kecamatan|Kec|Provinsi|Prov)\.?(?=\s|,|$)/gi, ' ')
    .replace(/\b(?:Jln|Jl)\.?(?=\s|,|$)/gi, 'Jalan')
    .replace(/\bGg\.?(?=\s|,|$)/gi, 'Gang')
    .replace(/\bKab\.?(?=\s|,|$)/gi, 'Kabupaten')
    .replace(/(?:\s*,\s*)+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s\-]+|[,\s\-]+$/g, '')
    .trim();
}

export function extractGeocodeTokens(input: GeocodeQueryInput) {
  const rawAddressFull = String(input.address || '').trim();
  const rawAddress = normalizeMultiLineAddress(rawAddressFull);
  const rawKecamatan = String(input.kecamatan || '').trim();
  const rawNamaLembaga = String(input.namaLembaga || '').trim();

  const landmarks = extractLandmarksFromAddress(rawAddress);
  const parenLandmarks = landmarks;

  const kecMatch = rawAddress.match(
    /\b(?:Kecamatan|Kec\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$|\(|\bKab\b|\bKabupaten\b|\bKota\b|\bPatokan\b|\bRT\b|\bRW\b|\bJawa\s*Barat\b)/i
  );
  const explicitOrDetectedKec = (
    rawKecamatan ||
    (kecMatch ? kecMatch[1] : '') ||
    findKnownKecamatanInText(rawAddress)
  )
    .replace(/\b(Kecamatan|Kec\.?)\b/gi, '')
    .trim();

  const villageMatch = rawAddress.match(
    /\b(?:Desa|Ds\.?|Kelurahan|Kel\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$|\(|\bRT\b|\bRW\b|\bBlok\b|\bDusun\b|\bDsn\b|\bNo\.?\b|\bNomor\b|\bPatokan\b|\bKec\b|\bKecamatan\b|\bKab\b|\bKabupaten\b|\bKota\b)/i
  );
  const matchedKnownVillage = findKnownVillageInText(rawAddress, explicitOrDetectedKec);

  const extractedVillage = (
    (villageMatch
      ? villageMatch[1].replace(/\b(Kec|Kecamatan|Kab|Kabupaten|Kota)\b.*$/i, '').trim()
      : '') ||
    matchedKnownVillage?.desa ||
    ''
  ).trim();

  const cleanKec = explicitOrDetectedKec || matchedKnownVillage?.kecamatan || '';
  const anchorCoords = getKecamatanAnchorCoords(cleanKec);

  // Stop street name cleanly BEFORE RT/RW/Blok/No/Desa/Kec/Patokan
  const streetMatch = rawAddress.match(
    /\b(?:Jalan|Jln?\.?)\s+([^,(;]+?)(?=\s*(?:\(|,|;|\bNo\.?\b|\bNomor\b|\bRT\b|\bRW\b|\bBlok\b|\bDusun\b|\bDsn\b|\bDesa\b|\bDs\b|\bKel\b|\bKec\b|\bKab\b|\bKota\b|\bPatokan\b|\bDepan\b|\bSebelah\b|\bSamping\b|\bDekat\b|\bBelakang\b|\bSeberang\b|$))/i
  );
  const streetOnly = streetMatch ? `Jalan ${streetMatch[1].trim()}` : '';

  const gangMatch = rawAddress.match(
    /\b(?:Gang|Gg\.?)\s+([^,(;]+?)(?=\s*(?:\(|,|;|\bNo\.?\b|\bNomor\b|\bRT\b|\bRW\b|\bBlok\b|\bDusun\b|\bDsn\b|\bDesa\b|\bDs\b|\bKel\b|\bKec\b|\bPatokan\b|$))/i
  );
  const gangOnly = gangMatch ? `Gang ${gangMatch[1].trim()}` : '';

  const perumMatch = rawAddress.match(
    /\b(?:Perumahan|Perum\.?|Komplek|Kompleks|Kp\.?|Kampung)\s+([^,(;]+?)(?=\s*(?:\(|,|;|\bBlok\b|\bRT\b|\bRW\b|\bNo\.?\b|\bNomor\b|\bDesa\b|\bDs\b|\bKel\b|\bKec\b|\bPatokan\b|$))/i
  );
  const perumahanOnly = perumMatch ? perumMatch[0].trim() : '';

  // Named Blok / Dusun (e.g. "Blok Pahing", "Dusun Krajan") — skip numeric/lot codes like "Blok 02", "Blok A2"
  const blokOrDusunMatch = rawAddress.match(
    /\b(?:Blok|Dusun|Dsn\.?)\s+([A-Za-z][A-Za-z'\-]+(?:\s+[A-Za-z][A-Za-z'\-]+)?)(?=\s*(?:\(|,|;|\bRT\b|\bRW\b|\bNo\.?\b|\bDesa\b|\bDs\b|\bKel\b|\bKec\b|\bPatokan\b|$))/i
  );
  const blokRawName = blokOrDusunMatch ? blokOrDusunMatch[1].trim() : '';
  const blokOrDusun =
    blokRawName && !/^(?:[A-Z]\d+|\d+|rt|rw|no|desa|kec)$/i.test(blokRawName) && blokRawName.length >= 3
      ? `${/\bdusun|dsn\b/i.test(blokOrDusunMatch![0]) ? 'Dusun' : 'Blok'} ${blokRawName}`
      : '';

  const osmCleanAddress = stripAdministrativeNoise(rawAddress)
    .replace(/,\s*,+/g, ', ')
    .trim();

  return {
    rawAddress,
    rawKecamatan,
    rawNamaLembaga,
    landmarks,
    parenLandmarks,
    extractedVillage,
    cleanKec,
    anchorCoords,
    streetOnly,
    gangOnly,
    perumahanOnly,
    blokOrDusun,
    osmCleanAddress,
  };
}

/**
 * Builds an ordered list of geocoding candidate queries from most specific
 * (exact street/POI/patokan/address) down to village, keeping kecamatan centroid strictly last.
 */
export function buildGeocodeCandidates(input: GeocodeQueryInput): GeocodeCandidateQuery[] {
  const {
    rawAddress,
    rawNamaLembaga,
    landmarks,
    extractedVillage,
    cleanKec,
    streetOnly,
    gangOnly,
    perumahanOnly,
    blokOrDusun,
    osmCleanAddress,
  } = extractGeocodeTokens(input);

  const candidates: GeocodeCandidateQuery[] = [];
  const isExplicitKotaCirebon = /\bkota\s+cirebon\b|\b(kesambi|harjamukti|kejaksan|lemahwungkuk|pekali?pan)\b/i.test(
    rawAddress
  );
  const hasExplicitCityOrProvince =
    /\b(cirebon|kota cirebon|kabupaten cirebon|indramayu|majalengka|kuningan|bandung|jakarta|jawa barat|indonesia)\b/i.test(
      rawAddress
    );

  const cityDistrictLabel = isExplicitKotaCirebon ? 'Kota Cirebon' : 'Kabupaten Cirebon';
  const regionSuffix = cleanKec
    ? `${extractedVillage && !cleanKec.toLowerCase().includes(extractedVillage.toLowerCase()) ? `${extractedVillage}, ` : ''}${cleanKec}, ${cityDistrictLabel}, Jawa Barat, Indonesia`
    : `${extractedVillage ? `${extractedVillage}, ` : ''}${cityDistrictLabel}, Jawa Barat, Indonesia`;

  // 0. Explicit external city / Kota Cirebon address
  if (hasExplicitCityOrProvince && osmCleanAddress && (streetOnly || gangOnly)) {
    candidates.push({
      query: /indonesia/i.test(osmCleanAddress) ? osmCleanAddress : `${osmCleanAddress}, Indonesia`,
      precision: 'address',
    });
  }

  // 1. Specific street / gang / perumahan with village + kecamatan (using free-text q for reliable OSM matching)
  const primaryWay = streetOnly || gangOnly;
  if (primaryWay) {
    if (extractedVillage) {
      candidates.push({
        query: `${primaryWay}, ${extractedVillage}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
        precision: 'address',
      });
    }
    if (cleanKec || isExplicitKotaCirebon) {
      candidates.push({
        query: `${primaryWay}${cleanKec ? `, ${cleanKec}` : ''}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
        precision: 'address',
      });
    }
    candidates.push({
      query: `${primaryWay}, ${isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon'}, Jawa Barat, Indonesia`,
      precision: 'address',
    });
  }

  if (perumahanOnly) {
    candidates.push({
      query: `${perumahanOnly}${extractedVillage ? `, ${extractedVillage}` : ''}${cleanKec ? `, ${cleanKec}` : ''}, ${cityDistrictLabel}, Indonesia`,
      precision: 'address',
    });
  }

  // 2. Landmarks / Patokan (very high real-world precision in Indonesian addresses when RT/RW/Blok/No aren't in OSM)
  for (const lm of landmarks) {
    if (extractedVillage) {
      candidates.push({
        query: `${lm}, ${extractedVillage}, ${cityDistrictLabel}, Indonesia`,
        precision: 'address',
      });
    }
    if (cleanKec) {
      candidates.push({
        query: `${lm}, ${cleanKec}, ${cityDistrictLabel}, Indonesia`,
        precision: 'address',
      });
    }
    candidates.push({
      query: `${lm}, ${isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon'}, Indonesia`,
      precision: 'address',
    });
  }

  // 3. Cleaned full address (RT/RW/No/Blok/Patokan/Admin prefixes removed)
  if (osmCleanAddress) {
    if (hasExplicitCityOrProvince) {
      candidates.push({
        query: /indonesia/i.test(osmCleanAddress) ? osmCleanAddress : `${osmCleanAddress}, Indonesia`,
        precision: 'address',
      });
    } else if (cleanKec || extractedVillage) {
      candidates.push({
        query: `${osmCleanAddress}${extractedVillage && !osmCleanAddress.toLowerCase().includes(extractedVillage.toLowerCase()) ? `, ${extractedVillage}` : ''}${cleanKec && !osmCleanAddress.toLowerCase().includes(cleanKec.toLowerCase()) ? `, ${cleanKec}` : ''}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
        precision: 'address',
      });
    } else {
      candidates.push({
        query: `${osmCleanAddress}, ${cityDistrictLabel}, Indonesia`,
        precision: 'address',
      });
      candidates.push({
        query: `${osmCleanAddress}, Jawa Barat, Indonesia`,
        precision: 'address',
      });
    }
  }

  // 4. Named Blok / Dusun (e.g. "Blok Pahing, Sende, Kabupaten Cirebon")
  if (blokOrDusun && extractedVillage) {
    candidates.push({
      query: `${blokOrDusun}, ${extractedVillage}, ${cityDistrictLabel}, Indonesia`,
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
        query: `${cleanSchool}${extractedVillage ? `, ${extractedVillage}` : ''}${cleanKec ? `, ${cleanKec}` : ''}, ${isExplicitKotaCirebon ? 'Kota Cirebon' : 'Cirebon'}, Indonesia`,
        precision: 'address',
      });
    }
  }

  // 6. Comma-segment breakdown (catches non-prefixed street/POI segments)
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
    const looksLikeStreetOrPoi = /\b(jalan|gang|masjid|mushola|pondok|pesantren|ponpes|sekolah|sman|smkn|man|mts|smp|sdn|sd|gedung|kantor|balai|pasar|stasiun|alun|rsud|klinik|puskesmas|kampus|uin|iain|hotel|gor|stadion|perum|perumahan|alfamart|indomaret|spbu)\b/i.test(
      seg
    );
    const segPrecision: 'address' | 'village' = looksLikeStreetOrPoi ? 'address' : 'village';
    if (cleanKec) {
      candidates.push({
        query: `${seg}, ${cleanKec}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
        precision: segPrecision,
      });
    }
    candidates.push({
      query: `${seg}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
      precision: segPrecision,
    });
  }

  // 7. Explicit Village / Kelurahan match WITHOUT "Desa" prefix first
  // (OSM Nominatim often indexes village nodes as "<Village>, Kabupaten Cirebon" without kecamatan in address!)
  if (extractedVillage) {
    candidates.push({
      query: `${extractedVillage}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
      precision: 'village',
    });
    if (cleanKec && cleanKec.toLowerCase() !== extractedVillage.toLowerCase()) {
      candidates.push({
        query: `${extractedVillage}, ${cleanKec}, ${cityDistrictLabel}, Jawa Barat, Indonesia`,
        precision: 'village',
      });
    }
  }

  // 8. Strictly last resort: Kecamatan centroid
  if (cleanKec) {
    candidates.push({
      query: `${cleanKec}, ${regionSuffix.includes(cleanKec) ? `${cityDistrictLabel}, Jawa Barat, Indonesia` : regionSuffix}`,
      precision: 'kecamatan',
    });
  }

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = `${c.precision}:${c.query.toLowerCase().trim()}`;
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
  const hamlet = addr.hamlet || addr.neighbourhood || addr.quarter || '';
  const village = addr.village || addr.suburb || '';
  const kec = addr.city_district || addr.subdistrict || addr.municipality || addr.town || '';
  const cityOrCounty = addr.county || addr.city || '';
  const state = addr.state || '';

  const parts = [
    primaryName,
    road,
    hamlet,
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

  // Strict Cirebon-raya bounding box unless user specifically asked outside Ciayumajakuning
  if (expectsKabupatenCirebon || (!nonCirebonCity && /cirebon/i.test(context.rawAddress))) {
    if (r.lat < -7.02 || r.lat > -6.44 || r.lng < 108.18 || r.lng > 108.95) return false;
  } else if (!nonCirebonCity) {
    if (r.lat < -7.25 || r.lat > -6.25 || r.lng < 107.88 || r.lng > 109.12) return false;
  } else {
    if (r.lat < -11.2 || r.lat > 6.2 || r.lng < 94.8 || r.lng > 141.2) return false;
  }

  const disp = r.displayName.toLowerCase();
  const villageLower = context.extractedVillage.toLowerCase();
  const kecLower = context.cleanKec.toLowerCase();
  const matchesVillage = Boolean(villageLower && disp.includes(villageLower));
  const matchesKec = Boolean(kecLower && disp.includes(kecLower));

  // Spatial anchor radius check when a Kabupaten Cirebon Kecamatan is known
  const anchor = !nonCirebonCity && !mentionsKotaCirebon ? getKecamatanAnchorCoords(context.cleanKec) : null;
  const distKm = anchor ? haversineDistanceKm(r.lat, r.lng, anchor.lat, anchor.lng) : null;

  if (distKm !== null) {
    // No village/landmark inside a Kabupaten Cirebon kecamatan can legitimately be > 17 km from its center
    if (distKm > 17 && !(matchesKec && disp.includes('kabupaten cirebon'))) {
      return false;
    }
    // Without explicit kecamatan/village match in display name, reject anything > 12 km from kecamatan center
    if (distKm > 12 && !matchesKec && !matchesVillage) {
      return false;
    }
    // Reject hits explicitly tagged in a different known Cirebon kecamatan if > 6.5 km away
    const hitKec = findKnownKecamatanInText(disp);
    if (hitKec && hitKec.toLowerCase() !== kecLower && distKm > 6.5 && !matchesVillage) {
      return false;
    }
  }

  // Reject Kota Cirebon or neighboring regency hits when Kabupaten Cirebon kecamatan/desa was requested
  if (
    expectsKabupatenCirebon &&
    (/\b(kota cirebon|indramayu|majalengka|kuningan|brebes|tegal)\b/i.test(disp) && !disp.includes('kabupaten cirebon'))
  ) {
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
    gangOnly?: string;
    landmarks?: string[];
    blokOrDusun?: string;
  }
): number {
  let score = 0;
  if (item.precision === 'address') score += 95;
  else if (item.precision === 'village') score += 72;
  else if (item.precision === 'kecamatan') score += 10;

  const disp = item.displayName.toLowerCase();
  const stopWords = new Set([
    'jalan', 'jln', 'gang', 'gg', 'desa', 'ds', 'kel', 'kelurahan', 'kec', 'kecamatan', 'kab', 'kabupaten',
    'jawa', 'barat', 'indonesia', 'blok', 'dusun', 'dsn', 'patokan', 'depan', 'sebelah', 'samping', 'dekat',
    'belakang', 'seberang', 'rumah', 'nomor', 'manis', 'pahing', 'pon', 'wage', 'kliwon',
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

  // Track specific non-region address tokens (street, gang, landmark, blok, school, village)
  let matchedSpecificSignals = 0;

  const wayText = context.streetOnly || context.gangOnly;
  if (wayText) {
    const streetWords = wayText
      .toLowerCase()
      .replace(/^(?:jalan|gang)\s+/i, '')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const streetMatched = streetWords.filter((w) => disp.includes(w)).length;
    if (streetMatched > 0) {
      score += streetMatched * 28;
      matchedSpecificSignals += streetMatched;
    }
  }

  if (context.landmarks && context.landmarks.length > 0) {
    for (const lm of context.landmarks) {
      const lmLower = lm.toLowerCase();
      if (disp.includes(lmLower)) {
        score += 55;
        matchedSpecificSignals += 2;
      } else {
        const lmWords = lmLower.split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w));
        const lmMatched = lmWords.filter((w) => disp.includes(w)).length;
        if (lmMatched > 0) {
          score += lmMatched * 24;
          matchedSpecificSignals += lmMatched;
        }
      }
    }
  }

  if (context.blokOrDusun) {
    const blokName = context.blokOrDusun.replace(/^(?:blok|dusun)\s+/i, '').toLowerCase();
    if (blokName && disp.includes(blokName)) {
      score += 24;
      matchedSpecificSignals += 1;
    }
  }

  if (context.extractedVillage && disp.includes(context.extractedVillage.toLowerCase())) {
    score += 52;
    matchedSpecificSignals += 1;
  }

  const targetKecLower = context.cleanKec.toLowerCase();
  if (targetKecLower) {
    if (disp.includes(targetKecLower)) {
      score += 42;
    } else {
      const hitKec = findKnownKecamatanInText(disp);
      if (hitKec && hitKec.toLowerCase() !== targetKecLower) {
        score -= 110;
      }
    }
  }

  // Distance-to-kecamatan-anchor proximity bonus/penalty prevents far collisions (e.g. two Cempaka villages)
  if (!isExplicitNonCirebonQuery(context.rawAddress)) {
    const anchor = getKecamatanAnchorCoords(context.cleanKec);
    if (anchor && Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
      const distKm = haversineDistanceKm(item.lat, item.lng, anchor.lat, anchor.lng);
      if (distKm <= 3) score += 38;
      else if (distKm <= 6) score += 22;
      else if (distKm <= 9.5) score += 5;
      else score -= Math.round((distKm - 9.5) * 14);
    }
  }

  if (disp.includes('kabupaten cirebon')) {
    score += 18;
  } else if (disp.includes('cirebon')) {
    score += 10;
  }

  // Demote unrelated 'address' hits (like random trunk highways) that share zero tokens with user's street/landmark/village
  if (
    item.precision === 'address' &&
    matchedSpecificSignals === 0 &&
    matchedWords === 0 &&
    words.length >= 1
  ) {
    score -= 105;
  } else if (
    item.precision === 'address' &&
    matchedSpecificSignals === 0 &&
    targetKecLower &&
    matchedWords <= 1 &&
    disp.includes(targetKecLower)
  ) {
    // Only matched the kecamatan word on an unrelated highway/building
    score -= 95;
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
