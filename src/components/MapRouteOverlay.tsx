import React, { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';
import { useMapLibre } from './MapComponent';

export interface RouteOverlayOrigin {
  label: string;
  lat: number;
  lng: number;
}

export interface RouteOverlayDestination {
  nama: string;
  lat: number;
  lng: number;
}

export interface RouteOverlayStep {
  instruction: string;
  location: [number, number] | null; // [lat, lng]
}

interface MapRouteOverlayProps {
  coordinates?: [number, number][]; // [lat, lng][]
  fallback?: boolean;
  origin?: RouteOverlayOrigin | null;
  destination?: RouteOverlayDestination | null;
  activeStepIndex?: number | null;
  activeStep?: RouteOverlayStep | null;
}

const ROUTE_SOURCE_ID = 'caruban-route-source';
const ROUTE_CASING_LAYER_ID = 'caruban-route-casing';
const ROUTE_LINE_SOLID_LAYER_ID = 'caruban-route-line-solid';
const ROUTE_LINE_DASHED_LAYER_ID = 'caruban-route-line-dashed';

function createPulsePinElement(letter: string, bgHex: string, ringHex: string, title: string): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'relative flex items-center justify-center';
  wrapper.style.width = '36px';
  wrapper.style.height = '36px';
  wrapper.title = title;

  const ping = document.createElement('span');
  ping.className = 'absolute inset-0 rounded-full animate-ping opacity-55 pointer-events-none';
  ping.style.backgroundColor = ringHex;

  const badge = document.createElement('span');
  badge.className =
    'relative w-7 h-7 rounded-full border-[3px] border-white text-white font-black text-[11px] flex items-center justify-center';
  badge.style.backgroundColor = bgHex;
  badge.style.boxShadow = `0 0 18px ${ringHex}99, 0 4px 12px rgba(0,0,0,0.42)`;
  badge.textContent = letter;

  wrapper.appendChild(ping);
  wrapper.appendChild(badge);
  return wrapper;
}

const MapRouteOverlay: React.FC<MapRouteOverlayProps> = ({
  coordinates,
  fallback = false,
  origin,
  destination,
  activeStepIndex,
  activeStep,
}) => {
  const { map, mapReady, styleVersion } = useMapLibre();

  // Draw / update GeoJSON route polyline
  useEffect(() => {
    if (!map || !mapReady) return;

    const hasLine = Array.isArray(coordinates) && coordinates.length >= 2;
    const geojson = {
      type: 'FeatureCollection' as const,
      features: hasLine
        ? [
            {
              type: 'Feature' as const,
              properties: { fallback: Boolean(fallback) },
              geometry: {
                type: 'LineString' as const,
                coordinates: coordinates.map(([lat, lng]) => [lng, lat]),
              },
            },
          ]
        : [],
    };

    const casingColor = fallback ? '#d97706' : '#1d4ed8';

    try {
      const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
        if (map.getLayer(ROUTE_CASING_LAYER_ID)) {
          map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-color', casingColor);
        }
      } else {
        map.addSource(ROUTE_SOURCE_ID, {
          type: 'geojson',
          data: geojson,
        });

        map.addLayer({
          id: ROUTE_CASING_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': casingColor,
            'line-width': 9,
            'line-opacity': 0.34,
          },
        });

        map.addLayer({
          id: ROUTE_LINE_SOLID_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          filter: ['!=', ['get', 'fallback'], true],
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#38bdf8',
            'line-width': 4.5,
            'line-opacity': 0.96,
          },
        });

        map.addLayer({
          id: ROUTE_LINE_DASHED_LAYER_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          filter: ['==', ['get', 'fallback'], true],
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#f59e0b',
            'line-width': 4.5,
            'line-opacity': 0.96,
            'line-dasharray': [2.2, 2.2],
          },
        });
      }
    } catch {
      // Wait for next styleVersion
    }
  }, [map, mapReady, styleVersion, coordinates, fallback]);

  // Origin A & Destination B pulse markers
  useEffect(() => {
    if (!map || !mapReady) return;
    const activeMarkers: maplibregl.Marker[] = [];

    if (origin && destination) {
      const originEl = createPulsePinElement('A', '#0284c7', '#38bdf8', `Titik Awal: ${origin.label}`);
      const originMarker = new maplibregl.Marker({ element: originEl, anchor: 'center' })
        .setLngLat([origin.lng, origin.lat])
        .addTo(map);
      activeMarkers.push(originMarker);
    }

    if (destination) {
      const destEl = createPulsePinElement('B', '#dc2626', '#f87171', `Tujuan: ${destination.nama}`);
      const destMarker = new maplibregl.Marker({ element: destEl, anchor: 'center' })
        .setLngLat([destination.lng, destination.lat])
        .addTo(map);
      activeMarkers.push(destMarker);
    }

    return () => {
      activeMarkers.forEach((m) => m.remove());
    };
  }, [map, mapReady, origin?.lat, origin?.lng, origin?.label, destination?.lat, destination?.lng, destination?.nama]);

  // Active turn-by-turn step highlight marker + popup label
  useEffect(() => {
    if (!map || !mapReady || activeStepIndex === null || activeStepIndex === undefined || !activeStep?.location) {
      return;
    }

    const [lat, lng] = activeStep.location;
    const stepEl = document.createElement('div');
    stepEl.className = 'relative flex items-center justify-center';
    stepEl.style.width = '24px';
    stepEl.style.height = '24px';

    const ping = document.createElement('span');
    ping.className = 'absolute inset-0 rounded-full bg-sky-400 animate-ping opacity-60 pointer-events-none';

    const dot = document.createElement('span');
    dot.className = 'relative w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-lg';

    stepEl.appendChild(ping);
    stepEl.appendChild(dot);

    const marker = new maplibregl.Marker({ element: stepEl, anchor: 'center' })
      .setLngLat([lng, lat])
      .addTo(map);

    const labelDiv = document.createElement('div');
    labelDiv.className = 'text-[11px] font-bold px-1 py-0.5 max-w-[220px]';
    labelDiv.textContent = `Langkah ${activeStepIndex + 1}: ${activeStep.instruction}`;

    const popup = new maplibregl.Popup({
      offset: 14,
      closeButton: false,
      closeOnClick: false,
    })
      .setLngLat([lng, lat])
      .setDOMContent(labelDiv)
      .addTo(map);

    return () => {
      popup.remove();
      marker.remove();
    };
  }, [map, mapReady, activeStepIndex, activeStep?.instruction, activeStep?.location]);

  return null;
};

export default React.memo(MapRouteOverlay);
