import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { createRoot, type Root } from 'react-dom/client';
import { useMapLibre } from './MapComponent';
import {
  ACCREDITATION_META,
  ACCREDITATION_ORDER,
  AccreditationGradeKey,
  buildClusterDonutHtml,
  clusterByCoordinateGrid,
  clusterByTerritory,
  ClusterablePoint,
  MapClusterMode,
  MapClusterNode,
} from '../utils/mapClustering';
import { JENJANG_META, JenjangKepengurusan } from '../data/cirebonCoordinates';
import { cn } from '../lib/utils';

export interface ClusterMapItem extends ClusterablePoint {
  alamat: string;
  koorzon: string;
  namaKetua?: string;
  status: string;
  hasKepengurusan: boolean;
  excellentRating?: number;
  akreditasiStatus?: string;
  akreditasiPeriod?: string;
  akreditasiVerified?: boolean;
  tahapPembinaan?: string;
  schoolJenjang?: string;
}

interface MapClusterLayerProps {
  items: ClusterMapItem[];
  clusterMode: MapClusterMode;
  colorBy: 'akreditasi' | 'kepengurusan';
  fallbackCabangLabel: string;
  onSelectItem: (item: ClusterMapItem) => void;
  onNavigateToItem?: (item: ClusterMapItem) => void;
  onExpandClusterToPoints?: (cluster: MapClusterNode<ClusterMapItem>) => void;
}

function getStatusPillClass(statusCategory: ClusterMapItem['kepengurusanStatus']) {
  if (statusCategory === 'Aktif') {
    return {
      pill: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      dot: 'bg-emerald-500',
    };
  }
  if (statusCategory === 'Non Aktif') {
    return {
      pill: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      dot: 'bg-amber-500',
    };
  }
  return {
    pill: 'bg-slate-500/12 text-slate-600 dark:text-zinc-300 border-slate-400/25 dark:border-zinc-700',
    dot: 'bg-slate-400',
  };
}

function buildGeoJsonCirclePolygon(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 48
): [number, number][] {
  const earthRadius = 6378137;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDist = radiusMeters / earthRadius;
  const coords: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const bearing = (2 * Math.PI * i) / steps;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDist) +
        Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing)
    );
    const pLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(pLat)
      );
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }
  return coords;
}

