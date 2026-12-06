import {
  IPNU_ZONES,
  IPPNU_ZONES,
  SHARED_PC_SECRETARIAT_ADDRESS,
  type ZoneDefinition,
} from '../constants/zones';

export type JenjangKepengurusan = 'PC' | 'PAC' | 'Ranting' | 'PK' | 'Anggota';

export const JENJANG_META: Record<
  JenjangKepengurusan,
  {
    code: JenjangKepengurusan;
    label: string;
    shortLabel: string;
    description: string;
    colorHex: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
  }
> = {
  PC: {
    code: 'PC',
    label: 'Pimpinan Cabang (PC)',
    shortLabel: 'PC (Cabang)',
    description: 'Tingkat Kabupaten Cirebon',
    colorHex: '#10b981',
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/30',
  },
  PAC: {
    code: 'PAC',
    label: 'Pimpinan Anak Cabang (PAC)',
    shortLabel: 'PAC (Kecamatan)',
    description: 'Tingkat Kecamatan (40 PAC)',
    colorHex: '#3b82f6',
    badgeBg: 'bg-blue-500/15',
    badgeText: 'text-blue-400',
    badgeBorder: 'border-blue-500/30',
  },
  Ranting: {
    code: 'Ranting',
    label: 'Pimpinan Ranting (PR)',
    shortLabel: 'Ranting (Desa/Kel.)',
    description: 'Tingkat Desa / Kelurahan',
    colorHex: '#f59e0b',
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/30',
  },
  PK: {
    code: 'PK',
    label: 'Pimpinan Komisariat (PK)',
    shortLabel: 'PK (Sekolah/Pesantren)',
    description: 'Tingkat Sekolah, Madrasah & Pesantren',
    colorHex: '#14b8a6',
    badgeBg: 'bg-teal-500/15',
    badgeText: 'text-teal-400',
    badgeBorder: 'border-teal-500/30',
  },
  Anggota: {
    code: 'Anggota',
    label: 'Anggota & Kader',
    shortLabel: 'Anggota',
    description: 'Domisili Anggota & Kader IPNU-IPPNU',
    colorHex: '#6366f1',
    badgeBg: 'bg-indigo-500/15',
    badgeText: 'text-indigo-400',
    badgeBorder: 'border-indigo-500/30',
  },
};

export const KECAMATAN_COORDINATES: Record<string, { lat: number; lng: number }> = {
  ARJAWINANGUN: { lat: -6.6435, lng: 108.409 },
  ASTANAJAPURA: { lat: -6.794, lng: 108.6225 },
  BABAKAN: { lat: -6.8575, lng: 108.716 },
  BEBER: { lat: -6.817, lng: 108.5185 },
  CILEDUG: { lat: -6.901, lng: 108.742 },
  CIWARINGIN: { lat: -6.6795, lng: 108.3785 },
  DEPOK: { lat: -6.7165, lng: 108.4585 },
  DUKUPUNTANG: { lat: -6.762, lng: 108.414 },
  GEBANG: { lat: -6.8185, lng: 108.7385 },
  GEGESIK: { lat: -6.5975, lng: 108.407 },
  GEMPOL: { lat: -6.7175, lng: 108.404 },
  GREGED: { lat: -6.818, lng: 108.567 },
  GUNUNGJATI: { lat: -6.6635, lng: 108.545 },
  JAMBLANG: { lat: -6.6955, lng: 108.451 },
  KALIWEDI: { lat: -6.578, lng: 108.368 },
  KAPETAKAN: { lat: -6.5495, lng: 108.49 },
  KARANGSEMBUNG: { lat: -6.8415, lng: 108.659 },
  KARANGWARENG: { lat: -6.8675, lng: 108.685 },
  KEDAWUNG: { lat: -6.7124, lng: 108.5356 },
  KLANGENAN: { lat: -6.687, lng: 108.436 },
  LEMAHABANG: { lat: -6.8275, lng: 108.6345 },
  LOSARI: { lat: -6.835, lng: 108.812 },
  MUNDU: { lat: -6.7425, lng: 108.591 },
  PABEDILAN: { lat: -6.875, lng: 108.747 },
  PABUARAN: { lat: -6.9055, lng: 108.7115 },
  PALIMANAN: { lat: -6.7045, lng: 108.4255 },
  PANGENAN: { lat: -6.7875, lng: 108.665 },
  PANGURAGAN: { lat: -6.62, lng: 108.448 },
  PASALEMAN: { lat: -6.9255, lng: 108.7245 },
  PLERED: { lat: -6.7042, lng: 108.5068 },
  PLUMBON: { lat: -6.7025, lng: 108.4695 },
  SEDONG: { lat: -6.8425, lng: 108.598 },
  SUMBER: { lat: -6.7605, lng: 108.481 },
  SURANENGGALA: { lat: -6.625, lng: 108.518 },
  SUSUKAN: { lat: -6.631, lng: 108.3595 },
  SUSUKANLEBAK: { lat: -6.8445, lng: 108.6175 },
  TALUN: { lat: -6.7625, lng: 108.521 },
  TENGAHTANI: { lat: -6.7082, lng: 108.5245 },
  WALED: { lat: -6.9125, lng: 108.698 },
  WERU: { lat: -6.7077, lng: 108.5067 },
};

