import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import MapComponent, { MapFocusAction, useMapLibre } from './MapComponent';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  reverseGeocode,
  searchLocationCandidates,
  type GeocodePlaceResult,
  type GeocodePrecision,
} from '../utils/coordinateSync';
import { getDeviceCoordinates } from '../utils/geoUtils';
import { Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';

interface MapPickerProps {
  lat?: number;
  lng?: number;
  onChange: (lat: number, lng: number, resolvedAddress?: string) => void;
  zoom?: number;
  heightClassName?: string;
  enableReverseGeocode?: boolean;
  showSearchBar?: boolean;
  searchPlaceholder?: string;
  radiusMeters?: number;
  showRadiusCircle?: boolean;
  contextKecamatan?: string;
  contextNamaLembaga?: string;
  initialQuery?: string;
}

function buildGeodesicCircleGeoJson(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 64
): Parameters<maplibregl.GeoJSONSource['setData']>[0] {
  const earthRadius = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDistance = radiusMeters / earthRadius;
  const coords: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const bearing = (i * 2 * Math.PI) / steps;
    const pLatRad = Math.asin(
      Math.sin(latRad) * Math.cos(angularDistance) +
        Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const pLngRad =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latRad),
        Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(pLatRad)
      );
    coords.push([(pLngRad * 180) / Math.PI, (pLatRad * 180) / Math.PI]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { radiusMeters },
        geometry: {
          type: 'Polygon',
          coordinates: [coords],
        },
      },
    ],
  };
}

const RADIUS_SOURCE_ID = 'map-picker-geofence-source';
const RADIUS_FILL_LAYER_ID = 'map-picker-geofence-fill';
const RADIUS_LINE_LAYER_ID = 'map-picker-geofence-outline';