function createSingleMarkerElement(
  item: ClusterMapItem,
  colorBy: 'akreditasi' | 'kepengurusan',
  enablePulse: boolean
): HTMLElement {
  const wrapper = document.createElement('button');
  wrapper.type = 'button';
  wrapper.className = 'group relative flex items-center justify-center cursor-pointer focus:outline-none';
  wrapper.setAttribute('aria-label', `${item.jenjang} ${item.nama}`);

  const grade: AccreditationGradeKey = item.akreditasiGrade || 'Belum';
  const useAccreditationStyle = colorBy === 'akreditasi' && item.jenjang === 'PK';

  if (useAccreditationStyle) {
    const accMeta = ACCREDITATION_META[grade];
    const badgeTag = grade === 'Proses' ? 'PR' : grade === 'Belum' ? 'PK' : grade;
    const isAccredited = grade === 'A' || grade === 'B' || grade === 'C' || grade === 'D';
    const isProses = grade === 'Proses';
    const shouldPulse = enablePulse && (grade === 'A' || grade === 'B');

    wrapper.style.width = '32px';
    wrapper.style.height = '32px';

    if (shouldPulse) {
      const pulse = document.createElement('span');
      pulse.className = 'absolute inset-0 rounded-full animate-ping opacity-45 pointer-events-none';
      pulse.style.backgroundColor = accMeta.colorHex;
      wrapper.appendChild(pulse);
    }

    const body = document.createElement('span');
    body.className =
      'relative flex items-center justify-center rounded-full text-white font-black text-[10px] tracking-tight transition-transform duration-150 group-hover:scale-110';
    body.style.width = '28px';
    body.style.height = '28px';
    body.style.backgroundColor = accMeta.colorHex;
    body.style.border = `2.5px ${isAccredited || isProses ? 'solid' : 'dashed'} ${
      isAccredited ? '#ffffff' : isProses ? '#e0e7ff' : '#cbd5e1'
    }`;
    body.style.boxShadow = `0 0 14px ${accMeta.colorHex}80, 0 4px 10px rgba(0,0,0,0.35)`;
    body.textContent = badgeTag;

    const sub = document.createElement('span');
    sub.className =
      'absolute -bottom-1 -right-1 px-1 h-3 rounded-full bg-zinc-950 border border-white text-white text-[7px] font-extrabold flex items-center justify-center';
    sub.textContent = 'PK';

    body.appendChild(sub);
    wrapper.appendChild(body);
    return wrapper;
  }

  const meta = JENJANG_META[item.jenjang as JenjangKepengurusan];
  const shortTag = item.jenjang === 'Ranting' ? 'PR' : item.jenjang === 'Anggota' ? 'AG' : item.jenjang;
  const size = item.jenjang === 'PC' ? 36 : item.jenjang === 'PAC' ? 30 : item.jenjang === 'Anggota' ? 24 : 26;
  const isAktif = item.kepengurusanStatus === 'Aktif';
  const isNonAktif = item.kepengurusanStatus === 'Non Aktif';
  const bg = isAktif ? meta.colorHex : isNonAktif ? '#d97706' : '#64748b';
  const border = isAktif ? '#ffffff' : isNonAktif ? '#fef3c7' : '#cbd5e1';
  const statusDotColor = isAktif ? '#22c55e' : isNonAktif ? '#f59e0b' : '#94a3b8';
  const shouldPulse = enablePulse && (item.jenjang === 'PC' || (isAktif && item.jenjang === 'PAC'));

  wrapper.style.width = `${size + 4}px`;
  wrapper.style.height = `${size + 4}px`;

  if (shouldPulse) {
    const pulse = document.createElement('span');
    pulse.className = 'absolute inset-0 rounded-full animate-ping opacity-45 pointer-events-none';
    pulse.style.backgroundColor = bg;
    wrapper.appendChild(pulse);
  }

  const body = document.createElement('span');
  body.className =
    'relative flex items-center justify-center rounded-full text-white font-black tracking-tight transition-transform duration-150 group-hover:scale-110';
  body.style.width = `${size}px`;
  body.style.height = `${size}px`;
  body.style.backgroundColor = bg;
  body.style.opacity = isAktif ? '1' : isNonAktif ? '0.94' : '0.82';
  body.style.border = `2.5px ${isAktif || isNonAktif ? 'solid' : 'dashed'} ${border}`;
  body.style.fontSize = item.jenjang === 'PC' ? '10px' : '8.5px';
  body.style.boxShadow = isAktif
    ? `0 0 16px ${bg}85, 0 4px 12px rgba(0,0,0,0.38)`
    : '0 4px 10px rgba(0,0,0,0.32)';
  body.textContent = shortTag;

  const statusDot = document.createElement('span');
  statusDot.className = 'absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-[1.5px] border-zinc-950';
  statusDot.style.backgroundColor = statusDotColor;

  body.appendChild(statusDot);
  wrapper.appendChild(body);
  return wrapper;
}

