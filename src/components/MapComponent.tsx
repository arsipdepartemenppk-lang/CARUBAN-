import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, Layers, Minus, Plus, RotateCcw } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { cn } from '../lib/utils';

if (typeof window !== 'undefined' && maplibreWorkerUrl) {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

export type MapStyleId = 'positron' | 'dark' | 'satellite';

export interface MapFocusAction {
  bounds?: [[number, number], [number, number]];
  center?: [number, number];
  zoom?: number;
  nonce: number;
}

interface MapLibreContextValue {
  map: maplibregl.Map | null;
  mapReady: boolean;
  styleVersion: number;
  activeStyle: MapStyleId;
}

const MapLibreContext = createContext<MapLibreContextValue>({
  map: null,
  mapReady: false,
  styleVersion: 0,
  activeStyle: 'positron',
});

export const useMapLibre = () => useContext(MapLibreContext);

const OPENFREEMAP_STYLES: Record<'positron' | 'dark' | 'liberty', string> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
};

const SATELLITE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'esri-world-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [
    {
      id: 'esri-world-imagery-layer',
      type: 'raster',
      source: 'esri-world-imagery',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function buildRasterFallbackStyle(themeMode: 'positron' | 'dark'): maplibregl.StyleSpecification {
  const tileUrl =
    themeMode === 'dark'
      ? 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'
      : 'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png';
  return {
    version: 8,
    sources: {
      'carto-fallback': {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      },
    },
    layers: [
      {
        id: 'carto-fallback-layer',
        type: 'raster',
        source: 'carto-fallback',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

function resolveStyleSpec(styleId: MapStyleId): string | maplibregl.StyleSpecification {
  if (styleId === 'satellite') return SATELLITE_STYLE;
  return OPENFREEMAP_STYLES[styleId];
}

function tryAdd3DBuildings(map: maplibregl.Map, styleId: MapStyleId) {
  if (styleId === 'satellite') return;
  try {
    if (map.getLayer('caruban-3d-buildings')) return;
    const style = map.getStyle();
    if (!style || !style.sources || !style.sources.openmaptiles) return;

    const layers = style.layers || [];
    const labelLayerId = layers.find(
      (l) => l.type === 'symbol' && (l.layout as any)?.['text-field']
    )?.id;

    map.addLayer(
      {
        id: 'caruban-3d-buildings',
        source: 'openmaptiles',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 13.5,
        paint: {
          'fill-extrusion-color': styleId === 'dark' ? '#27272a' : '#cbd5e1',
          'fill-extrusion-height': [
            'coalesce',
            ['get', 'render_height'],
            ['get', 'height'],
            8,
          ],
          'fill-extrusion-base': [
            'coalesce',
            ['get', 'render_min_height'],
            ['get', 'min_height'],
            0,
          ],
          'fill-extrusion-opacity': 0.55,
        },
      },
      labelLayerId
    );
  } catch {
    // Style may not include openmaptiles building layer; ignore gracefully
  }
}

interface MapComponentProps {
  children?: React.ReactNode;
  center?: [number, number]; // [lat, lng]
  zoom?: number;
  locations?: { lat: number; lng: number }[];
  fitBoundsKey?: string;
  focusAction?: MapFocusAction | null;
  isFullscreen?: boolean;
  onMapClick?: (lat: number, lng: number) => void;
  showControls?: boolean;
  compactControls?: boolean;
}

const MapComponent: React.FC<MapComponentProps> = ({
  children,
  center = [-6.732, 108.552],
  zoom = 11,
  locations,
  fitBoundsKey,
  focusAction,
  isFullscreen,
  onMapClick,
  showControls = true,
  compactControls = false,
}) => {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [manualStyle, setManualStyle] = useState<MapStyleId | null>(null);
  const [is3D, setIs3D] = useState(false);

  const activeStyle: MapStyleId = manualStyle ?? (resolvedTheme === 'dark' ? 'dark' : 'positron');

  const locationsRef = useRef(locations);
  locationsRef.current = locations;

  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  const activeStyleRef = useRef(activeStyle);
  activeStyleRef.current = activeStyle;

  const fallbackTriggeredRef = useRef(false);
  const lastFitKeyRef = useRef<string | undefined>(undefined);
  const lastFocusNonceRef = useRef<number>(0);

  // Initialize MapLibre GL JS instance
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    fallbackTriggeredRef.current = false;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: resolveStyleSpec(activeStyleRef.current),
        center: [center[1], center[0]], // MapLibre expects [lng, lat]
        zoom,
        pitch: 0,
        bearing: 0,
        attributionControl: { compact: true },
      });
    } catch (err: any) {
      setWebglError(err?.message || 'Peramban tidak mendukung WebGL untuk menampilkan peta vektor.');
      return;
    }

    mapRef.current = map;

    const handleStyleLoad = () => {
      tryAdd3DBuildings(map, activeStyleRef.current);
      setMapReady(true);
      setStyleVersion((v) => v + 1);
    };

    const handleLoad = () => {
      tryAdd3DBuildings(map, activeStyleRef.current);
      setMapReady(true);
      setStyleVersion((v) => v + 1);
    };

    const handleClick = (e: maplibregl.MapMouseEvent) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e.lngLat.lat, e.lngLat.lng);
      }
    };

    const handleError = (e: any) => {
      const msg = String(e?.error?.message || '');
      // Fall back to Carto raster only if OpenFreeMap style JSON itself failed to fetch
      if (
        !fallbackTriggeredRef.current &&
        activeStyleRef.current !== 'satellite' &&
        (msg.includes('openfreemap') || msg.includes('Failed to fetch') || msg.includes('AJAXError'))
      ) {
        fallbackTriggeredRef.current = true;
        try {
          map.setStyle(buildRasterFallbackStyle(activeStyleRef.current === 'dark' ? 'dark' : 'positron'));
        } catch {
          // Ignore fallback errors
        }
      }
    };

    map.on('load', handleLoad);
    map.on('style.load', handleStyleLoad);
    map.on('click', handleClick);
    map.on('error', handleError);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        try {
          map.resize();
        } catch {
          // Ignore if map unmounted
        }
      });
      resizeObserver.observe(el);
    }

    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      map.off('load', handleLoad);
      map.off('style.load', handleStyleLoad);
      map.off('click', handleClick);
      map.off('error', handleError);
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Switch basemap style cleanly when activeStyle changes
  const prevStyleRef = useRef<MapStyleId>(activeStyle);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevStyleRef.current === activeStyle) return;
    prevStyleRef.current = activeStyle;
    fallbackTriggeredRef.current = false;
    try {
      map.setStyle(resolveStyleSpec(activeStyle));
    } catch {
      // Ignore if map initializing
    }
  }, [activeStyle]);

  // Trigger resize smoothly when fullscreen changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t1 = window.setTimeout(() => map.resize(), 80);
    const t2 = window.setTimeout(() => map.resize(), 280);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isFullscreen]);

  // FitBounds when fitBoundsKey changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const key = fitBoundsKey ?? `${locations?.length ?? 0}`;
    if (lastFitKeyRef.current === key) return;

    const target = locationsRef.current;
    if (target && target.length > 0) {
      lastFitKeyRef.current = key;
      if (target.length === 1) {
        map.easeTo({
          center: [target[0].lng, target[0].lat],
          zoom: 14,
          duration: 500,
        });
        return;
      }
      const bounds = new maplibregl.LngLatBounds();
      target.forEach((loc) => bounds.extend([loc.lng, loc.lat]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 550 });
    }
  }, [fitBoundsKey, locations?.length, mapReady]);

  // FocusController for route bounds / marker zoom
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focusAction || focusAction.nonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusAction.nonce;

    if (focusAction.bounds) {
      const [[minLat, minLng], [maxLat, maxLng]] = focusAction.bounds;
      map.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        {
          padding: { top: 64, bottom: 72, left: 48, right: 48 },
          maxZoom: focusAction.zoom ?? 15,
          duration: 650,
        }
      );
    } else if (focusAction.center) {
      map.flyTo({
        center: [focusAction.center[1], focusAction.center[0]],
        zoom: focusAction.zoom ?? 14,
        duration: 650,
      });
    }
  }, [focusAction, mapReady]);

  const handleToggle3D = () => {
    const map = mapRef.current;
    const next3D = !is3D;
    setIs3D(next3D);
    if (!map) return;
    map.easeTo({
      pitch: next3D ? 52 : 0,
      bearing: next3D ? -14 : 0,
      duration: 550,
    });
  };

  const handleZoomIn = () => {
    mapRef.current?.zoomIn({ duration: 250 });
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut({ duration: 250 });
  };

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    setIs3D(false);
    const target = locationsRef.current;
    if (target && target.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      target.forEach((loc) => bounds.extend([loc.lng, loc.lat]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 14, pitch: 0, bearing: 0, duration: 600 });
    } else if (target && target.length === 1) {
      map.flyTo({
        center: [target[0].lng, target[0].lat],
        zoom: 14,
        pitch: 0,
        bearing: 0,
        duration: 600,
      });
    } else {
      map.flyTo({
        center: [center[1], center[0]],
        zoom,
        pitch: 0,
        bearing: 0,
        duration: 600,
      });
    }
  };

  const ctxValue = useMemo<MapLibreContextValue>(
    () => ({
      map: mapRef.current,
      mapReady,
      styleVersion,
      activeStyle,
    }),
    [mapReady, styleVersion, activeStyle]
  );

  if (webglError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300">
        <Layers size={28} className="mb-2 text-emerald-500" />
        <p className="text-sm font-bold">Peta Interaktif Tidak Dapat Dimuat</p>
        <p className="text-xs mt-1 max-w-sm opacity-80">{webglError}</p>
      </div>
    );
  }

  return (
    <MapLibreContext.Provider value={ctxValue}>
      <div className="relative isolate z-0 overflow-hidden w-full h-full select-none">
        <div ref={containerRef} className="w-full h-full" />

        {/* Floating Glassmorphism Controls (Top-Right) */}
        {showControls && (
          <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2 pointer-events-none">
            {/* Style Switcher Pill Dock */}
            <div className="pointer-events-auto flex items-center gap-0.5 p-1 rounded-2xl bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md border border-slate-200/80 dark:border-white/15 shadow-lg">
              {(
                [
                  { id: 'positron', label: 'Positron' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'satellite', label: 'Satelit' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setManualStyle(item.id)}
                  className={cn(
                    'px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                    activeStyle === item.id
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-900/5 dark:hover:bg-white/10'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Compact Zoom, 2D/3D Tilt & Reset Glass Dock */}
            {!compactControls && (
              <div className="pointer-events-auto flex flex-col p-1 rounded-2xl bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md border border-slate-200/80 dark:border-white/15 shadow-lg gap-0.5">
                <button
                  type="button"
                  onClick={handleToggle3D}
                  title={is3D ? 'Kembali ke tampilan 2D' : 'Ubah ke sudut pandang 3D'}
                  className={cn(
                    'h-8 px-2 rounded-xl text-[10px] font-black tracking-wide flex items-center justify-center gap-1 transition-all cursor-pointer',
                    is3D
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-900/5 dark:hover:bg-white/10'
                  )}
                >
                  <Box size={13} />
                  <span>{is3D ? '3D' : '2D'}</span>
                </button>

                <div className="h-px bg-slate-200/80 dark:bg-white/10 mx-1" />

                <button
                  type="button"
                  onClick={handleZoomIn}
                  aria-label="Perbesar peta"
                  title="Perbesar (+)"
                  className="h-8 w-full min-w-[34px] rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-slate-900/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Plus size={15} />
                </button>

                <button
                  type="button"
                  onClick={handleZoomOut}
                  aria-label="Perkecil peta"
                  title="Perkecil (-)"
                  className="h-8 w-full min-w-[34px] rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-slate-900/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Minus size={15} />
                </button>

                <div className="h-px bg-slate-200/80 dark:bg-white/10 mx-1" />

                <button
                  type="button"
                  onClick={handleResetView}
                  aria-label="Reset tampilan peta"
                  title="Reset View"
                  className="h-8 w-full min-w-[34px] rounded-xl text-slate-700 dark:text-zinc-200 hover:bg-slate-900/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
            )}
          </div>
        )}

        {mapReady && children}
      </div>
    </MapLibreContext.Provider>
  );
};

export default React.memo(MapComponent);
