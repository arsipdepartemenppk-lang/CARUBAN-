import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import MapComponent, { MapFocusAction, useMapLibre } from './MapComponent';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  reverseGeocode,
} from '../utils/coordinateSync';
import { Loader2, Search } from 'lucide-react';

interface MapPickerProps {
  lat?: number;
  lng?: number;
  onChange: (lat: number, lng: number, resolvedAddress?: string) => void;
  zoom?: number;
  heightClassName?: string;
  enableReverseGeocode?: boolean;
}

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

const MapPicker: React.FC<MapPickerProps> = ({
  lat,
  lng,
  onChange,
  zoom,
  heightClassName = 'h-64',
  enableReverseGeocode = true,
}) => {
  const hasValid = isValidLatLng(lat, lng);
  const [position, setPosition] = useState<[number, number] | null>(
    hasValid ? [Number(lat), Number(lng)] : null
  );
  const [focusAction, setFocusAction] = useState<MapFocusAction | null>(null);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
  const [addressQuery, setAddressQuery] = useState('');
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);

  const lastClickedRef = useRef<[number, number] | null>(null);
  const isFirstRenderRef = useRef(true);
  const defaultCenter: [number, number] = [DEFAULT_CIREBON_LAT, DEFAULT_CIREBON_LNG];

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
      zoom ?? (isDefaultCirebonPlaceholder(nextLat, nextLng) ? 12 : 15);
    setFocusAction({
      center: [nextLat, nextLng],
      zoom: targetZoom,
      nonce: Date.now(),
    });
  }, [lat, lng, zoom]);

  const handlePickLocation = async (pickedLat: number, pickedLng: number) => {
    const roundedLat = Number(pickedLat.toFixed(6));
    const roundedLng = Number(pickedLng.toFixed(6));
    lastClickedRef.current = [roundedLat, roundedLng];
    setPosition([roundedLat, roundedLng]);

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

  const handleSearchAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressQuery.trim()) return;
    setIsSearchingAddress(true);
    try {
      const res = await fetch('/api/maps/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addressQuery }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && isValidLatLng(data.lat, data.lng)) {
          const newLat = Number(data.lat);
          const newLng = Number(data.lng);
          setFocusAction({
            center: [newLat, newLng],
            zoom: 16,
            nonce: Date.now(),
          });
          await handlePickLocation(newLat, newLng);
        }
      }
    } finally {
      setIsSearchingAddress(false);
    }
  };

  const initialZoom =
    zoom ??
    (position && !isDefaultCirebonPlaceholder(position[0], position[1]) ? 15 : 12);

  return (
    <div className="space-y-2">
      {enableReverseGeocode && (
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={addressQuery}
              onChange={(e) => setAddressQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearchAddress(e as any);
                }
              }}
              placeholder="Ketik nama tempat/jalan untuk cari lokasi..."
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="button"
            onClick={handleSearchAddress}
            disabled={isSearchingAddress || isResolvingAddress}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isSearchingAddress ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            <span>Cari</span>
          </button>
        </div>
      )}

      <div className={`${heightClassName} w-full rounded-2xl overflow-hidden border border-[var(--border-main)] relative z-0`}>
        <MapComponent
          center={position || defaultCenter}
          zoom={initialZoom}
          focusAction={focusAction}
          compactControls
          onMapClick={(clickedLat, clickedLng) => {
            handlePickLocation(clickedLat, clickedLng);
          }}
        >
          <PickerPinLayer position={position} />
        </MapComponent>

        {position && (
          <div className="pointer-events-none absolute top-2 left-2 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 border border-slate-200/80 dark:border-white/15 shadow-sm z-[450] flex items-center gap-1.5">
            {isResolvingAddress && <Loader2 size={11} className="animate-spin" />}
            <span>{position[0].toFixed(5)}, {position[1].toFixed(5)}</span>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md text-[10px] font-bold text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/15 shadow-md z-[450] whitespace-nowrap">
          {isResolvingAddress ? 'Menyesuaikan alamat otomatis...' : 'Klik pada peta atau cari tempat untuk menyesuaikan pin lokasi'}
        </div>
      </div>
    </div>
  );
};

export default React.memo(MapPicker);
