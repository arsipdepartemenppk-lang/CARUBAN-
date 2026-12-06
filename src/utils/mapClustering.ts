export type AccreditationGradeKey = 'A' | 'B' | 'C' | 'D' | 'Proses' | 'Belum';

export type MapClusterMode = 'coordinate' | 'kecamatan' | 'zona' | 'none';

export interface AccreditationMeta {
  key: AccreditationGradeKey;
  shortLabel: string;
  label: string;
  colorHex: string;
  badgeClasses: string;
  dotClass: string;
  description: string;
}

export const ACCREDITATION_ORDER: AccreditationGradeKey[] = [
  'A',
  'B',
  'C',
  'D',
  'Proses',
  'Belum',
];

export const ACCREDITATION_META: Record<AccreditationGradeKey, AccreditationMeta> = {
  A: {
    key: 'A',
    shortLabel: 'Grade A',
    label: 'Terakreditasi A (Unggul)',
    colorHex: '#10b981',
    badgeClasses: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    dotClass: 'bg-emerald-500',
    description: 'Skor CORE >= 90 · Mandiri & Unggul',
  },
  B: {
    key: 'B',
    shortLabel: 'Grade B',
    label: 'Terakreditasi B (Baik)',
    colorHex: '#0ea5e9',
    badgeClasses: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    dotClass: 'bg-sky-500',
    description: 'Skor CORE 75 - 89.9 · Berkembang Baik',
  },
  C: {
    key: 'C',
    shortLabel: 'Grade C',
    label: 'Terakreditasi C (Cukup)',
    colorHex: '#f59e0b',
    badgeClasses: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-500',
    description: 'Skor CORE 60 - 74.9 · Perlu Penguatan',
  },
  D: {
    key: 'D',
    shortLabel: 'Grade D',
    label: 'Terakreditasi D (Binaan)',
    colorHex: '#ef4444',
    badgeClasses: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    dotClass: 'bg-rose-500',
    description: 'Skor CORE < 60 · Prioritas Pendampingan',
  },
  Proses: {
    key: 'Proses',
    shortLabel: 'Proses',
    label: 'Dalam Proses Akreditasi',
    colorHex: '#6366f1',
    badgeClasses: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    dotClass: 'bg-indigo-500',
    description: 'Draft / Diajukan / Dalam Bimbingan CORE',
  },
  Belum: {
    key: 'Belum',
    shortLabel: 'Belum',
    label: 'Belum Terakreditasi',
    colorHex: '#64748b',
    badgeClasses: 'bg-slate-500/12 text-slate-600 dark:text-zinc-400 border-slate-400/25 dark:border-zinc-700',
    dotClass: 'bg-slate-400',
    description: 'Belum memiliki asesmen akreditasi CORE',
  },
};

export interface ClusterablePoint {
  id: string;
  nama: string;
  jenjang: 'PC' | 'PAC' | 'Ranting' | 'PK' | 'Anggota';
  organisasi?: string;
  kecamatan?: string;
  zona: string;
  lat: number;
  lng: number;
  kepengurusanStatus: 'Aktif' | 'Non Aktif' | 'Belum Ada Kepengurusan';
  akreditasiGrade?: AccreditationGradeKey;
  akreditasiScore?: number;
}

export interface MapClusterNode<T extends ClusterablePoint = ClusterablePoint> {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  bounds: [[number, number], [number, number]];
  items: T[];
  count: number;
  pkCount: number;
  accreditedCount: number;
  avgScore: number | null;
  accreditationCounts: Record<AccreditationGradeKey, number>;
  kepengurusanCounts: {
    aktif: number;
    nonAktif: number;
    belumAda: number;
  };
  kecamatanList: string[];
  zonaList: string[];
  radiusMeters: number;
}

/**
 * Projects lat/lng to Web Mercator world pixel coordinates at a given zoom level.
 */