const MapClusterLayer: React.FC<MapClusterLayerProps> = ({
  items,
  clusterMode,
  colorBy,
  fallbackCabangLabel,
  onSelectItem,
  onNavigateToItem,
  onExpandClusterToPoints,
}) => {
  const { map, mapReady, styleVersion } = useMapLibre();
  const [zoom, setZoom] = useState<number>(() => {
    try {
      return map ? map.getZoom() : 11;
    } catch {
      return 11;
    }
  });

  const onSelectRef = useRef(onSelectItem);
  onSelectRef.current = onSelectItem;
  const onNavigateRef = useRef(onNavigateToItem);
  onNavigateRef.current = onNavigateToItem;
  const onExpandRef = useRef(onExpandClusterToPoints);
  onExpandRef.current = onExpandClusterToPoints;

  const activePopupRef = useRef<{ popup: maplibregl.Popup; root: Root } | null>(null);

  useEffect(() => {
    if (!map || !mapReady) return;
    setZoom(map.getZoom());
    const handleZoomEnd = () => {
      setZoom(map.getZoom());
    };
    map.on('zoomend', handleZoomEnd);
    return () => {
      map.off('zoomend', handleZoomEnd);
    };
  }, [map, mapReady]);

  const { clusters, singles } = useMemo(() => {
    if (clusterMode === 'none') {
      return { clusters: [] as MapClusterNode<ClusterMapItem>[], singles: items };
    }
    if (clusterMode === 'kecamatan' || clusterMode === 'zona') {
      return clusterByTerritory(items, clusterMode);
    }
    if (zoom >= 15) {
      return { clusters: [] as MapClusterNode<ClusterMapItem>[], singles: items };
    }
    const radiusPx = zoom <= 10 ? 74 : zoom <= 12 ? 62 : zoom === 13 ? 48 : 34;
    return clusterByCoordinateGrid(items, zoom, radiusPx);
  }, [items, clusterMode, zoom]);

  const closeActivePopup = () => {
    if (activePopupRef.current) {
      const prev = activePopupRef.current;
      activePopupRef.current = null;
      try {
        prev.popup.remove();
      } catch {
        // Ignore
      }
      window.setTimeout(() => {
        try {
          prev.root.unmount();
        } catch {
          // Ignore
        }
      }, 0);
    }
  };

  // Sync Territorial Zone Rings (GeoJSON source + fill/line layers)
  useEffect(() => {
    if (!map || !mapReady) return;

    const sourceId = 'caruban-zone-rings-src';
    const fillLayerId = 'caruban-zone-rings-fill';
    const lineLayerId = 'caruban-zone-rings-line';

    const features =
      clusterMode === 'kecamatan' || clusterMode === 'zona'
        ? clusters.map((cluster) => {
            const dominantColor =
              colorBy === 'akreditasi'
                ? cluster.accreditationCounts.A > 0
                  ? ACCREDITATION_META.A.colorHex
                  : cluster.accreditationCounts.B > 0
                    ? ACCREDITATION_META.B.colorHex
                    : cluster.accreditationCounts.C > 0
                      ? ACCREDITATION_META.C.colorHex
                      : cluster.accreditationCounts.Proses > 0
                        ? ACCREDITATION_META.Proses.colorHex
                        : '#0ea5e9'
                : '#10b981';
            return {
              type: 'Feature' as const,
              properties: { color: dominantColor },
              geometry: {
                type: 'Polygon' as const,
                coordinates: [buildGeoJsonCirclePolygon(cluster.lat, cluster.lng, cluster.radiusMeters)],
              },
            };
          })
        : [];

    const geojson = {
      type: 'FeatureCollection' as const,
      features,
    };

    try {
      const existingSource = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (existingSource) {
        existingSource.setData(geojson);
      } else {
        map.addSource(sourceId, { type: 'geojson', data: geojson });
        map.addLayer({
          id: fillLayerId,
          type: 'fill',
          source: sourceId,
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': 0.08,
          },
        });
        map.addLayer({
          id: lineLayerId,
          type: 'line',
          source: sourceId,
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 1.5,
            'line-opacity': 0.48,
          },
        });
      }
    } catch {
      // Style may be mid-transition; styleVersion effect will re-trigger
    }
  }, [map, mapReady, styleVersion, clusters, clusterMode, colorBy]);

  // Render Cluster & Single HTML Markers
  useEffect(() => {
    if (!map || !mapReady) return;

    const markers: maplibregl.Marker[] = [];

    const openReactPopup = (lngLat: [number, number], content: React.ReactNode, maxWidth = '320px') => {
      closeActivePopup();
      const container = document.createElement('div');
      const root = createRoot(container);
      root.render(content);

      const popup = new maplibregl.Popup({
        offset: 16,
        maxWidth,
        closeButton: true,
        closeOnClick: true,
      })
        .setLngLat(lngLat)
        .setDOMContent(container)
        .addTo(map);

      popup.on('close', () => {
        if (activePopupRef.current?.popup === popup) {
          activePopupRef.current = null;
        }
        window.setTimeout(() => {
          try {
            root.unmount();
          } catch {
            // Ignore
          }
        }, 0);
      });

      activePopupRef.current = { popup, root };
    };

    const handleZoomCluster = (cluster: MapClusterNode<ClusterMapItem>) => {
      closeActivePopup();
      if (clusterMode === 'kecamatan' || clusterMode === 'zona') {
        onExpandRef.current?.(cluster);
      }
      const [[minLat, minLng], [maxLat, maxLng]] = cluster.bounds;
      map.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        {
          padding: 56,
          maxZoom: 15,
          duration: 650,
        }
      );
    };

    // Cluster markers
    for (const cluster of clusters) {
      const { html, size } = buildClusterDonutHtml(cluster, colorBy);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'cursor-pointer transition-transform duration-150 hover:scale-105 focus:outline-none';
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.setAttribute('aria-label', `Klaster ${cluster.label} (${cluster.count} titik)`);
      el.innerHTML = html;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        openReactPopup(
          [cluster.lng, cluster.lat],
          <div className="p-1 min-w-[248px] max-w-[295px] space-y-2.5 text-zinc-900 dark:text-zinc-100">
            <div className="flex items-start justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2 pr-5">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Klaster {cluster.subtitle}
                </p>
                <h3 className="font-black text-sm leading-snug truncate">{cluster.label}</h3>
                <p className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {cluster.lat.toFixed(4)}, {cluster.lng.toFixed(4)}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-block px-2 py-0.5 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-black tabular-nums">
                  {cluster.count} Titik
                </span>
                {cluster.avgScore !== null && (
                  <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                    Rata-rata: {cluster.avgScore}
                  </p>
                )}
              </div>
            </div>

            {colorBy === 'akreditasi' ? (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Distribusi Status Akreditasi
                </p>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  {ACCREDITATION_ORDER.map((grade) => {
                    const val = cluster.accreditationCounts[grade];
                    const meta = ACCREDITATION_META[grade];
                    return (
                      <div
                        key={grade}
                        className="flex items-center justify-between px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: meta.colorHex }}
                          />
                          {meta.shortLabel}
                        </span>
                        <span className="font-black tabular-nums">{val}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <div className="px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/25 text-center">
                  <p className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">Aktif</p>
                  <p className="font-black tabular-nums">{cluster.kepengurusanCounts.aktif}</p>
                </div>
                <div className="px-2 py-1 rounded bg-amber-500/10 border border-amber-500/25 text-center">
                  <p className="text-[9px] font-bold text-amber-600 dark:text-amber-400">Non Aktif</p>
                  <p className="font-black tabular-nums">{cluster.kepengurusanCounts.nonAktif}</p>
                </div>
                <div className="px-2 py-1 rounded bg-zinc-500/10 border border-zinc-500/25 text-center">
                  <p className="text-[9px] font-bold text-zinc-500 dark:text-zinc-400">Belum Ada</p>
                  <p className="font-black tabular-nums">{cluster.kepengurusanCounts.belumAda}</p>
                </div>
              </div>
            )}

            <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
              {cluster.items.slice(0, 5).map((unit) => {
                const grade: AccreditationGradeKey = unit.akreditasiGrade || 'Belum';
                const accMeta = ACCREDITATION_META[grade];
                return (
                  <button
                    key={`citem-${unit.id}`}
                    type="button"
                    onClick={() => {
                      closeActivePopup();
                      onSelectRef.current(unit);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded bg-zinc-50 dark:bg-zinc-900 hover:bg-emerald-500/10 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-[10px] cursor-pointer transition-colors"
                  >
                    <span className="font-bold truncate">{unit.nama}</span>
                    {unit.jenjang === 'PK' ? (
                      <span
                        className="px-1.5 py-0.5 rounded text-[9px] font-black text-white shrink-0"
                        style={{ backgroundColor: accMeta.colorHex }}
                      >
                        {accMeta.shortLabel}
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold text-zinc-500 dark:text-zinc-400 shrink-0">
                        {unit.jenjang}
                      </span>
                    )}
                  </button>
                );
              })}
              {cluster.items.length > 5 && (
                <p className="text-[10px] text-center text-zinc-500 dark:text-zinc-400 font-medium pt-0.5">
                  +{cluster.items.length - 5} unit lainnya dalam klaster ini
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleZoomCluster(cluster)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              Zoom &amp; Buka Klaster ({cluster.count})
            </button>
          </div>
        );
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([cluster.lng, cluster.lat])
        .addTo(map);
      markers.push(marker);
    }

    // Individual markers with custom HTML + pulse on key nodes
    const allowPulse = singles.length <= 60;
    for (const loc of singles) {
      const el = createSingleMarkerElement(loc, colorBy, allowPulse);
      const badgeStyle = getStatusPillClass(loc.kepengurusanStatus);
      const grade: AccreditationGradeKey = loc.akreditasiGrade || 'Belum';
      const accMeta = ACCREDITATION_META[grade];

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectRef.current(loc);
        openReactPopup(
          [loc.lng, loc.lat],
          <div className="p-1 min-w-[225px] max-w-[280px] space-y-2 text-zinc-900 dark:text-zinc-100">
            <div className="flex items-center justify-between gap-2 flex-wrap pr-5">
              <span
                className="px-2 py-0.5 rounded text-[10px] font-black text-white uppercase"
                style={{ backgroundColor: JENJANG_META[loc.jenjang].colorHex }}
              >
                {loc.jenjang} {loc.organisasi || fallbackCabangLabel}
              </span>
              <span
                className={cn(
                  'px-2 py-0.5 rounded text-[9px] font-black uppercase border inline-flex items-center gap-1',
                  badgeStyle.pill
                )}
              >
                <span className={cn('w-1.5 h-1.5 rounded-full', badgeStyle.dot)} />
                {loc.status}
              </span>
            </div>

            <h3 className="font-bold text-sm leading-snug">{loc.nama}</h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug">{loc.alamat}</p>

            {loc.jenjang === 'PK' && (
              <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-[10px]">
                <span className="font-bold">Akreditasi CORE:</span>
                <span
                  className="px-2 py-0.5 rounded text-[9px] font-black text-white"
                  style={{ backgroundColor: accMeta.colorHex }}
                >
                  {accMeta.label}
                  {typeof loc.akreditasiScore === 'number' ? ` (${loc.akreditasiScore.toFixed(1)})` : ''}
                </span>
              </div>
            )}

            <p className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
              {loc.zona} · {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
              {loc.jenjang === 'Anggota'
                ? loc.namaKetua
                  ? ` · ${loc.namaKetua}`
                  : ' · Kader / Anggota'
                : loc.hasKepengurusan
                  ? `${loc.namaKetua ? ` · Ketua: ${loc.namaKetua}` : ''}`
                  : ' · Belum ada di DB Pimpinan'}
            </p>

            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  closeActivePopup();
                  onSelectRef.current(loc);
                }}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                {loc.jenjang === 'PAC' ? 'Detail & PR/PK' : 'Lihat Detail'}
              </button>
              {onNavigateRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    closeActivePopup();
                    onNavigateRef.current?.(loc);
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  Rute ke Sini
                </button>
              )}
            </div>
          </div>
        );
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([loc.lng, loc.lat])
        .addTo(map);
      markers.push(marker);
    }

    return () => {
      closeActivePopup();
      markers.forEach((m) => m.remove());
    };
  }, [map, mapReady, clusters, singles, colorBy, clusterMode, fallbackCabangLabel]);

  return null;
};

export default React.memo(MapClusterLayer);
