export type RouteTravelMode = 'driving' | 'cycling' | 'walking';

export interface RouteStepItem {
  instruction: string;
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuverType?: string;
  modifier?: string;
  location: [number, number] | null;
}

export interface RouteComputationResult {
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
  steps: RouteStepItem[];
  fallback: boolean;
  mode: RouteTravelMode;
}

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatIndonesianOsrmStep(
  step: any,
  idx: number,
  totalSteps: number,
  destinationLabel = 'lokasi tujuan'
): RouteStepItem {
  const type = String(step?.maneuver?.type || '');
  const modifier = String(step?.maneuver?.modifier || '');
  const roadName = String(step?.name || '').trim();
  const refName = String(step?.ref || '').trim();
  const roadLabel = roadName || (refName ? `Jalan ${refName}` : 'jalan tanpa nama');

  const modifierMap: Record<string, string> = {
    left: 'kiri',
    right: 'kanan',
    'sharp left': 'kiri tajam',
    'sharp right': 'kanan tajam',
    'slight left': 'serong kiri',
    'slight right': 'serong kanan',
    straight: 'lurus',
    uturn: 'putar balik',
  };
  const dir = modifierMap[modifier] || '';

  let instruction = `Lanjutkan melalui ${roadLabel}`;
  if (type === 'depart' || idx === 0) {
    instruction = roadName ? `Mulai perjalanan menuju ${roadLabel}` : 'Mulai perjalanan sesuai arah rute';
  } else if (type === 'arrive' || idx === totalSteps - 1) {
    instruction = `Tiba di ${destinationLabel}`;
  } else if (type === 'roundabout' || type === 'rotary') {
    const exitNum = step?.maneuver?.exit;
    instruction = exitNum
      ? `Masuk bundaran dan ambil keluar ke-${exitNum}${roadName ? ` menuju ${roadLabel}` : ''}`
      : `Masuk bundaran${roadName ? ` menuju ${roadLabel}` : ''}`;
  } else if (type === 'fork') {
    instruction = `Ambil cabang ${dir || 'jalur'}${roadName ? ` ke ${roadLabel}` : ''}`;
  } else if (type === 'merge') {
    instruction = `Gabung ke jalur ${dir ? `${dir} ` : ''}${roadLabel}`;
  } else if (type === 'on ramp' || type === 'off ramp') {
    instruction = `Masuk/keluar jalur penghubung ${dir ? `${dir} ` : ''}menuju ${roadLabel}`;
  } else if (type === 'end of road') {
    instruction = `Di ujung jalan, belok ${dir || 'mengikuti rute'}${roadName ? ` ke ${roadLabel}` : ''}`;
  } else if (modifier === 'uturn') {
    instruction = `Putar balik${roadName ? ` di ${roadLabel}` : ''}`;
  } else if (dir && modifier !== 'straight') {
    instruction = `Belok ${dir}${roadName ? ` ke ${roadLabel}` : ''}`;
  } else if (roadName) {
    instruction = `Lurus terus di ${roadLabel}`;
  }

  const locArr = Array.isArray(step?.maneuver?.location) ? step.maneuver.location : null;
  return {
    instruction,
    roadName: roadName || refName || '-',
    distanceMeters: Math.round(Number(step?.distance || 0)),
    durationSeconds: Math.round(Number(step?.duration || 0)),
    maneuverType: type || 'turn',
    modifier: modifier || 'straight',
    location: locArr && locArr.length >= 2 ? [Number(locArr[1]), Number(locArr[0])] : null,
  };
}

export function buildDirectFallbackRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  mode: RouteTravelMode,
  destLabel = 'lokasi tujuan'
): RouteComputationResult {
  const straightMeters = Math.round(
    haversineDistanceMeters(originLat, originLng, destLat, destLng)
  );
  const fallbackSpeedMps = mode === 'walking' ? 1.3 : mode === 'cycling' ? 4.0 : 9.5;
  const fallbackDuration = Math.max(
    Math.round((straightMeters * 1.25) / fallbackSpeedMps),
    60
  );

  return {
    coordinates: [
      [originLat, originLng],
      [destLat, destLng],
    ],
    distanceMeters: straightMeters,
    durationSeconds: fallbackDuration,
    steps: [
      {
        instruction: `Menuju ${destLabel} (estimasi jalur langsung)`,
        roadName: 'Rute Estimasi',
        distanceMeters: straightMeters,
        durationSeconds: fallbackDuration,
        maneuverType: 'depart',
        modifier: 'straight',
        location: [originLat, originLng],
      },
      {
        instruction: `Tiba di ${destLabel}`,
        roadName: '-',
        distanceMeters: 0,
        durationSeconds: 0,
        maneuverType: 'arrive',
        modifier: 'straight',
        location: [destLat, destLng],
      },
    ],
    fallback: true,
    mode,
  };
}

export async function fetchDirectOsrmRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  mode: RouteTravelMode,
  destLabel = 'lokasi tujuan'
): Promise<RouteComputationResult | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const osrmProfile = mode === 'cycling' ? 'bike' : mode === 'walking' ? 'foot' : 'driving';
  const osrmUrl = `https://router.project-osrm.org/route/v1/${osrmProfile}/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 6500);

  try {
    const res = await fetch(osrmUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const data: any = await res.json();
    const route = data?.routes?.[0];
    const coords: [number, number][] = Array.isArray(route?.geometry?.coordinates)
      ? route.geometry.coordinates.map((c: [number, number]) => [Number(c[1]), Number(c[0])])
      : [];

    if (!route || coords.length < 2) return null;

    const rawSteps: any[] = [];
    if (Array.isArray(route.legs)) {
      route.legs.forEach((leg: any) => {
        if (Array.isArray(leg.steps)) rawSteps.push(...leg.steps);
      });
    }

    const distanceMeters = Math.round(Number(route.distance || 0));
    const rawDuration = Math.round(Number(route.duration || 0));
    const speedMps = mode === 'walking' ? 1.35 : mode === 'cycling' ? 4.2 : 10.5;
    const minDuration = Math.round(distanceMeters / speedMps);
    const durationSeconds =
      mode === 'driving'
        ? Math.max(rawDuration, 60)
        : Math.max(rawDuration, minDuration, 60);

    return {
      coordinates: coords,
      distanceMeters,
      durationSeconds,
      steps: rawSteps.map((s, idx) =>
        formatIndonesianOsrmStep(s, idx, rawSteps.length, destLabel)
      ),
      fallback: false,
      mode,
    };
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