function projectLatLng(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function summarizeCluster<T extends ClusterablePoint>(
  id: string,
  items: T[],
  explicitLabel?: string,
  explicitSubtitle?: string
): MapClusterNode<T> {
  let sumLat = 0;
  let sumLng = 0;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  const accreditationCounts: Record<AccreditationGradeKey, number> = {
    A: 0,
    B: 0,
    C: 0,
    D: 0,
    Proses: 0,
    Belum: 0,
  };
  const kepengurusanCounts = {
    aktif: 0,
    nonAktif: 0,
    belumAda: 0,
  };
  const kecamatanSet = new Set<string>();
  const zonaSet = new Set<string>();

  let pkCount = 0;
  let accreditedCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const item of items) {
    sumLat += item.lat;
    sumLng += item.lng;
    if (item.lat < minLat) minLat = item.lat;
    if (item.lat > maxLat) maxLat = item.lat;
    if (item.lng < minLng) minLng = item.lng;
    if (item.lng > maxLng) maxLng = item.lng;

    if (item.kecamatan) kecamatanSet.add(item.kecamatan);
    if (item.zona) zonaSet.add(item.zona);

    if (item.kepengurusanStatus === 'Aktif') kepengurusanCounts.aktif += 1;
    else if (item.kepengurusanStatus === 'Non Aktif') kepengurusanCounts.nonAktif += 1;
    else kepengurusanCounts.belumAda += 1;

    if (item.jenjang === 'PK') {
      pkCount += 1;
    }

    const grade = item.akreditasiGrade || 'Belum';
    accreditationCounts[grade] += 1;
    if (grade === 'A' || grade === 'B' || grade === 'C' || grade === 'D') {
      accreditedCount += 1;
    }
    if (typeof item.akreditasiScore === 'number' && Number.isFinite(item.akreditasiScore)) {
      scoreSum += item.akreditasiScore;
      scoreCount += 1;
    }
  }

  const lat = sumLat / items.length;
  const lng = sumLng / items.length;

  let maxDistMeters = 650;
  for (const item of items) {
    const d = haversineMeters(lat, lng, item.lat, item.lng);
    if (d > maxDistMeters) maxDistMeters = d;
  }

  const kecamatanList = Array.from(kecamatanSet).sort();
  const zonaList = Array.from(zonaSet).sort();

  const label =
    explicitLabel ||
    (kecamatanList.length === 1
      ? `Kec. ${kecamatanList[0]}`
      : zonaList.length === 1
        ? `${zonaList[0]} (${kecamatanList.length} Kec.)`
        : `${kecamatanList.length || zonaList.length} Wilayah Cirebon`);

  const subtitle =
    explicitSubtitle ||
    (zonaList.length === 1
      ? zonaList[0]
      : zonaList.length > 1
        ? `${zonaList.length} Zona`
        : 'Kab. Cirebon');

  return {
    id,
    label,
    subtitle,
    lat,
    lng,
    bounds: [
      [minLat, minLng],
      [maxLat, maxLng],
    ],
    items,
    count: items.length,
    pkCount,
    accreditedCount,
    avgScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
    accreditationCounts,
    kepengurusanCounts,
    kecamatanList,
    zonaList,
    radiusMeters: Math.min(8500, Math.max(700, Math.round(maxDistMeters + 250))),
  };
}

/**
 * Spatial grid + distance clustering in Web Mercator pixel space at the active map zoom level.
 * Deterministic ordering prevents marker jitter while keeping cluster sizes accurate.
 */
export function clusterByCoordinateGrid<T extends ClusterablePoint>(
  items: T[],
  zoom: number,
  radiusPx = 64
): { clusters: MapClusterNode<T>[]; singles: T[] } {
  if (items.length === 0) return { clusters: [], singles: [] };

  const cellSize = Math.max(24, radiusPx);
  const grid = new Map<string, { item: T; x: number; y: number }[]>();

  const projected = items.map((item) => {
    const { x, y } = projectLatLng(item.lat, item.lng, zoom);
    return { item, x, y };
  });

  for (const entry of projected) {
    const cx = Math.floor(entry.x / cellSize);
    const cy = Math.floor(entry.y / cellSize);
    const cellKey = `${cx}:${cy}`;
    const list = grid.get(cellKey);
    if (list) list.push(entry);
    else grid.set(cellKey, [entry]);
  }

  // Merge adjacent cells if centroids are closer than radiusPx
  const visited = new Set<string>();
  const rawGroups: { item: T; x: number; y: number }[][] = [];

  for (const [key, entries] of grid.entries()) {
    if (visited.has(key)) continue;
    visited.add(key);

    const [cxStr, cyStr] = key.split(':');
    const cx = Number(cxStr);
    const cy = Number(cyStr);

    const group = [...entries];
    const seedX = group.reduce((s, e) => s + e.x, 0) / group.length;
    const seedY = group.reduce((s, e) => s + e.y, 0) / group.length;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const nKey = `${cx + dx}:${cy + dy}`;
        if (visited.has(nKey)) continue;
        const neighbor = grid.get(nKey);
        if (!neighbor) continue;

        const nx = neighbor.reduce((s, e) => s + e.x, 0) / neighbor.length;
        const ny = neighbor.reduce((s, e) => s + e.y, 0) / neighbor.length;
        const dist = Math.hypot(nx - seedX, ny - seedY);
        if (dist <= radiusPx * 0.92) {
          visited.add(nKey);
          group.push(...neighbor);
        }
      }
    }

    rawGroups.push(group);
  }

  const clusters: MapClusterNode<T>[] = [];
  const singles: T[] = [];

  rawGroups.forEach((group, idx) => {
    if (group.length === 1) {
      singles.push(group[0].item);
    } else {
      const groupItems = group.map((g) => g.item);
      clusters.push(summarizeCluster(`coord-${zoom}-${idx}-${groupItems[0].id}`, groupItems));
    }
  });

  return { clusters, singles };
}