const normalizeKecKey = (raw?: string): string => {
  if (!raw) return '';
  return raw.toUpperCase().replace(/[^A-Z]/g, '');
};

export function getZonesByOrganisasi(organisasi: 'IPNU' | 'IPPNU'): ZoneDefinition[] {
  return organisasi === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
}

export function resolveKecamatanInfo(
  kecamatan?: string,
  organisasi: 'IPNU' | 'IPPNU' = 'IPNU',
  customZones?: ZoneDefinition[]
): {
  lat: number;
  lng: number;
  zona: string;
  koorzon: string;
  zoneWilayah: string;
  zoneAlamat: string;
  kecamatanLabel: string;
} {
  const key = normalizeKecKey(kecamatan);
  const coords = KECAMATAN_COORDINATES[key] || { lat: -6.7372, lng: 108.5507 };
  const zones =
    customZones && customZones.length > 0 ? customZones : getZonesByOrganisasi(organisasi);

  const zoneObj = zones.find((z) =>
    z.kecamatan.some((k) => normalizeKecKey(k) === key)
  );

  return {
    lat: coords.lat,
    lng: coords.lng,
    zona: zoneObj?.zona || 'Zona 1',
    koorzon: zoneObj?.koorzon || 'Koordinator Zona',
    zoneWilayah: zoneObj?.wilayah || 'Kabupaten Cirebon',
    zoneAlamat: zoneObj?.alamat || SHARED_PC_SECRETARIAT_ADDRESS,
    kecamatanLabel: kecamatan || 'Kabupaten Cirebon',
  };
}

/**
 * Deterministic spiral micro-offset so units inside the same kecamatan do not overlap on one pixel.
 */
export function deterministicOffset(
  baseLat: number,
  baseLng: number,
  seed: string,
  radiusDeg = 0.011
): { lat: number; lng: number } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const angle = ((hash % 360) * Math.PI) / 180;
  const distFactor = 0.35 + ((hash % 100) / 100) * 0.65;
  return {
    lat: Number((baseLat + Math.sin(angle) * radiusDeg * distFactor).toFixed(5)),
    lng: Number((baseLng + Math.cos(angle) * radiusDeg * distFactor).toFixed(5)),
  };
}

export function normalizeJenjang(raw?: string | null): JenjangKepengurusan {
  const val = (raw || '').trim().toUpperCase();
  if (val === 'PC' || val.includes('PIMPINAN CABANG')) return 'PC';
  if (val === 'PAC' || val.includes('ANAK CABANG')) return 'PAC';
  if (val === 'PR' || val === 'RANTING' || val.includes('PIMPINAN RANTING')) return 'Ranting';
  return 'PK';
}