const RadiusCircleLayer: React.FC<{
  position: [number, number] | null;
  radiusMeters?: number;
}> = ({ position, radiusMeters }) => {
  const { map, mapReady, styleVersion } = useMapLibre();

  useEffect(() => {
    if (!map || !mapReady) return;

    const cleanup = () => {
      try {
        if (map.getLayer(RADIUS_LINE_LAYER_ID)) map.removeLayer(RADIUS_LINE_LAYER_ID);
        if (map.getLayer(RADIUS_FILL_LAYER_ID)) map.removeLayer(RADIUS_FILL_LAYER_ID);
        if (map.getSource(RADIUS_SOURCE_ID)) map.removeSource(RADIUS_SOURCE_ID);
      } catch {
        // Ignore cleanup errors if map is already destroyed
      }
    };

    if (!position || typeof radiusMeters !== 'number' || !Number.isFinite(radiusMeters) || radiusMeters <= 0) {
      cleanup();
      return;
    }

    const data = buildGeodesicCircleGeoJson(position[0], position[1], radiusMeters);
    const existingSource = map.getSource(RADIUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;

    if (existingSource && typeof existingSource.setData === 'function') {
      existingSource.setData(data);
    } else {
      cleanup();
      map.addSource(RADIUS_SOURCE_ID, {
        type: 'geojson',
        data,
      });
      map.addLayer({
        id: RADIUS_FILL_LAYER_ID,
        type: 'fill',
        source: RADIUS_SOURCE_ID,
        paint: {
          'fill-color': '#10b981',
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: RADIUS_LINE_LAYER_ID,
        type: 'line',
        source: RADIUS_SOURCE_ID,
        paint: {
          'line-color': '#059669',
          'line-width': 2,
          'line-dasharray': [2, 2],
        },
      });
    }

    return cleanup;
  }, [map, mapReady, styleVersion, position?.[0], position?.[1], radiusMeters]);

  return null;
};

const PickerPinLayer: React.FC<{ position: [number, number] | null }> = ({ position }) => {
  const { map, mapReady } = useMapLibre();

  useEffect(() => {
    if (!map || !mapReady || !position) return;

    const el = document.createElement('div');
    el.className = 'relative flex items-center justify-center pointer-events-none';
    el.style.width = '34px';
    el.style.height = '34px';

    const ping = document.createElement('span');
    ping.className = 'absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-55';

    const pin = document.createElement('span');
    pin.className = 'relative w-5 h-5 rounded-full bg-emerald-600 border-[3px] border-white shadow-lg';

    el.appendChild(ping);
    el.appendChild(pin);

    const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([position[1], position[0]])
      .addTo(map);

    return () => {
      marker.remove();
    };
  }, [map, mapReady, position?.[0], position?.[1]]);

  return null;
};

const PRECISION_LABEL: Record<GeocodePrecision, { text: string; className: string }> = {
  address: {
    text: 'Alamat / Tempat',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  village: {
    text: 'Desa / Kel.',
    className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  kecamatan: {
    text: 'Kecamatan',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  fallback: {
    text: 'Area',
    className: 'bg-slate-500/15 text-slate-600 dark:text-zinc-300 border-slate-500/30',
  },
};

const MapPicker: React.FC<MapPickerProps> = ({
  lat,
  lng,
  onChange,
  zoom,
  heightClassName = 'h-64',
  enableReverseGeocode = true,
  showSearchBar = true,
  searchPlaceholder = 'Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)...',
  radiusMeters,
  showRadiusCircle = true,
  contextKecamatan,
  contextNamaLembaga,
  initialQuery,
}) => {
  const hasValid = isValidLatLng(lat, lng);
  const [position, setPosition] = useState<[number, number] | null>(
    hasValid ? [Number(lat), Number(lng)] : null
  );
  const [focusAction, setFocusAction] = useState<MapFocusAction | null>(null);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
  const [addressQuery, setAddressQuery] = useState(initialQuery || '');
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodePlaceResult[]>([]);
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
  const [activePrecision, setActivePrecision] = useState<GeocodePrecision | null>(null);

  const lastClickedRef = useRef<[number, number] | null>(null);
  const isFirstRenderRef = useRef(true);
  const suggestReqIdRef = useRef(0);
  const suppressNextAutoSuggestRef = useRef(Boolean(initialQuery));
  const lastSyncedInitialQueryRef = useRef(initialQuery || '');
  const defaultCenter: [number, number] = [DEFAULT_CIREBON_LAT, DEFAULT_CIREBON_LNG];

  useEffect(() => {
    const nextInitial = initialQuery || '';
    if (nextInitial !== lastSyncedInitialQueryRef.current) {
      lastSyncedInitialQueryRef.current = nextInitial;
      suppressNextAutoSuggestRef.current = true;
      setAddressQuery(nextInitial);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (!isValidLatLng(lat, lng)) return;
    const nextLat = Number(lat);
    const nextLng = Number(lng);
    setPosition([nextLat, nextLng]);

    const clicked = lastClickedRef.current;
    const isFromUserClick =
      clicked !== null &&
      Math.abs(clicked[0] - nextLat) < 0.000001 &&
      Math.abs(clicked[1] - nextLng) < 0.000001;

    if (isFromUserClick) {
      lastClickedRef.current = null;
      return;
    }

    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    const targetZoom =
      zoom ?? (isDefaultCirebonPlaceholder(nextLat, nextLng) ? 12 : 16);
    setFocusAction({
      center: [nextLat, nextLng],
      zoom: targetZoom,
      nonce: Date.now(),
    });
  }, [lat, lng, zoom]);

  useEffect(() => {
    const q = addressQuery.trim();
    if (!showSearchBar) return;
    if (suppressNextAutoSuggestRef.current) {
      suppressNextAutoSuggestRef.current = false;
      return;
    }
    if (q.length < 3) {
      setSearchResults([]);
      return;
    }
    const reqId = ++suggestReqIdRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchLocationCandidates({
          address: q,
          kecamatan: contextKecamatan,
          namaLembaga: contextNamaLembaga,
        });
        if (suggestReqIdRef.current !== reqId) return;
        setSearchResults(results);
      } catch {
        // Silent autocomplete error; manual Search button still handles feedback
      }
    }, 520);

    return () => window.clearTimeout(timer);
  }, [addressQuery, contextKecamatan, contextNamaLembaga, showSearchBar]);

  const handlePickLocation = async (pickedLat: number, pickedLng: number) => {
    const roundedLat = Number(pickedLat.toFixed(6));
    const roundedLng = Number(pickedLng.toFixed(6));
    lastClickedRef.current = [roundedLat, roundedLng];
    setPosition([roundedLat, roundedLng]);
    setActivePrecision('address');

    let resolvedAddr: string | undefined;
    if (enableReverseGeocode) {
      setIsResolvingAddress(true);
      try {
        const addr = await reverseGeocode(roundedLat, roundedLng);
        if (addr) {
          resolvedAddr = addr;
        }
      } finally {
        setIsResolvingAddress(false);
      }
    }

    onChange(roundedLat, roundedLng, resolvedAddr);
  };

  const applyCandidateResult = (cand: GeocodePlaceResult) => {
    const roundedLat = Number(cand.lat.toFixed(6));
    const roundedLng = Number(cand.lng.toFixed(6));
    lastClickedRef.current = [roundedLat, roundedLng];
    suppressNextAutoSuggestRef.current = true;
    setPosition([roundedLat, roundedLng]);
    setActivePrecision(cand.precision);
    setFocusAction({
      center: [roundedLat, roundedLng],
      zoom: cand.precision === 'kecamatan' ? 14 : cand.precision === 'village' ? 15 : 17,
      nonce: Date.now(),
    });
    const resolvedLabel =
      cand.shortName && !cand.displayName.toLowerCase().includes(cand.shortName.toLowerCase())
        ? `${cand.shortName}, ${cand.displayName}`
        : cand.displayName;
    setAddressQuery(cand.shortName || cand.displayName.split(',')[0] || addressQuery);
    setSearchResults([]);
    setSearchFeedback(null);
    onChange(roundedLat, roundedLng, enableReverseGeocode ? resolvedLabel : undefined);
  };

  const handleSearchAddress = async (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    const q = addressQuery.trim();
    if (!q) return;
    suggestReqIdRef.current += 1;
    setIsSearchingAddress(true);
    setSearchFeedback(null);
    try {
      const results = await searchLocationCandidates({
        address: q,
        kecamatan: contextKecamatan,
        namaLembaga: contextNamaLembaga,
      });
      if (results.length > 0) {
        setSearchResults(results);
        const best = results[0];
        const roundedLat = Number(best.lat.toFixed(6));
        const roundedLng = Number(best.lng.toFixed(6));
        lastClickedRef.current = [roundedLat, roundedLng];
        setPosition([roundedLat, roundedLng]);
        setActivePrecision(best.precision);
        setFocusAction({
          center: [roundedLat, roundedLng],
          zoom: best.precision === 'kecamatan' ? 14 : best.precision === 'village' ? 15 : 17,
          nonce: Date.now(),
        });
        const bestLabel =
          best.shortName && !best.displayName.toLowerCase().includes(best.shortName.toLowerCase())
            ? `${best.shortName}, ${best.displayName}`
            : best.displayName;
        onChange(roundedLat, roundedLng, enableReverseGeocode ? bestLabel : undefined);
        if (results.length === 1) {
          setSearchResults([]);
        }
      } else {
        setSearchResults([]);
        setSearchFeedback(
          `Lokasi "${q}" belum ditemukan. Sertakan nama jalan/patokan dan desa/kecamatan (contoh: "Patokan Masjid Agung, Sumber"), atau klik langsung pada peta.`
        );
      }
    } finally {
      setIsSearchingAddress(false);
    }
  };

  const handleUseMyLocation = async () => {
    setIsLocatingGps(true);
    setSearchFeedback(null);
    try {
      const coords = await getDeviceCoordinates();
      setFocusAction({
        center: [coords.lat, coords.lng],
        zoom: 17,
        nonce: Date.now(),
      });
      await handlePickLocation(coords.lat, coords.lng);
    } catch (err: any) {
      setSearchFeedback(err?.message || 'Tidak dapat mengakses GPS perangkat.');
    } finally {
      setIsLocatingGps(false);
    }
  };

  const initialZoom =
    zoom ??
    (position && !isDefaultCirebonPlaceholder(position[0], position[1]) ? 15 : 12);

  return (
    <div className="space-y-2">
      {showSearchBar && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
            <div className="relative flex-1 min-w-[180px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={addressQuery}
                onChange={(e) => setAddressQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchAddress(e);
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl pl-9 pr-8 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-500"
              />
              {addressQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setAddressQuery('');
                    setSearchResults([]);
                    setSearchFeedback(null);
                  }}
                  aria-label="Hapus pencarian peta"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSearchAddress()}
              disabled={isSearchingAddress || isResolvingAddress || !addressQuery.trim()}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isSearchingAddress ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              <span>Cari Lokasi</span>
            </button>
            <button
              type="button"
              onClick={() => void handleUseMyLocation()}
              disabled={isLocatingGps || isResolvingAddress}
              title="Gunakan koordinat GPS perangkat saat ini"
              className="px-2.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/50 text-[var(--text-main)] text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isLocatingGps ? <Loader2 size={13} className="animate-spin text-emerald-500" /> : <LocateFixed size={13} className="text-emerald-500" />}
              <span className="hidden sm:inline">GPS Saya</span>
            </button>
          </div>

          {searchResults.length > 0 && (
            <div className="bg-[var(--bg-card)] border border-emerald-500/30 rounded-xl shadow-lg overflow-hidden divide-y divide-[var(--border-main)] max-h-44 overflow-y-auto">
              <div className="px-3 py-1.5 bg-emerald-500/10 flex items-center justify-between text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                <span>Pilih hasil lokasi paling sesuai ({searchResults.length})</span>
                <button
                  type="button"
                  onClick={() => setSearchResults([])}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              {searchResults.map((cand, idx) => {
                const badge = PRECISION_LABEL[cand.precision] || PRECISION_LABEL.address;
                return (
                  <button
                    key={`${cand.lat}-${cand.lng}-${idx}`}
                    type="button"
                    onClick={() => applyCandidateResult(cand)}
                    className="w-full text-left px-3 py-2 hover:bg-emerald-500/10 transition-colors flex items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin size={13} className="text-emerald-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[var(--text-main)] truncate">
                          {cand.shortName || cand.displayName.split(',')[0]}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                          {cand.displayName}
                        </p>
                      </div>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${badge.className}`}>
                      {badge.text}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {searchFeedback && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium px-1">
              {searchFeedback}
            </p>
          )}
        </div>
      )}

      <div className={`${heightClassName} w-full rounded-2xl overflow-hidden border border-[var(--border-main)] relative isolate z-0`}>
        <MapComponent
          center={position || defaultCenter}
          zoom={initialZoom}
          focusAction={focusAction}
          compactControls
          onMapClick={(clickedLat, clickedLng) => {
            handlePickLocation(clickedLat, clickedLng);
          }}
        >
          {showRadiusCircle && (
            <RadiusCircleLayer position={position} radiusMeters={radiusMeters} />
          )}
          <PickerPinLayer position={position} />
        </MapComponent>

        {position && (
          <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1.5 z-20">
            <div className="px-2.5 py-1 rounded-lg bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 border border-slate-200/80 dark:border-white/15 shadow-sm flex items-center gap-1.5">
              {isResolvingAddress && <Loader2 size={11} className="animate-spin" />}
              <span>{position[0].toFixed(5)}, {position[1].toFixed(5)}</span>
            </div>
            {activePrecision && PRECISION_LABEL[activePrecision] && (
              <div className={`px-2 py-1 rounded-lg border text-[10px] font-bold shadow-sm backdrop-blur-md ${PRECISION_LABEL[activePrecision].className}`}>
                Presisi: {PRECISION_LABEL[activePrecision].text}
              </div>
            )}
            {showRadiusCircle && typeof radiusMeters === 'number' && radiusMeters > 0 && (
              <div className="px-2 py-1 rounded-lg bg-emerald-600/90 backdrop-blur-md text-[10px] font-bold text-white border border-emerald-400/40 shadow-sm">
                Radius {radiusMeters >= 1000 ? `${(radiusMeters / 1000).toFixed(1)} km` : `${radiusMeters} m`}
              </div>
            )}
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md text-[10px] font-bold text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/15 shadow-md z-20 whitespace-nowrap">
          {isResolvingAddress ? 'Menyesuaikan alamat otomatis...' : 'Klik pada peta atau cari tempat untuk menyesuaikan pin lokasi'}
        </div>
      </div>
    </div>
  );
};

export default React.memo(MapPicker);

