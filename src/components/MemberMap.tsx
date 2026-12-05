import React, { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { createRoot, type Root } from 'react-dom/client';
import MapComponent, { useMapLibre } from './MapComponent';
import { resolveEntityCoordinates } from '../utils/coordinateSync';

interface MemberMapProps {
  members: any[];
}

const MemberMarkersLayer: React.FC<{ members: any[] }> = ({ members }) => {
  const { map, mapReady } = useMapLibre();
  const activePopupRef = useRef<{ popup: maplibregl.Popup; root: Root } | null>(null);

  useEffect(() => {
    if (!map || !mapReady) return;

    const closePopup = () => {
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

    const markers = members.map((member) => {
      const lat = Number(member.lat);
      const lng = Number(member.lng);

      const wrapper = document.createElement('button');
      wrapper.type = 'button';
      wrapper.className = 'group relative flex items-center justify-center cursor-pointer focus:outline-none';
      wrapper.style.width = '34px';
      wrapper.style.height = '34px';
      wrapper.setAttribute('aria-label', member.namaLengkap || 'Lokasi Anggota');

      const pulse = document.createElement('span');
      pulse.className = 'absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-35 pointer-events-none';

      const dot = document.createElement('span');
      dot.className =
        'relative w-7 h-7 rounded-full bg-emerald-600 border-2 border-white text-white font-black text-[10px] flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-110';
      dot.textContent = (member.namaLengkap || 'A').charAt(0).toUpperCase();

      wrapper.appendChild(pulse);
      wrapper.appendChild(dot);

      wrapper.addEventListener('click', (e) => {
        e.stopPropagation();
        closePopup();

        const container = document.createElement('div');
        const root = createRoot(container);
        root.render(
          <div className="p-2 flex flex-col items-center gap-3 min-w-[180px] text-zinc-900 dark:text-zinc-100">
            {(member.fotoUrl || member.foto) ? (
              <div className="w-20 h-20 rounded-2xl overflow-hidden border-2 border-emerald-500/20 shadow-md">
                <img
                  src={member.fotoUrl || member.foto}
                  alt={member.namaLengkap}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-black text-xl border-2 border-emerald-500/20 shadow-md">
                {(member.namaLengkap || '').charAt(0)}
              </div>
            )}
            <div className="text-center space-y-1">
              <h3 className="font-black text-sm tracking-tight leading-tight">{member.namaLengkap}</h3>
              <div className="flex flex-col gap-0.5">
                <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                  {member.statusPimpinan}
                </span>
                <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 tracking-tight">
                  {member.domisili || member.alamatLengkap || 'Kabupaten Cirebon'}
                </span>
              </div>
            </div>
          </div>
        );

        const popup = new maplibregl.Popup({ offset: 18, maxWidth: '240px' })
          .setLngLat([lng, lat])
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
      });

      return new maplibregl.Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map);
    });

    return () => {
      closePopup();
      markers.forEach((m) => m.remove());
    };
  }, [map, mapReady, members]);

  return null;
};

const MemberMap: React.FC<MemberMapProps> = ({ members }) => {
  const validMembers = useMemo(() => {
    return (members || [])
      .filter(Boolean)
      .map((m, idx) => {
        const resolved = resolveEntityCoordinates({
          primaryLat: m.lat,
          primaryLng: m.lng,
          kecamatan: m.kecamatan,
          alamat: m.domisili || m.alamatLengkap,
          organisasi: m.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
          fallbackSeed: `member-${m.id || m.nomorIndukAnggota || idx}`,
          fallbackRadiusDeg: 0.008,
        });
        return {
          ...m,
          lat: resolved.lat,
          lng: resolved.lng,
        };
      })
      .filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
  }, [members]);

  if (validMembers.length === 0) {
    return (
      <div className="h-96 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-[32px] flex flex-col items-center justify-center text-zinc-400 gap-4">
        <div className="w-16 h-16 bg-emerald-500/10 rounded-2xl flex items-center justify-center shadow-sm">
          <div className="w-6 h-6 bg-emerald-500 rounded-full opacity-30" />
        </div>
        <p className="text-xs font-bold uppercase tracking-widest">Tidak ada lokasi tersedia</p>
      </div>
    );
  }

  return (
    <div className="relative group">
      <div className="absolute inset-0 bg-emerald-600/5 blur-3xl rounded-[32px] -z-10 group-hover:bg-emerald-600/10 transition-all duration-500"></div>
      <div className="h-[600px] w-full rounded-[32px] border border-[var(--border-main)] shadow-xl overflow-hidden z-0">
        <MapComponent
          locations={validMembers.map((m) => ({ lat: Number(m.lat), lng: Number(m.lng) }))}
        >
          <MemberMarkersLayer members={validMembers} />
        </MapComponent>
      </div>
    </div>
  );
};

export default MemberMap;