/**
 * Territorial coordinate clustering grouped strictly by Kecamatan or Zona.
 */
export function clusterByTerritory<T extends ClusterablePoint>(
  items: T[],
  mode: 'kecamatan' | 'zona'
): { clusters: MapClusterNode<T>[]; singles: T[] } {
  if (items.length === 0) return { clusters: [], singles: [] };

  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const rawKey =
      mode === 'kecamatan'
        ? (item.kecamatan || 'KABUPATEN CIREBON').trim().toUpperCase()
        : (item.zona || 'Zona 1').trim();
    const list = grouped.get(rawKey);
    if (list) list.push(item);
    else grouped.set(rawKey, [item]);
  }

  const clusters: MapClusterNode<T>[] = [];
  const singles: T[] = [];

  grouped.forEach((groupItems, key) => {
    if (groupItems.length === 1 && mode === 'kecamatan') {
      singles.push(groupItems[0]);
      return;
    }
    const label =
      mode === 'kecamatan'
        ? key === 'KABUPATEN CIREBON'
          ? 'Kabupaten Cirebon'
          : `Kec. ${key.charAt(0) + key.slice(1).toLowerCase()}`
        : key;
    const subtitle =
      mode === 'kecamatan'
        ? groupItems[0]?.zona || 'Kab. Cirebon'
        : `${new Set(groupItems.map((i) => i.kecamatan).filter(Boolean)).size} Kecamatan`;
    clusters.push(summarizeCluster(`${mode}-${key}`, groupItems, label, subtitle));
  });

  clusters.sort((a, b) => b.count - a.count);
  return { clusters, singles };
}

/**
 * Generates an inline SVG donut ring cluster badge summarizing accreditation or status segments.
 */
export function buildClusterDonutHtml(
  cluster: MapClusterNode,
  colorBy: 'akreditasi' | 'kepengurusan'
): { html: string; size: number } {
  const count = cluster.count;
  const size = count >= 100 ? 54 : count >= 30 ? 48 : count >= 10 ? 42 : 38;
  const strokeWidth = 5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const segments: { value: number; color: string }[] =
    colorBy === 'akreditasi'
      ? [
          { value: cluster.accreditationCounts.A, color: ACCREDITATION_META.A.colorHex },
          { value: cluster.accreditationCounts.B, color: ACCREDITATION_META.B.colorHex },
          { value: cluster.accreditationCounts.C, color: ACCREDITATION_META.C.colorHex },
          { value: cluster.accreditationCounts.D, color: ACCREDITATION_META.D.colorHex },
          { value: cluster.accreditationCounts.Proses, color: ACCREDITATION_META.Proses.colorHex },
          { value: cluster.accreditationCounts.Belum, color: ACCREDITATION_META.Belum.colorHex },
        ]
      : [
          { value: cluster.kepengurusanCounts.aktif, color: '#10b981' },
          { value: cluster.kepengurusanCounts.nonAktif, color: '#f59e0b' },
          { value: cluster.kepengurusanCounts.belumAda, color: '#64748b' },
        ];

  const total = segments.reduce((acc, s) => acc + s.value, 0) || 1;
  let offset = 0;

  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s) => {
      const length = (s.value / total) * circumference;
      const arc = `<circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${s.color}" stroke-width="${strokeWidth}" stroke-dasharray="${length.toFixed(2)} ${circumference.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" stroke-linecap="butt" />`;
      offset += length;
      return arc;
    })
    .join('');

  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 6px 14px rgba(0,0,0,0.42));cursor:pointer;">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform:rotate(-90deg);">
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="#09090b" fill-opacity="0.92" stroke="#27272a" stroke-width="${strokeWidth}" />
        ${arcs}
      </svg>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#ffffff;font-family:system-ui,-apple-system,sans-serif;line-height:1;">
        <span style="font-size:${count >= 100 ? '12px' : '13px'};font-weight:900;font-variant-numeric:tabular-nums;">${count}</span>
      </div>
    </div>
  `;

  return { html, size };
}
