import React, { useState, useEffect, useMemo } from 'react';
import { collection, doc, getDocs, limit, orderBy, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  Map as MapIcon,
  Navigation,
  MapPin,
  Layers,
  Compass,
  X,
  BarChart3,
  Search,
  Building2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  CircleDashed,
  ArrowLeft,
  ChevronRight,
  Users,
  School,
  SlidersHorizontal,
  Edit3,
  Save,
  CopyCheck,
  Award,
  Crosshair,
  Network,
  Maximize2,
  Minimize2,
  Route,
  Car,
  Bike,
  Footprints,
  LocateFixed,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import * as maplibregl from 'maplibre-gl';
import MapComponent, { type MapFocusAction, useMapLibre } from '../components/MapComponent';
import MapClusterLayer, { type ClusterMapItem } from '../components/MapClusterLayer';
import MapRouteOverlay from '../components/MapRouteOverlay';
import MapPicker from '../components/MapPicker';
import { mapMasterPkDoc } from '../services/pkService';
import {
  extractKecamatanFromText,
  geocodeAddress,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  resolveEntityCoordinates,
  searchLocationCandidates,
  type GeocodePlaceResult,
} from '../utils/coordinateSync';
import {
  buildDirectFallbackRoute,
  fetchDirectOsrmRoute,
  type RouteComputationResult,
  type RouteStepItem,
  type RouteTravelMode,
} from '../utils/routeHelpers';
import { decryptMemberRecord } from '../utils/memberUserSync';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { authFetch } from '../utils/authFetch';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { isAdminOrDeveloper, isPengurusOrAbove, isPKOrAbove } from '../utils/rbac';
import {
  CoreEvaluationRecord,
  isVerifiedCoreStatus,
  normalizeEvaluationStatus,
} from '../constants/coreRules';
import {
  ACCREDITATION_META,
  ACCREDITATION_ORDER,
  AccreditationGradeKey,
  clusterByTerritory,
  MapClusterMode,
} from '../utils/mapClustering';
import { KECAMATAN_CIREBON, DESA_PER_KECAMATAN, SEKOLAH_PER_KECAMATAN } from '../data/cirebonWilayahData';
import {
  SHARED_PC_SECRETARIAT_ADDRESS,
  SHARED_PC_COORDS,
  type CabangZoneConfigDoc,
  type ZoneDefinition,
} from '../constants/zones';
import {
  JenjangKepengurusan,
  JENJANG_META,
  resolveKecamatanInfo,
  deterministicOffset,
  normalizeJenjang,
  getZonesByOrganisasi,
} from '../data/cirebonCoordinates';

export type KepengurusanStatusType = 'Aktif' | 'Non Aktif' | 'Belum Ada Kepengurusan';
export type CabangOrganisasi = 'IPNU' | 'IPPNU';

export interface KepengurusanLocation extends ClusterMapItem {
  id: string;
  nama: string;
  jenjang: JenjangKepengurusan;
  organisasi?: string;
  alamat: string;
  kecamatan?: string;
  zona: string;
  koorzon: string;
  namaKetua?: string;
  status: string;
  kepengurusanStatus: KepengurusanStatusType;
  hasKepengurusan: boolean;
  lat: number;
  lng: number;
  excellentRating?: number;
  jumlahAnggota?: number;
  noHp?: string;
  masaKhidmat?: string;
  logoUrl?: string;
  source: 'firestore' | 'wilayah';
  akreditasiGrade?: AccreditationGradeKey;
  akreditasiStatus?: string;
  akreditasiScore?: number;
  akreditasiPeriod?: string;
  akreditasiVerified?: boolean;
  tahapPembinaan?: string;
  schoolJenjang?: string;
  isApproximateCoords?: boolean;
  firestoreCol?: 'master_pk' | 'pimpinan' | 'members';
  firestoreId?: string;
  linkedPkDocId?: string;
  asalSekolah?: string;
  nia?: string;
}

const JENJANG_ORDER: JenjangKepengurusan[] = ['PC', 'PAC', 'Ranting', 'PK', 'Anggota'];
const PAGE_SIZE = 24;

const normalizeKey = (val?: string): string =>
  (val || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const cleanWords = (val?: string): string =>
  (val || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const stripPkPrefix = (val?: string): string =>
  normalizeKey(
    (val || '')
      .replace(/\b(pimpinan\s+komisariat|pk|ipnu|ippnu|bersama)\b/gi, ' ')
  );

const escapeRegex = (val: string) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matchesKecamatan = (
  rawKec?: string,
  rawNama?: string,
  targetKec?: string
): boolean => {
  const targetClean = cleanWords(targetKec);
  if (!targetClean) return false;
  const kecClean = cleanWords(rawKec);

  if (kecClean) {
    return (
      kecClean === targetClean ||
      normalizeKey(kecClean) === normalizeKey(targetClean)
    );
  }

  const namaClean = cleanWords(rawNama);
  if (!namaClean) return false;
  if (targetClean === 'susukan' && namaClean.includes('susukan lebak')) {
    return false;
  }
  return new RegExp(`\\b${escapeRegex(targetClean)}\\b`, 'i').test(namaClean);
};

const matchesCabangOrg = (rawOrg: string | undefined, cabang: CabangOrganisasi): boolean => {
  if (!rawOrg) return true;
  const tokens = rawOrg
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.includes(cabang) || tokens.includes('BERSAMA');
};

const normalizeDbStatus = (raw?: string): 'Aktif' | 'Non Aktif' => {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return 'Aktif';
  if (s.includes('non') || s.includes('vakum') || s.includes('tidak')) {
    return 'Non Aktif';
  }
  return 'Aktif';
};

const getStatusBadgeClasses = (statusCategory: KepengurusanStatusType) => {
  if (statusCategory === 'Aktif') {
    return {
      pill: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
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
    pill: 'bg-slate-500/12 text-slate-600 dark:text-zinc-400 border-slate-400/25 dark:border-zinc-700',
    dot: 'bg-slate-400 dark:bg-zinc-500',
  };
};

type TravelMode = RouteTravelMode;

interface RoutePoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
  kind: 'gps' | 'pc' | 'pimpinan' | 'anggota' | 'searched' | 'custom';
  alamat?: string;
  entity?: KepengurusanLocation;
}

type RouteStep = RouteStepItem;
type RouteData = RouteComputationResult;

const formatRouteDistance = (meters: number): string => {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
};

const formatRouteDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 mnt';
  if (seconds < 60) return '< 1 mnt';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} jam ${mins} mnt` : `${hours} jam`;
};

interface SearchedPinState extends GeocodePlaceResult {
  linkedEntity?: KepengurusanLocation;
}

const SearchedLocationPinLayer: React.FC<{ pin: SearchedPinState | null }> = ({ pin }) => {
  const { map, mapReady } = useMapLibre();

  useEffect(() => {
    if (!map || !mapReady || !pin) return;

    const el = document.createElement('div');
    el.className = 'relative flex items-center justify-center pointer-events-none';
    el.style.width = '38px';
    el.style.height = '38px';

    const ping = document.createElement('span');
    ping.className = 'absolute inset-0 rounded-full bg-rose-500 animate-ping opacity-55';

    const pinDot = document.createElement('span');
    pinDot.className =
      'relative w-6 h-6 rounded-full bg-rose-600 border-[3px] border-white shadow-xl flex items-center justify-center text-white text-[9px] font-black';
    pinDot.textContent = '★';

    el.appendChild(ping);
    el.appendChild(pinDot);

    const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([pin.lng, pin.lat])
      .addTo(map);

    return () => {
      marker.remove();
    };
  }, [map, mapReady, pin?.lat, pin?.lng]);

  return null;
};

const Maps: React.FC = () => {
  const { user, role } = useFirebase();
  const { showToast } = useToast();
  const [pkDocs, setPkDocs] = useState<any[]>([]);
  const [pimpinanDocs, setPimpinanDocs] = useState<any[]>([]);
  const [memberDocs, setMemberDocs] = useState<any[]>([]);
  const [coreEvalDocs, setCoreEvalDocs] = useState<CoreEvaluationRecord[]>([]);
  const [selectedCabang, setSelectedCabang] = useState<CabangOrganisasi>('IPNU');
  const [selectedItem, setSelectedItem] = useState<KepengurusanLocation | null>(null);
  const [parentItem, setParentItem] = useState<KepengurusanLocation | null>(null);
  const [activeJenjang, setActiveJenjang] = useState<'Semua' | JenjangKepengurusan>('Semua');
  const [activeStatusFilter, setActiveStatusFilter] = useState<'Semua' | KepengurusanStatusType>('Semua');
  const [activeAkreditasiFilter, setActiveAkreditasiFilter] = useState<'Semua' | AccreditationGradeKey>('Semua');
  const [activeZona, setActiveZona] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const [geoSearchResults, setGeoSearchResults] = useState<GeocodePlaceResult[]>([]);
  const [isGeoSearching, setIsGeoSearching] = useState(false);
  const [searchedLocationPin, setSearchedLocationPin] = useState<SearchedPinState | null>(null);
  const [isResolvingEntityId, setIsResolvingEntityId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('map');
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [clusterMode, setClusterMode] = useState<MapClusterMode>('coordinate');
  const [mapOrgScope, setMapOrgScope] = useState<'active' | 'all'>('active');
  const [clusterColorMode, setClusterColorMode] = useState<'auto' | 'akreditasi' | 'kepengurusan'>('auto');
  const [focusAction, setFocusAction] = useState<MapFocusAction | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [showAnalyticsDrawer, setShowAnalyticsDrawer] = useState(false);

  // In-app turn-by-turn routing state
  const [routeOrigin, setRouteOrigin] = useState<RoutePoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<KepengurusanLocation | null>(null);
  const [customOriginPoint, setCustomOriginPoint] = useState<RoutePoint | null>(null);
  const [customDestPoint, setCustomDestPoint] = useState<KepengurusanLocation | null>(null);
  const [routeSearchTarget, setRouteSearchTarget] = useState<'origin' | 'dest' | null>(null);
  const [routeSearchQuery, setRouteSearchQuery] = useState('');
  const [routeSearchResults, setRouteSearchResults] = useState<GeocodePlaceResult[]>([]);
  const [isSearchingRoutePlace, setIsSearchingRoutePlace] = useState(false);
  const routeReqSeqRef = React.useRef(0);
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [routeData, setRouteData] = useState<RouteData | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [showRouteHud, setShowRouteHud] = useState(false);
  const [showRouteSteps, setShowRouteSteps] = useState(false);
  const [isEditingRoute, setIsEditingRoute] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);

  // Zone drilldown panel state (shown whenever a specific Zone is clicked)
  const [zoneUnitTab, setZoneUnitTab] = useState<'Semua' | 'PAC' | 'Ranting' | 'PK'>('Semua');
  const [zoneUnitStatus, setZoneUnitStatus] = useState<'Semua' | KepengurusanStatusType>('Semua');
  const [zoneUnitSearch, setZoneUnitSearch] = useState('');

  // Drilldown modal filters for child PR & PK inside a PAC (or PAC inside PC)
  const [modalChildType, setModalChildType] = useState<'Semua' | 'Ranting' | 'PK'>('Semua');
  const [modalChildStatus, setModalChildStatus] = useState<'Semua' | KepengurusanStatusType>('Semua');
  const [modalChildSearch, setModalChildSearch] = useState('');

  // Config overrides from Firestore cabang_zone_config (IPNU & IPPNU)
  const [cabangConfigs, setCabangConfigs] = useState<Record<CabangOrganisasi, CabangZoneConfigDoc | null>>({
    IPNU: null,
    IPPNU: null,
  });

  // Admin editor modal state for PC Office Address & Koorzon sync
  const [isEditConfigOpen, setIsEditConfigOpen] = useState(false);
  const [editCabang, setEditCabang] = useState<CabangOrganisasi>('IPNU');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isGeocodingConfig, setIsGeocodingConfig] = useState(false);
  const [initialConfigAddress, setInitialConfigAddress] = useState('');
  const [hasManualConfigPin, setHasManualConfigPin] = useState(false);
  const [editForm, setEditForm] = useState<{
    namaLembaga: string;
    alamatKantor: string;
    lat: number;
    lng: number;
    namaKetua: string;
    instagramHandle: string;
    masaKhidmat: string;
    syncSameAddress: boolean;
    zones: {
      zona: string;
      koorzon: string;
      wilayah: string;
      alamat: string;
      kecamatanText: string;
    }[];
  } | null>(null);

  // Quick pin editor inside Detail Modal
  const [isEditingItemPin, setIsEditingItemPin] = useState(false);
  const [itemPinDraft, setItemPinDraft] = useState<{ lat: number; lng: number }>({
    lat: SHARED_PC_COORDS.lat,
    lng: SHARED_PC_COORDS.lng,
  });
  const [isGeocodingItemPin, setIsGeocodingItemPin] = useState(false);
  const [isSavingItemPin, setIsSavingItemPin] = useState(false);

  useEffect(() => {
    if (!isMapFullscreen) {
      document.body.style.overflow = '';
      return;
    }

    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !selectedItem) {
        setIsMapFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMapFullscreen, selectedItem]);

  const [mapReloadTick, setMapReloadTick] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const loadMapCollections = async () => {
      const tasks: Array<Promise<void>> = [
        getDocs(query(collection(db, 'master_pk'), limit(500)))
          .then((s) => {
            if (!cancelled) {
              setPkDocs(
                s.docs.map((d) => ({
                  ...mapMasterPkDoc(d.id, d.data()),
                  id: d.id,
                }))
              );
            }
          })
          .catch((error) => console.warn('Load error for master_pk:', error)),
        getDocs(query(collection(db, 'cabang_zone_config'), limit(10)))
          .then((s) => {
            if (cancelled) return;
            const next: Record<CabangOrganisasi, CabangZoneConfigDoc | null> = {
              IPNU: null,
              IPPNU: null,
            };
            s.docs.forEach((d) => {
              if (d.id === 'IPNU' || d.id === 'IPPNU') {
                next[d.id] = d.data() as CabangZoneConfigDoc;
              }
            });
            setCabangConfigs(next);
          })
          .catch((error) => console.warn('Load notice for cabang_zone_config:', error)),
      ];

      if (isPKOrAbove(role)) {
        tasks.push(
          getDocs(query(collection(db, 'pimpinan'), limit(350)))
            .then((s) => {
              if (cancelled) return;
              const parsed = s.docs.map((d) => {
                const raw = d.data();
                const item: any = { id: d.id, ...raw };
                if (raw._isEncrypted) {
                  ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
                    if (raw[f]) {
                      try {
                        item[f] = decryptData(raw[f]);
                      } catch {
                        // keep raw if decryption unavailable
                      }
                    }
                  });
                }
                return item;
              });
              setPimpinanDocs(parsed);
            })
            .catch((error) => console.warn('Load notice for pimpinan:', error)),
          getDocs(query(collection(db, 'core_evaluations'), orderBy('createdAt', 'desc'), limit(250)))
            .then((s) => {
              if (cancelled) return;
              setCoreEvalDocs(
                s.docs
                  .map((d) => ({ id: d.id, ...d.data() } as CoreEvaluationRecord))
                  .filter((ev) => !['PR', 'PAC', 'PC'].includes((ev.entityType || '').toUpperCase()))
              );
            })
            .catch((error) => console.warn('Load notice for core_evaluations:', error))
        );
      }

      const qMembers = isPKOrAbove(role)
        ? query(collection(db, 'members'), limit(350))
        : query(collection(db, 'members'), where('userId', '==', user.uid), limit(5));
      tasks.push(
        getDocs(qMembers)
          .then((s) => {
            if (cancelled) return;
            const parsedMembers = s.docs
              .map((d) => decryptMemberRecord(d.data(), d.id))
              .filter(Boolean);
            setMemberDocs(parsedMembers);
          })
          .catch((error) => console.warn('Load notice for members:', error))
      );

      await Promise.allSettled(tasks);
    };

    void loadMapCollections();
    return () => {
      cancelled = true;
    };
  }, [user, role, mapReloadTick]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [
    selectedCabang,
    mapOrgScope,
    activeJenjang,
    activeStatusFilter,
    activeAkreditasiFilter,
    activeZona,
    searchTerm,
  ]);

  const handleSelectCabang = (cabang: CabangOrganisasi) => {
    setSelectedCabang(cabang);
    setActiveZona(null);
    setZoneUnitTab('Semua');
    setZoneUnitStatus('Semua');
    setZoneUnitSearch('');
  };

  const handleSelectZona = (zonaName: string | null) => {
    setActiveZona(zonaName);
    setZoneUnitTab('Semua');
    setZoneUnitStatus('Semua');
    setZoneUnitSearch('');
  };

  const openModalItem = (item: KepengurusanLocation, fromParent: KepengurusanLocation | null = null) => {
    setSelectedItem(item);
    setParentItem(fromParent);
    setModalChildType('Semua');
    setModalChildStatus('Semua');
    setModalChildSearch('');
    setIsEditingItemPin(false);
    setItemPinDraft({ lat: item.lat, lng: item.lng });
  };

  const closeModal = () => {
    setSelectedItem(null);
    setParentItem(null);
    setIsEditingItemPin(false);
  };

  const zonesByCabang = useMemo<Record<CabangOrganisasi, ZoneDefinition[]>>(
    () => ({
      IPNU:
        cabangConfigs.IPNU?.zones && cabangConfigs.IPNU.zones.length > 0
          ? cabangConfigs.IPNU.zones
          : getZonesByOrganisasi('IPNU'),
      IPPNU:
        cabangConfigs.IPPNU?.zones && cabangConfigs.IPPNU.zones.length > 0
          ? cabangConfigs.IPPNU.zones
          : getZonesByOrganisasi('IPPNU'),
    }),
    [cabangConfigs]
  );

  const activeZonesList = zonesByCabang[selectedCabang];

  // Build separate PC IPNU & PC IPPNU header summaries with unified secretariat address + Firestore overrides
  const pcSummaryCards = useMemo(() => {
    const buildPcLocation = (cabang: CabangOrganisasi): KepengurusanLocation => {
      const cfg = cabangConfigs[cabang];
      const matched = pimpinanDocs.find(
        (p) => normalizeJenjang(p.jenis) === 'PC' && matchesCabangOrg(p.organisasi, cabang)
      );

      const effectiveAlamat = cfg?.alamatKantor || matched?.alamatDomisili || SHARED_PC_SECRETARIAT_ADDRESS;
      const isSharedSecretariatAddr = /(pengayoman|man\s*1\s*cirebon|weru\s*kidul)/i.test(effectiveAlamat);
      const isLegacyWeruCenter = (latVal?: number, lngVal?: number) =>
        isValidLatLng(latVal, lngVal) &&
        Math.abs(Number(latVal) - (-6.7068)) < 0.00025 &&
        Math.abs(Number(lngVal) - 108.5005) < 0.00025;
      const isStalePcCoord = (latVal?: number, lngVal?: number) =>
        !isValidLatLng(latVal, lngVal) ||
        isDefaultCirebonPlaceholder(latVal, lngVal) ||
        (isSharedSecretariatAddr && isLegacyWeruCenter(latVal, lngVal));

      const hasValidCfgCoords = !isStalePcCoord(cfg?.lat, cfg?.lng);
      const cfgDiffersFromMatchedAlamat =
        Boolean(cfg?.alamatKantor?.trim()) &&
        Boolean(matched?.alamatDomisili?.trim()) &&
        normalizeKey(cfg?.alamatKantor) !== normalizeKey(matched?.alamatDomisili);
      const hasValidMatchedCoords =
        !cfgDiffersFromMatchedAlamat && !isStalePcCoord(matched?.lat, matched?.lng);

      const fallbackPcCoords = isSharedSecretariatAddr
        ? SHARED_PC_COORDS
        : resolveEntityCoordinates({
            kecamatan: matched?.kecamatan || 'WERU',
            alamat: effectiveAlamat,
            organisasi: cabang,
          });

      const resolvedPcLat = hasValidCfgCoords
        ? Number(cfg?.lat)
        : hasValidMatchedCoords
          ? Number(matched?.lat)
          : fallbackPcCoords.lat;
      const resolvedPcLng = hasValidCfgCoords
        ? Number(cfg?.lng)
        : hasValidMatchedCoords
          ? Number(matched?.lng)
          : fallbackPcCoords.lng;

      if (matched) {
        const rawStatus = matched.statusPimpinan || 'Aktif';
        return {
          id: `pc-fs-${cabang.toLowerCase()}-${matched.id}`,
          nama: cfg?.namaLembaga || matched.namaLembaga || `PC ${cabang} Kabupaten Cirebon`,
          jenjang: 'PC',
          organisasi: cabang,
          alamat: cfg?.alamatKantor || matched.alamatDomisili || SHARED_PC_SECRETARIAT_ADDRESS,
          kecamatan: matched.kecamatan || 'WERU',
          zona: cabang === 'IPNU' ? 'Zona 1' : 'Zona 2',
          koorzon: `Pimpinan Cabang ${cabang}`,
          namaKetua: cfg?.namaKetua || matched.namaKetua,
          status: rawStatus,
          kepengurusanStatus: normalizeDbStatus(rawStatus),
          hasKepengurusan: true,
          masaKhidmat: cfg?.masaKhidmat || matched.masaKhidmat,
          lat: resolvedPcLat,
          lng: resolvedPcLng,
          jumlahAnggota: matched.jumlahAnggota,
          noHp: matched.noHp,
          logoUrl: matched.logoUrl,
          source: 'firestore',
          firestoreCol: 'pimpinan',
          firestoreId: matched.id,
        };
      }

      return {
        id: `pc-${cabang.toLowerCase()}-cirebon`,
        nama: cfg?.namaLembaga || `PC ${cabang} Kabupaten Cirebon`,
        jenjang: 'PC',
        organisasi: cabang,
        alamat: cfg?.alamatKantor || SHARED_PC_SECRETARIAT_ADDRESS,
        kecamatan: 'WERU',
        zona: cabang === 'IPNU' ? 'Zona 1' : 'Zona 2',
        koorzon: `Pimpinan Cabang ${cabang}`,
        namaKetua: cfg?.namaKetua || (cabang === 'IPNU' ? 'Achmad Abdurrouf' : 'Iin Kurniasih'),
        status: 'Aktif',
        kepengurusanStatus: 'Aktif',
        hasKepengurusan: true,
        masaKhidmat: cfg?.masaKhidmat || '2025–2027',
        lat: resolvedPcLat,
        lng: resolvedPcLng,
        source: cfg ? 'firestore' : 'wilayah',
      };
    };

    return {
      IPNU: buildPcLocation('IPNU'),
      IPPNU: buildPcLocation('IPPNU'),
    };
  }, [pimpinanDocs, cabangConfigs]);

  const openEditConfigModal = (cabang: CabangOrganisasi) => {
    const pcCard = pcSummaryCards[cabang];
    const cfg = cabangConfigs[cabang];
    const currentZones = zonesByCabang[cabang];
    const initialAddr = cfg?.alamatKantor || pcCard.alamat;
    setEditCabang(cabang);
    setInitialConfigAddress(initialAddr);
    setHasManualConfigPin(false);
    setEditForm({
      namaLembaga: cfg?.namaLembaga || pcCard.nama,
      alamatKantor: initialAddr,
      lat: pcCard.lat,
      lng: pcCard.lng,
      namaKetua: cfg?.namaKetua || pcCard.namaKetua || '',
      instagramHandle:
        cfg?.instagramHandle || (cabang === 'IPNU' ? '@pcipnucirebonkab' : '@pcippnucirebonkab'),
      masaKhidmat: cfg?.masaKhidmat || pcCard.masaKhidmat || '2025–2027',
      syncSameAddress: true,
      zones: currentZones.map((z) => ({
        zona: z.zona,
        koorzon: z.koorzon,
        wilayah: z.wilayah,
        alamat: z.alamat,
        kecamatanText: z.kecamatan.join(', '),
      })),
    });
    setIsEditConfigOpen(true);
  };

  const handleGeocodeConfigAddress = async () => {
    if (!editForm?.alamatKantor?.trim()) {
      showToast('Isi alamat kantor PC terlebih dahulu', 'error');
      return;
    }
    setIsGeocodingConfig(true);
    try {
      const res = await geocodeAddress({
        address: editForm.alamatKantor,
        namaLembaga: editForm.namaLembaga,
      });
      setHasManualConfigPin(true);
      setEditForm((prev) => prev && { ...prev, lat: res.lat, lng: res.lng });
      if (res.precision === 'address' || res.precision === 'village') {
        showToast('Titik peta kantor PC disinkronkan ke alamat', 'success');
      } else {
        showToast('Alamat detail belum terindeks, silakan geser pin langsung pada peta di bawah.', 'info');
      }
    } finally {
      setIsGeocodingConfig(false);
    }
  };

  const handleSaveCabangConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdminOrDeveloper(role) || !editForm) return;

    const trimmedNama = editForm.namaLembaga.trim().slice(0, 200);
    const trimmedAlamat = editForm.alamatKantor.trim().slice(0, 500);
    if (!trimmedNama || !trimmedAlamat) {
      showToast('Nama lembaga dan alamat kantor PC wajib diisi', 'error');
      return;
    }

    const sanitizedZones: ZoneDefinition[] = editForm.zones.slice(0, 10).map((z, idx) => ({
      zona: (z.zona.trim() || `Zona ${idx + 1}`).slice(0, 40),
      koorzon: (z.koorzon.trim() || 'Belum disinkronkan').slice(0, 140),
      wilayah: (z.wilayah.trim() || `Wilayah Zona ${idx + 1}`).slice(0, 200),
      alamat: (z.alamat.trim() || trimmedAlamat).slice(0, 400),
      kecamatan: z.kecamatanText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 20),
    }));

    if (sanitizedZones.length === 0) {
      showToast('Minimal harus ada 1 zona wilayah', 'error');
      return;
    }

    setIsSavingConfig(true);
    try {
      let validLat = isValidLatLng(editForm.lat, editForm.lng) ? Number(editForm.lat) : SHARED_PC_COORDS.lat;
      let validLng = isValidLatLng(editForm.lat, editForm.lng) ? Number(editForm.lng) : SHARED_PC_COORDS.lng;

      const addressChanged =
        trimmedAlamat.toLowerCase() !== initialConfigAddress.trim().toLowerCase();
      if (
        (!hasManualConfigPin && addressChanged) ||
        !isValidLatLng(editForm.lat, editForm.lng) ||
        isDefaultCirebonPlaceholder(editForm.lat, editForm.lng)
      ) {
        const autoGeo = await geocodeAddress({
          address: trimmedAlamat,
          namaLembaga: trimmedNama,
        });
        validLat = autoGeo.lat;
        validLng = autoGeo.lng;
      }

      const nowIso = new Date().toISOString();
      const payload: CabangZoneConfigDoc = {
        organisasi: editCabang,
        namaLembaga: trimmedNama,
        alamatKantor: trimmedAlamat,
        lat: validLat,
        lng: validLng,
        namaKetua: editForm.namaKetua.trim().slice(0, 160),
        instagramHandle: editForm.instagramHandle.trim().slice(0, 100),
        masaKhidmat: editForm.masaKhidmat.trim().slice(0, 60),
        zones: sanitizedZones,
        updatedAt: nowIso,
        updatedBy: user.uid,
      };

      await setDoc(doc(db, 'cabang_zone_config', editCabang), payload);

      if (editForm.syncSameAddress) {
        const otherCabang: CabangOrganisasi = editCabang === 'IPNU' ? 'IPPNU' : 'IPNU';
        const otherExisting = cabangConfigs[otherCabang];
        const otherSummary = pcSummaryCards[otherCabang];
        const otherZones = zonesByCabang[otherCabang];
        const siblingPayload: CabangZoneConfigDoc = {
          organisasi: otherCabang,
          namaLembaga: (otherExisting?.namaLembaga || otherSummary.nama).slice(0, 200),
          alamatKantor: trimmedAlamat,
          lat: validLat,
          lng: validLng,
          namaKetua: (otherExisting?.namaKetua || otherSummary.namaKetua || '').slice(0, 160),
          instagramHandle: (
            otherExisting?.instagramHandle ||
            (otherCabang === 'IPNU' ? '@pcipnucirebonkab' : '@pcippnucirebonkab')
          ).slice(0, 100),
          masaKhidmat: (otherExisting?.masaKhidmat || otherSummary.masaKhidmat || '2025–2027').slice(
            0,
            60
          ),
          zones: otherZones,
          updatedAt: nowIso,
          updatedBy: user.uid,
        };
        await setDoc(doc(db, 'cabang_zone_config', otherCabang), siblingPayload);
      }

      // Sinkronkan alamat & koordinat terbaru ke dokumen PC di koleksi pimpinan (jika ada)
      const syncTargets: CabangOrganisasi[] = editForm.syncSameAddress
        ? ['IPNU', 'IPPNU']
        : [editCabang];
      for (const targetOrg of syncTargets) {
        const matchingPcDocs = pimpinanDocs.filter(
          (p) => normalizeJenjang(p.jenis) === 'PC' && matchesCabangOrg(p.organisasi, targetOrg)
        );
        for (const pcDoc of matchingPcDocs) {
          const updateData: Record<string, any> = {
            lat: validLat,
            lng: validLng,
            updatedAt: nowIso,
            updatedBy: user.uid,
          };
          const trimmedKetua =
            targetOrg === editCabang ? editForm.namaKetua.trim().slice(0, 160) : '';
          const targetNamaLembaga = targetOrg === editCabang ? trimmedNama : '';
          if (pcDoc._isEncrypted) {
            updateData.alamatDomisili = encryptData(trimmedAlamat).encrypted;
            if (trimmedKetua) updateData.namaKetua = encryptData(trimmedKetua).encrypted;
            if (targetNamaLembaga) updateData.namaLembaga = encryptData(targetNamaLembaga).encrypted;
          } else {
            updateData.alamatDomisili = trimmedAlamat;
            if (trimmedKetua) updateData.namaKetua = trimmedKetua;
            if (targetNamaLembaga) updateData.namaLembaga = targetNamaLembaga;
          }
          await updateDoc(doc(db, 'pimpinan', pcDoc.id), updateData).catch((err) => {
            console.warn('Sync PC pimpinan notice:', err);
          });
        }
      }

      showToast(
        editForm.syncSameAddress
          ? `Alamat, koordinat, & Koorzon PC IPNU & IPPNU berhasil disinkronkan`
          : `Konfigurasi alamat, koordinat, & Koorzon PC ${editCabang} berhasil disimpan`,
        'success'
      );
      setMapReloadTick((t) => t + 1);
      setIsEditConfigOpen(false);
    } catch (error: any) {
      console.error('Failed saving cabang_zone_config:', error);
      showToast('Gagal menyimpan konfigurasi PC: ' + (error?.message || 'Akses ditolak'), 'error');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleSaveDetailItemPin = async () => {
    if (!selectedItem || !isAdminOrDeveloper(role)) return;
    if (!selectedItem.firestoreCol || !selectedItem.firestoreId) return;
    if (!isValidLatLng(itemPinDraft.lat, itemPinDraft.lng)) {
      showToast('Koordinat tidak valid', 'error');
      return;
    }

    setIsSavingItemPin(true);
    try {
      const nextLat = Number(Number(itemPinDraft.lat).toFixed(6));
      const nextLng = Number(Number(itemPinDraft.lng).toFixed(6));
      const nowIso = new Date().toISOString();

      await updateDoc(doc(db, selectedItem.firestoreCol, selectedItem.firestoreId), {
        lat: nextLat,
        lng: nextLng,
        updatedAt: nowIso,
        updatedBy: user?.uid || 'system',
      });

      if (selectedItem.firestoreCol === 'pimpinan' && selectedItem.linkedPkDocId) {
        await updateDoc(doc(db, 'master_pk', selectedItem.linkedPkDocId), {
          lat: nextLat,
          lng: nextLng,
          updatedAt: nowIso,
          updatedBy: user?.uid || 'system',
        }).catch(() => {});
      } else if (selectedItem.firestoreCol === 'master_pk') {
        const linkedPim = pimpinanDocs.find(
          (p) => p.pkDocId === selectedItem.firestoreId || (p.jenis === 'PK' && p.namaLembaga === selectedItem.nama)
        );
        if (linkedPim) {
          await updateDoc(doc(db, 'pimpinan', linkedPim.id), {
            lat: nextLat,
            lng: nextLng,
            updatedAt: nowIso,
            updatedBy: user?.uid || 'system',
          }).catch(() => {});
        }
      }

      setMapReloadTick((t) => t + 1);
      setSelectedItem((prev) =>
        prev
          ? {
              ...prev,
              lat: nextLat,
              lng: nextLng,
              isApproximateCoords: false,
            }
          : null
      );
      setIsEditingItemPin(false);
      showToast('Titik koordinat lokasi berhasil disimpan & disinkronkan', 'success');
    } catch (err: any) {
      showToast('Gagal menyimpan koordinat: ' + (err?.message || 'Akses ditolak'), 'error');
    } finally {
      setIsSavingItemPin(false);
    }
  };

  const resolvePkAccreditation = useMemo(() => {
    return ({
      pkDoc,
      matchedPim,
      schoolName,
      kecamatan,
      cabang,
    }: {
      pkDoc?: any;
      matchedPim?: any;
      schoolName?: string;
      kecamatan?: string;
      cabang: CabangOrganisasi;
    }): {
      akreditasiGrade: AccreditationGradeKey;
      akreditasiStatus: string;
      akreditasiScore?: number;
      akreditasiPeriod?: string;
      akreditasiVerified: boolean;
      tahapPembinaan?: string;
    } => {
      const targetKey = stripPkPrefix(
        matchedPim?.namaLembaga || pkDoc?.namaPK || schoolName || ''
      );

      const matchedEvals = coreEvalDocs.filter((ev) => {
        if (!matchesCabangOrg(ev.organisasi, cabang)) return false;
        if (pkDoc?.id && ev.pkDocId && ev.pkDocId === pkDoc.id) return true;
        if (pkDoc?.pkId && ev.pkId && ev.pkId === pkDoc.pkId) return true;
        const evKey = stripPkPrefix(ev.entityName);
        if (!evKey || !targetKey) return false;
        const nameMatch =
          evKey === targetKey || evKey.includes(targetKey) || targetKey.includes(evKey);
        if (!nameMatch) return false;
        if (kecamatan && ev.kecamatan) {
          return matchesKecamatan(ev.kecamatan, ev.entityName, kecamatan);
        }
        return true;
      });

      const verifiedEval = matchedEvals.find((ev) => isVerifiedCoreStatus(ev.status));
      const latestEval = matchedEvals[0];
      const chosenEval = verifiedEval || latestEval;

      if (chosenEval) {
        const verified = isVerifiedCoreStatus(chosenEval.status);
        if (verified) {
          const grade = (['A', 'B', 'C', 'D'].includes(chosenEval.grade)
            ? chosenEval.grade
            : 'D') as AccreditationGradeKey;
          return {
            akreditasiGrade: grade,
            akreditasiStatus: ACCREDITATION_META[grade].label,
            akreditasiScore:
              typeof chosenEval.finalScore === 'number' ? chosenEval.finalScore : undefined,
            akreditasiPeriod: chosenEval.period,
            akreditasiVerified: true,
            tahapPembinaan: chosenEval.tahapPembinaan,
          };
        }

        const normStatus = normalizeEvaluationStatus(chosenEval.status);
        return {
          akreditasiGrade: 'Proses',
          akreditasiStatus: `Dalam Proses (${normStatus})`,
          akreditasiScore:
            typeof chosenEval.finalScore === 'number' && chosenEval.finalScore > 0
              ? chosenEval.finalScore
              : undefined,
          akreditasiPeriod: chosenEval.period,
          akreditasiVerified: false,
          tahapPembinaan: chosenEval.tahapPembinaan,
        };
      }

      if (typeof pkDoc?.excellentRating === 'number' && pkDoc.excellentRating > 0) {
        const score100 =
          pkDoc.excellentRating <= 5
            ? Math.round(pkDoc.excellentRating * 20 * 10) / 10
            : pkDoc.excellentRating;
        const grade: AccreditationGradeKey =
          score100 >= 90 ? 'A' : score100 >= 75 ? 'B' : score100 >= 60 ? 'C' : 'D';
        return {
          akreditasiGrade: grade,
          akreditasiStatus: ACCREDITATION_META[grade].label,
          akreditasiScore: score100,
          akreditasiVerified: false,
        };
      }

      return {
        akreditasiGrade: 'Belum',
        akreditasiStatus: ACCREDITATION_META.Belum.label,
        akreditasiVerified: false,
      };
    };
  }, [coreEvalDocs]);

  const buildLocationsForCabang = useMemo(() => {
    return (cabang: CabangOrganisasi): KepengurusanLocation[] => {
      const result: KepengurusanLocation[] = [];
      const zonesForCabang = zonesByCabang[cabang];

      // 1. PC for the cabang
      result.push(pcSummaryCards[cabang]);

      // 2. PAC (40 Kecamatan Kab. Cirebon + Firestore PAC matched for cabang)
      const firestorePACs = pimpinanDocs.filter(
        (p) => normalizeJenjang(p.jenis) === 'PAC' && matchesCabangOrg(p.organisasi, cabang)
      );
      const matchedPacIds = new Set<string>();

      KECAMATAN_CIREBON.forEach((kec) => {
        const info = resolveKecamatanInfo(kec, cabang, zonesForCabang);
        const matchedList = firestorePACs.filter((p) =>
          matchesKecamatan(p.kecamatan, p.namaLembaga, kec)
        );

        const matched =
          matchedList.find((p) => normalizeDbStatus(p.statusPimpinan) === 'Aktif') ||
          matchedList[0];

        matchedList.forEach((m) => matchedPacIds.add(m.id));

        const formattedKec = kec.charAt(0) + kec.slice(1).toLowerCase();
        if (matched) {
          const rawStatus = matched.statusPimpinan || 'Aktif';
          const resolvedPac = resolveEntityCoordinates({
            primaryLat: matched.lat,
            primaryLng: matched.lng,
            kecamatan: matched.kecamatan || kec,
            alamat: matched.alamatDomisili,
            organisasi: cabang,
          });
          result.push({
            id: `pac-fs-${cabang}-${matched.id}`,
            nama: matched.namaLembaga || `PAC ${cabang} Kec. ${formattedKec}`,
            jenjang: 'PAC',
            organisasi: matched.organisasi || cabang,
            alamat:
              matched.alamatDomisili ||
              `Wilayah Kecamatan ${formattedKec}, Kabupaten Cirebon (${info.zona})`,
            kecamatan: kec,
            zona: info.zona,
            koorzon: matched.koorzon || info.koorzon,
            namaKetua: matched.namaKetua,
            status: rawStatus,
            kepengurusanStatus: normalizeDbStatus(rawStatus),
            hasKepengurusan: true,
            masaKhidmat: matched.masaKhidmat,
            lat: resolvedPac.lat,
            lng: resolvedPac.lng,
            isApproximateCoords: resolvedPac.isApproximate,
            jumlahAnggota: matched.jumlahAnggota,
            noHp: matched.noHp,
            logoUrl: matched.logoUrl,
            source: 'firestore',
            firestoreCol: 'pimpinan',
            firestoreId: matched.id,
          });
        } else {
          result.push({
            id: `pac-${cabang}-${kec}`,
            nama: `PAC ${cabang} Kec. ${formattedKec}`,
            jenjang: 'PAC',
            organisasi: cabang,
            alamat: `Wilayah Kecamatan ${formattedKec}, Kabupaten Cirebon (${info.zona})`,
            kecamatan: kec,
            zona: info.zona,
            koorzon: info.koorzon,
            status: 'Belum Ada Kepengurusan',
            kepengurusanStatus: 'Belum Ada Kepengurusan',
            hasKepengurusan: false,
            lat: info.lat,
            lng: info.lng,
            isApproximateCoords: true,
            source: 'wilayah',
          });
        }
      });

      firestorePACs
        .filter((p) => !matchedPacIds.has(p.id))
        .forEach((p) => {
          const info = resolveKecamatanInfo(p.kecamatan || p.namaLembaga, cabang, zonesForCabang);
          const resolvedExtraPac = resolveEntityCoordinates({
            primaryLat: p.lat,
            primaryLng: p.lng,
            kecamatan: p.kecamatan || p.namaLembaga,
            alamat: p.alamatDomisili,
            organisasi: cabang,
            fallbackSeed: `pac-${cabang}-${p.id}`,
            fallbackRadiusDeg: 0.008,
          });
          const rawStatus = p.statusPimpinan || 'Aktif';
          result.push({
            id: `pac-extra-${cabang}-${p.id}`,
            nama: p.namaLembaga || `PAC ${cabang}`,
            jenjang: 'PAC',
            organisasi: p.organisasi || cabang,
            alamat: p.alamatDomisili || info.kecamatanLabel,
            kecamatan: p.kecamatan,
            zona: info.zona,
            koorzon: p.koorzon || info.koorzon,
            namaKetua: p.namaKetua,
            status: rawStatus,
            kepengurusanStatus: normalizeDbStatus(rawStatus),
            hasKepengurusan: true,
            masaKhidmat: p.masaKhidmat,
            lat: resolvedExtraPac.lat,
            lng: resolvedExtraPac.lng,
            isApproximateCoords: resolvedExtraPac.isApproximate,
            jumlahAnggota: p.jumlahAnggota,
            noHp: p.noHp,
            logoUrl: p.logoUrl,
            source: 'firestore',
            firestoreCol: 'pimpinan',
            firestoreId: p.id,
          });
        });

      // 3. Ranting / PR (Desa per Kecamatan + Firestore PR filtered by cabang)
      const firestorePRs = pimpinanDocs.filter(
        (p) => normalizeJenjang(p.jenis) === 'Ranting' && matchesCabangOrg(p.organisasi, cabang)
      );
      const matchedPrIds = new Set<string>();

      Object.entries(DESA_PER_KECAMATAN).forEach(([kec, desas]) => {
        const info = resolveKecamatanInfo(kec, cabang, zonesForCabang);
        const formattedKec = kec.charAt(0) + kec.slice(1).toLowerCase();

        desas.forEach((desa) => {
          const targetDesa = normalizeKey(desa);
          const matched = firestorePRs.find((p) => {
            const normNama = normalizeKey(p.namaLembaga);
            const sameKec = !p.kecamatan || matchesKecamatan(p.kecamatan, p.namaLembaga, kec);
            return sameKec && normNama.includes(targetDesa);
          });

          if (matched) matchedPrIds.add(matched.id);

          const coords = resolveEntityCoordinates({
            primaryLat: matched?.lat,
            primaryLng: matched?.lng,
            kecamatan: matched?.kecamatan || kec,
            alamat: matched?.alamatDomisili,
            organisasi: cabang,
            fallbackSeed: `pr-${cabang}-${kec}-${desa}`,
            fallbackRadiusDeg: 0.018,
          });

          if (matched) {
            const rawStatus = matched.statusPimpinan || 'Aktif';
            result.push({
              id: `pr-fs-${cabang}-${matched.id}`,
              nama: matched.namaLembaga || `PR ${cabang} Desa ${desa}`,
              jenjang: 'Ranting',
              organisasi: matched.organisasi || cabang,
              alamat:
                matched.alamatDomisili ||
                `Desa ${desa}, Kecamatan ${formattedKec}, Kabupaten Cirebon`,
              kecamatan: kec,
              zona: info.zona,
              koorzon: matched.koorzon || info.koorzon,
              namaKetua: matched.namaKetua,
              status: rawStatus,
              kepengurusanStatus: normalizeDbStatus(rawStatus),
              hasKepengurusan: true,
              masaKhidmat: matched.masaKhidmat,
              lat: coords.lat,
              lng: coords.lng,
              isApproximateCoords: coords.isApproximate,
              jumlahAnggota: matched.jumlahAnggota,
              noHp: matched.noHp,
              logoUrl: matched.logoUrl,
              source: 'firestore',
              firestoreCol: 'pimpinan',
              firestoreId: matched.id,
            });
          } else {
            result.push({
              id: `pr-${cabang}-${kec}-${desa}`,
              nama: `PR ${cabang} Desa ${desa}`,
              jenjang: 'Ranting',
              organisasi: cabang,
              alamat: `Desa ${desa}, Kecamatan ${formattedKec}, Kabupaten Cirebon`,
              kecamatan: kec,
              zona: info.zona,
              koorzon: info.koorzon,
              status: 'Belum Ada Kepengurusan',
              kepengurusanStatus: 'Belum Ada Kepengurusan',
              hasKepengurusan: false,
              lat: coords.lat,
              lng: coords.lng,
              isApproximateCoords: true,
              source: 'wilayah',
            });
          }
        });
      });

      firestorePRs
        .filter((p) => !matchedPrIds.has(p.id))
        .forEach((p) => {
          const info = resolveKecamatanInfo(p.kecamatan, cabang, zonesForCabang);
          const coords = resolveEntityCoordinates({
            primaryLat: p.lat,
            primaryLng: p.lng,
            kecamatan: p.kecamatan,
            alamat: p.alamatDomisili,
            organisasi: cabang,
            fallbackSeed: `pr-extra-${cabang}-${p.id}`,
            fallbackRadiusDeg: 0.015,
          });
          const rawStatus = p.statusPimpinan || 'Aktif';
          result.push({
            id: `pr-extra-${cabang}-${p.id}`,
            nama: p.namaLembaga || `Pimpinan Ranting ${cabang}`,
            jenjang: 'Ranting',
            organisasi: p.organisasi || cabang,
            alamat: p.alamatDomisili || info.kecamatanLabel,
            kecamatan: p.kecamatan,
            zona: info.zona,
            koorzon: p.koorzon || info.koorzon,
            namaKetua: p.namaKetua,
            status: rawStatus,
            kepengurusanStatus: normalizeDbStatus(rawStatus),
            hasKepengurusan: true,
            masaKhidmat: p.masaKhidmat,
            lat: coords.lat,
            lng: coords.lng,
            isApproximateCoords: coords.isApproximate,
            jumlahAnggota: p.jumlahAnggota,
            noHp: p.noHp,
            logoUrl: p.logoUrl,
            source: 'firestore',
            firestoreCol: 'pimpinan',
            firestoreId: p.id,
          });
        });

      // 4. PK (Sekolah/Madrasah/Pesantren + pks + pimpinan PK + core_evaluations akreditasi)
      const firestorePKPimpinan = pimpinanDocs.filter(
        (p) => normalizeJenjang(p.jenis) === 'PK' && matchesCabangOrg(p.organisasi, cabang)
      );
      const cabangPkDocs = pkDocs.filter((pk) => matchesCabangOrg(pk.organisasi, cabang));
      const matchedPkDocIds = new Set<string>();
      const matchedPkPimpinanIds = new Set<string>();
      const seenPkKeys = new Set<string>();

      Object.entries(SEKOLAH_PER_KECAMATAN).forEach(([kec, schools]) => {
        const info = resolveKecamatanInfo(kec, cabang, zonesForCabang);
        const formattedKec = kec.charAt(0) + kec.slice(1).toLowerCase();

        schools.forEach((s) => {
          const targetSchoolKey = stripPkPrefix(s.nama);
          if (targetSchoolKey) seenPkKeys.add(targetSchoolKey);

          const matchedPim = firestorePKPimpinan.find((p) => {
            const sameKec = !p.kecamatan || matchesKecamatan(p.kecamatan, p.namaLembaga, kec);
            const pimKey = stripPkPrefix(p.namaLembaga);
            return (
              sameKec &&
              pimKey.length > 0 &&
              (pimKey === targetSchoolKey ||
                pimKey.includes(targetSchoolKey) ||
                targetSchoolKey.includes(pimKey))
            );
          });

          const matchedPkDoc = cabangPkDocs.find((pk) => {
            const sameKec = !pk.kecamatan || matchesKecamatan(pk.kecamatan, pk.namaPK, kec);
            const pkKey = stripPkPrefix(pk.namaPK);
            return (
              sameKec &&
              pkKey.length > 0 &&
              (pkKey === targetSchoolKey ||
                pkKey.includes(targetSchoolKey) ||
                targetSchoolKey.includes(pkKey))
            );
          });

          if (matchedPim) matchedPkPimpinanIds.add(matchedPim.id);
          if (matchedPkDoc) matchedPkDocIds.add(matchedPkDoc.id);

          const coords = resolveEntityCoordinates({
            primaryLat: matchedPkDoc?.lat,
            primaryLng: matchedPkDoc?.lng,
            secondaryLat: matchedPim?.lat,
            secondaryLng: matchedPim?.lng,
            kecamatan: matchedPkDoc?.kecamatan || matchedPim?.kecamatan || kec,
            alamat: matchedPkDoc?.alamat || matchedPim?.alamatDomisili,
            organisasi: cabang,
            fallbackSeed: `pk-wil-${cabang}-${kec}-${s.nama}`,
            fallbackRadiusDeg: 0.012,
          });

          const akreditasiInfo = resolvePkAccreditation({
            pkDoc: matchedPkDoc,
            matchedPim,
            schoolName: s.nama,
            kecamatan: kec,
            cabang,
          });

          const matchedAny = Boolean(matchedPim || matchedPkDoc);
          if (matchedAny) {
            const rawStatus = matchedPim?.statusPimpinan || matchedPkDoc?.status || 'Aktif';
            result.push({
              id: matchedPim
                ? `pk-pim-${cabang}-${matchedPim.id}`
                : `pk-fs-${cabang}-${matchedPkDoc.id}`,
              nama: matchedPim?.namaLembaga || matchedPkDoc?.namaPK || `PK ${cabang} ${s.nama}`,
              jenjang: 'PK',
              organisasi: matchedPim?.organisasi || matchedPkDoc?.organisasi || cabang,
              alamat:
                matchedPkDoc?.alamat ||
                matchedPim?.alamatDomisili ||
                `${s.nama} (${s.jenjang} ${s.status}), Kec. ${formattedKec}, Kab. Cirebon`,
              kecamatan: kec,
              zona: info.zona,
              koorzon: matchedPim?.koorzon || info.koorzon,
              namaKetua: matchedPim?.namaKetua || matchedPkDoc?.namaKetua,
              status: rawStatus,
              kepengurusanStatus: normalizeDbStatus(rawStatus),
              hasKepengurusan: true,
              masaKhidmat: matchedPim?.masaKhidmat || matchedPkDoc?.masaKhidmat,
              lat: coords.lat,
              lng: coords.lng,
              isApproximateCoords: coords.isApproximate,
              excellentRating: matchedPkDoc?.excellentRating,
              jumlahAnggota: matchedPim?.jumlahAnggota || matchedPkDoc?.jumlahAnggota,
              noHp: matchedPim?.noHp || matchedPkDoc?.noHp,
              logoUrl: matchedPim?.logoUrl || matchedPkDoc?.logoUrl,
              source: 'firestore',
              firestoreCol: matchedPkDoc ? 'master_pk' : 'pimpinan',
              firestoreId: matchedPkDoc ? matchedPkDoc.id : matchedPim?.id,
              linkedPkDocId: matchedPkDoc?.id || matchedPim?.pkDocId,
              schoolJenjang: s.jenjang,
              ...akreditasiInfo,
            });
          } else {
            const hasEvalOnly = akreditasiInfo.akreditasiGrade !== 'Belum';
            result.push({
              id: `pk-wil-${cabang}-${kec}-${s.nama}`,
              nama: `PK ${cabang} ${s.nama}`,
              jenjang: 'PK',
              organisasi: cabang,
              alamat: `${s.nama} (${s.jenjang} ${s.status}), Kec. ${formattedKec}, Kab. Cirebon`,
              kecamatan: kec,
              zona: info.zona,
              koorzon: info.koorzon,
              status: hasEvalOnly ? 'Aktif (Evaluasi CORE)' : 'Belum Ada Kepengurusan',
              kepengurusanStatus: hasEvalOnly ? 'Aktif' : 'Belum Ada Kepengurusan',
              hasKepengurusan: hasEvalOnly,
              lat: coords.lat,
              lng: coords.lng,
              isApproximateCoords: true,
              source: hasEvalOnly ? 'firestore' : 'wilayah',
              schoolJenjang: s.jenjang,
              ...akreditasiInfo,
            });
          }
        });
      });

      const seenExtraPkNames = new Set<string>();

      firestorePKPimpinan
        .filter((p) => !matchedPkPimpinanIds.has(p.id))
        .forEach((p) => {
          const info = resolveKecamatanInfo(p.kecamatan, cabang, zonesForCabang);
          const linkedPk = p.pkDocId ? cabangPkDocs.find((pk) => pk.id === p.pkDocId) : undefined;
          const coords = resolveEntityCoordinates({
            primaryLat: linkedPk?.lat,
            primaryLng: linkedPk?.lng,
            secondaryLat: p.lat,
            secondaryLng: p.lng,
            kecamatan: p.kecamatan || linkedPk?.kecamatan,
            alamat: linkedPk?.alamat || p.alamatDomisili,
            organisasi: cabang,
            fallbackSeed: `pk-pim-${cabang}-${p.id}`,
            fallbackRadiusDeg: 0.012,
          });
          const pimKey = stripPkPrefix(p.namaLembaga);
          if (pimKey) {
            seenExtraPkNames.add(pimKey);
            seenPkKeys.add(pimKey);
          }
          const rawStatus = p.statusPimpinan || 'Aktif';
          const akreditasiInfo = resolvePkAccreditation({
            pkDoc: linkedPk,
            matchedPim: p,
            kecamatan: p.kecamatan,
            cabang,
          });
          result.push({
            id: `pk-pim-extra-${cabang}-${p.id}`,
            nama: p.namaLembaga || `Pimpinan Komisariat ${cabang}`,
            jenjang: 'PK',
            organisasi: p.organisasi || cabang,
            alamat: linkedPk?.alamat || p.alamatDomisili || info.kecamatanLabel,
            kecamatan: p.kecamatan,
            zona: info.zona,
            koorzon: p.koorzon || info.koorzon,
            namaKetua: p.namaKetua,
            status: rawStatus,
            kepengurusanStatus: normalizeDbStatus(rawStatus),
            hasKepengurusan: true,
            masaKhidmat: p.masaKhidmat,
            lat: coords.lat,
            lng: coords.lng,
            isApproximateCoords: coords.isApproximate,
            jumlahAnggota: p.jumlahAnggota,
            noHp: p.noHp,
            logoUrl: p.logoUrl,
            source: 'firestore',
            firestoreCol: linkedPk ? 'master_pk' : 'pimpinan',
            firestoreId: linkedPk ? linkedPk.id : p.id,
            linkedPkDocId: linkedPk?.id || p.pkDocId,
            ...akreditasiInfo,
          });
        });

      cabangPkDocs
        .filter(
          (pk) =>
            !matchedPkDocIds.has(pk.id) &&
            !seenExtraPkNames.has(stripPkPrefix(pk.namaPK))
        )
        .forEach((pk) => {
          const info = resolveKecamatanInfo(pk.kecamatan, cabang, zonesForCabang);
          const coords = resolveEntityCoordinates({
            primaryLat: pk.lat,
            primaryLng: pk.lng,
            kecamatan: pk.kecamatan,
            alamat: pk.alamat,
            organisasi: cabang,
            fallbackSeed: `pk-${cabang}-${pk.id}-${pk.namaPK || ''}`,
            fallbackRadiusDeg: 0.012,
          });
          const rawStatus = pk.status || 'Aktif';
          const pkKey = stripPkPrefix(pk.namaPK);
          if (pkKey) seenPkKeys.add(pkKey);

          const akreditasiInfo = resolvePkAccreditation({
            pkDoc: pk,
            kecamatan: pk.kecamatan,
            cabang,
          });

          result.push({
            id: `pk-fs-extra-${cabang}-${pk.id}`,
            nama: pk.namaPK || `Pimpinan Komisariat ${cabang}`,
            jenjang: pk.jenjang ? normalizeJenjang(pk.jenjang) : 'PK',
            organisasi: pk.organisasi || cabang,
            alamat: pk.alamat || info.kecamatanLabel,
            kecamatan: pk.kecamatan,
            zona: info.zona,
            koorzon: pk.koorzon || info.koorzon,
            namaKetua: pk.namaKetua,
            status: rawStatus,
            kepengurusanStatus: normalizeDbStatus(rawStatus),
            hasKepengurusan: true,
            masaKhidmat: pk.masaKhidmat,
            lat: coords.lat,
            lng: coords.lng,
            isApproximateCoords: coords.isApproximate,
            excellentRating: pk.excellentRating,
            jumlahAnggota: pk.jumlahAnggota,
            noHp: pk.noHp,
            logoUrl: pk.logoUrl,
            source: 'firestore',
            firestoreCol: 'master_pk',
            firestoreId: pk.id,
            ...akreditasiInfo,
          });
        });

      // Also include PK evaluations from CORE not yet listed in SEKOLAH_PER_KECAMATAN or pks
      coreEvalDocs
        .filter((ev) => matchesCabangOrg(ev.organisasi, cabang))
        .forEach((ev) => {
          const evKey = stripPkPrefix(ev.entityName);
          if (!evKey || seenPkKeys.has(evKey)) return;
          seenPkKeys.add(evKey);

          const info = resolveKecamatanInfo(ev.kecamatan, cabang, zonesForCabang);
          const coords = deterministicOffset(
            info.lat,
            info.lng,
            `pk-core-${cabang}-${ev.id}`,
            0.013
          );
          const verified = isVerifiedCoreStatus(ev.status);
          const grade: AccreditationGradeKey = verified
            ? ((['A', 'B', 'C', 'D'].includes(ev.grade) ? ev.grade : 'D') as AccreditationGradeKey)
            : 'Proses';

          result.push({
            id: `pk-core-${cabang}-${ev.id}`,
            nama: ev.entityName || `PK ${cabang}`,
            jenjang: 'PK',
            organisasi: ev.organisasi || cabang,
            alamat: ev.kecamatan
              ? `Kec. ${ev.kecamatan}, Kab. Cirebon (${ev.zona || info.zona})`
              : info.kecamatanLabel,
            kecamatan: ev.kecamatan,
            zona: ev.zona || info.zona,
            koorzon: ev.koorzon || info.koorzon,
            status: 'Aktif',
            kepengurusanStatus: 'Aktif',
            hasKepengurusan: true,
            masaKhidmat: ev.masaKhidmat,
            lat: coords.lat,
            lng: coords.lng,
            source: 'firestore',
            schoolJenjang: ev.entityType,
            akreditasiGrade: grade,
            akreditasiStatus: verified
              ? ACCREDITATION_META[grade].label
              : `Dalam Proses (${normalizeEvaluationStatus(ev.status)})`,
            akreditasiScore: typeof ev.finalScore === 'number' ? ev.finalScore : undefined,
            akreditasiPeriod: ev.period,
            akreditasiVerified: verified,
            tahapPembinaan: ev.tahapPembinaan,
          });
        });

      // 5. Anggota (Database Kader / Members)
      memberDocs
        .filter((m) => matchesCabangOrg(m.organisasi || 'IPNU', cabang))
        .forEach((m) => {
          const fullAddress = String(m.alamatLengkap || m.alamatSekolah || '').trim();
          const extractedKec = m.kecamatan?.trim() || extractKecamatanFromText(fullAddress) || '';
          const info = resolveKecamatanInfo(extractedKec, cabang, zonesForCabang);
          const resolvedMember = resolveEntityCoordinates({
            primaryLat: m.lat,
            primaryLng: m.lng,
            kecamatan: extractedKec,
            alamat: fullAddress,
            organisasi: cabang,
            fallbackSeed: `member-${cabang}-${m.id}`,
            fallbackRadiusDeg: 0.009,
          });
          const rawStatus = String(m.statusKeanggotaan || 'Aktif');
          const mappedStatus: KepengurusanStatusType =
            rawStatus === 'Alumni' ? 'Non Aktif' : 'Aktif';

          result.push({
            id: `member-${cabang}-${m.id}`,
            nama: m.namaLengkap || 'Anggota',
            jenjang: 'Anggota',
            organisasi: m.organisasi || cabang,
            alamat:
              fullAddress ||
              (extractedKec ? `Kecamatan ${extractedKec}, Kabupaten Cirebon` : 'Kabupaten Cirebon'),
            kecamatan: extractedKec || undefined,
            zona: info.zona,
            koorzon: info.koorzon,
            namaKetua: m.namaSekolah ? `Asal: ${m.namaSekolah}` : undefined,
            status: rawStatus,
            kepengurusanStatus: mappedStatus,
            hasKepengurusan: true,
            lat: resolvedMember.lat,
            lng: resolvedMember.lng,
            isApproximateCoords: resolvedMember.isApproximate,
            noHp: isPengurusOrAbove(role) ? m.noHp : undefined,
            logoUrl: m.foto || m.fotoUrl,
            source: 'firestore',
            firestoreCol: 'members',
            firestoreId: m.id,
            asalSekolah: m.namaSekolah,
            nia: m.nomorIndukAnggota,
          });
        });

      return result;
    };
  }, [pkDocs, pimpinanDocs, memberDocs, coreEvalDocs, pcSummaryCards, zonesByCabang, resolvePkAccreditation, role]);

  const ipnuLocations = useMemo(
    () => buildLocationsForCabang('IPNU'),
    [buildLocationsForCabang]
  );
  const ippnuLocations = useMemo(
    () => buildLocationsForCabang('IPPNU'),
    [buildLocationsForCabang]
  );

  const allLocations = useMemo<KepengurusanLocation[]>(
    () => (selectedCabang === 'IPNU' ? ipnuLocations : ippnuLocations),
    [selectedCabang, ipnuLocations, ippnuLocations]
  );

  const mapScopedLocations = useMemo<KepengurusanLocation[]>(
    () => (mapOrgScope === 'all' ? [...ipnuLocations, ...ippnuLocations] : allLocations),
    [mapOrgScope, ipnuLocations, ippnuLocations, allLocations]
  );

  // Locations filtered by activeZona (if a Zone is selected, counts reflect that Zone; otherwise all)
  const zoneScopedLocations = useMemo(
    () => (activeZona ? allLocations.filter((l) => l.zona === activeZona) : allLocations),
    [allLocations, activeZona]
  );

  const tierStatusBreakdown = useMemo(() => {
    const createEmpty = () => ({
      total: 0,
      sudahAda: 0,
      aktif: 0,
      nonAktif: 0,
      belumAda: 0,
    });
    const stats: Record<'Semua' | JenjangKepengurusan, ReturnType<typeof createEmpty>> = {
      Semua: createEmpty(),
      PC: createEmpty(),
      PAC: createEmpty(),
      Ranting: createEmpty(),
      PK: createEmpty(),
      Anggota: createEmpty(),
    };

    zoneScopedLocations.forEach((loc) => {
      const target = stats[loc.jenjang];
      target.total += 1;
      stats.Semua.total += 1;

      if (loc.kepengurusanStatus === 'Aktif') {
        target.aktif += 1;
        target.sudahAda += 1;
        stats.Semua.aktif += 1;
        stats.Semua.sudahAda += 1;
      } else if (loc.kepengurusanStatus === 'Non Aktif') {
        target.nonAktif += 1;
        target.sudahAda += 1;
        stats.Semua.nonAktif += 1;
        stats.Semua.sudahAda += 1;
      } else {
        target.belumAda += 1;
        stats.Semua.belumAda += 1;
      }
    });

    return stats;
  }, [zoneScopedLocations]);

  // Active Zone Metadata + Breakdown of PAC, PR, PK in that Zone
  const activeZoneDef = useMemo(
    () => (activeZona ? activeZonesList.find((z) => z.zona === activeZona) || null : null),
    [activeZona, activeZonesList]
  );

  const activeZoneUnits = useMemo(() => {
    if (!activeZona) return [];
    return allLocations
      .filter((l) => l.zona === activeZona && l.jenjang !== 'PC' && l.jenjang !== 'Anggota')
      .sort((a, b) => {
        const tierOrder: Record<JenjangKepengurusan, number> = {
          PC: 0,
          PAC: 1,
          Ranting: 2,
          PK: 3,
          Anggota: 4,
        };
        if (tierOrder[a.jenjang] !== tierOrder[b.jenjang]) {
          return tierOrder[a.jenjang] - tierOrder[b.jenjang];
        }
        const statusOrder = (s: KepengurusanStatusType) =>
          s === 'Aktif' ? 0 : s === 'Non Aktif' ? 1 : 2;
        if (statusOrder(a.kepengurusanStatus) !== statusOrder(b.kepengurusanStatus)) {
          return statusOrder(a.kepengurusanStatus) - statusOrder(b.kepengurusanStatus);
        }
        return a.nama.localeCompare(b.nama);
      });
  }, [allLocations, activeZona]);

  const activeZoneUnitCounts = useMemo(() => {
    const pac = activeZoneUnits.filter((u) => u.jenjang === 'PAC');
    const pr = activeZoneUnits.filter((u) => u.jenjang === 'Ranting');
    const pk = activeZoneUnits.filter((u) => u.jenjang === 'PK');
    const summarize = (arr: KepengurusanLocation[]) => ({
      total: arr.length,
      aktif: arr.filter((x) => x.kepengurusanStatus === 'Aktif').length,
      nonAktif: arr.filter((x) => x.kepengurusanStatus === 'Non Aktif').length,
      belumAda: arr.filter((x) => x.kepengurusanStatus === 'Belum Ada Kepengurusan').length,
    });
    return {
      total: activeZoneUnits.length,
      pac: summarize(pac),
      pr: summarize(pr),
      pk: summarize(pk),
    };
  }, [activeZoneUnits]);

  const filteredZoneUnits = useMemo(() => {
    const q = zoneUnitSearch.trim().toLowerCase();
    return activeZoneUnits.filter((u) => {
      const matchTab = zoneUnitTab === 'Semua' || u.jenjang === zoneUnitTab;
      const matchStatus =
        zoneUnitStatus === 'Semua' || u.kepengurusanStatus === zoneUnitStatus;
      const matchQuery =
        !q ||
        u.nama.toLowerCase().includes(q) ||
        u.alamat.toLowerCase().includes(q) ||
        (u.kecamatan || '').toLowerCase().includes(q) ||
        (u.namaKetua || '').toLowerCase().includes(q);
      return matchTab && matchStatus && matchQuery;
    });
  }, [activeZoneUnits, zoneUnitTab, zoneUnitStatus, zoneUnitSearch]);

  // Quick lookup for PAC cards: counts of PR & PK inside each Kecamatan
  const kecamatanUnitSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        prTotal: number;
        prAktif: number;
        prNonAktif: number;
        prBelumAda: number;
        pkTotal: number;
        pkAktif: number;
        pkNonAktif: number;
        pkBelumAda: number;
      }
    >();

    allLocations.forEach((loc) => {
      if ((loc.jenjang !== 'Ranting' && loc.jenjang !== 'PK') || !loc.kecamatan) return;
      const key = normalizeKey(loc.kecamatan);
      const curr = map.get(key) || {
        prTotal: 0,
        prAktif: 0,
        prNonAktif: 0,
        prBelumAda: 0,
        pkTotal: 0,
        pkAktif: 0,
        pkNonAktif: 0,
        pkBelumAda: 0,
      };
      if (loc.jenjang === 'Ranting') {
        curr.prTotal += 1;
        if (loc.kepengurusanStatus === 'Aktif') curr.prAktif += 1;
        else if (loc.kepengurusanStatus === 'Non Aktif') curr.prNonAktif += 1;
        else curr.prBelumAda += 1;
      } else {
        curr.pkTotal += 1;
        if (loc.kepengurusanStatus === 'Aktif') curr.pkAktif += 1;
        else if (loc.kepengurusanStatus === 'Non Aktif') curr.pkNonAktif += 1;
        else curr.pkBelumAda += 1;
      }
      map.set(key, curr);
    });

    return map;
  }, [allLocations]);

  const filteredLocations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return mapScopedLocations.filter((l) => {
      const matchJenjang = activeJenjang === 'Semua' || l.jenjang === activeJenjang;
      const matchStatus =
        activeStatusFilter === 'Semua' || l.kepengurusanStatus === activeStatusFilter;
      const matchAkreditasi =
        activeAkreditasiFilter === 'Semua' ||
        (l.jenjang === 'PK' && (l.akreditasiGrade || 'Belum') === activeAkreditasiFilter);
      const matchZona = !activeZona || l.zona === activeZona;
      const matchSearch =
        !q ||
        l.nama.toLowerCase().includes(q) ||
        l.alamat.toLowerCase().includes(q) ||
        (l.kecamatan || '').toLowerCase().includes(q) ||
        l.zona.toLowerCase().includes(q) ||
        l.jenjang.toLowerCase().includes(q) ||
        l.status.toLowerCase().includes(q) ||
        (l.namaKetua || '').toLowerCase().includes(q) ||
        (l.asalSekolah || '').toLowerCase().includes(q) ||
        (l.nia || '').toLowerCase().includes(q) ||
        (l.akreditasiStatus || '').toLowerCase().includes(q);
      return matchJenjang && matchStatus && matchAkreditasi && matchZona && matchSearch;
    });
  }, [
    mapScopedLocations,
    activeJenjang,
    activeStatusFilter,
    activeAkreditasiFilter,
    activeZona,
    searchTerm,
  ]);

  // Quick entity search matches across both Pimpinan and Anggota (all organizations)
  const entitySearchMatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2) return [];
    const pool = [...ipnuLocations, ...ippnuLocations];
    const seen = new Set<string>();
    const matches: KepengurusanLocation[] = [];
    for (const l of pool) {
      if (seen.has(l.id)) continue;
      const hay = `${l.nama} ${l.alamat} ${l.kecamatan || ''} ${l.namaKetua || ''} ${l.asalSekolah || ''} ${l.nia || ''} ${l.jenjang}`.toLowerCase();
      if (hay.includes(q)) {
        seen.add(l.id);
        matches.push(l);
        if (matches.length >= 6) break;
      }
    }
    return matches;
  }, [searchTerm, ipnuLocations, ippnuLocations]);

  // Debounced OSM address/place search so typing a place/street resolves exact location
  useEffect(() => {
    const q = searchTerm.trim();
    if (q.length < 3) {
      setGeoSearchResults([]);
      setIsGeoSearching(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsGeoSearching(true);
      try {
        const res = await searchLocationCandidates({ address: q });
        if (!cancelled) {
          setGeoSearchResults(res);
        }
      } finally {
        if (!cancelled) {
          setIsGeoSearching(false);
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchTerm]);

  const handleRunManualGeoSearch = async () => {
    const q = searchTerm.trim();
    if (!q) return;
    setIsSearchDropdownOpen(true);
    setIsGeoSearching(true);
    try {
      const res = await searchLocationCandidates({ address: q });
      setGeoSearchResults(res);
      if (res.length > 0 && entitySearchMatches.length === 0) {
        const best = res[0];
        setSearchedLocationPin(best);
        setViewMode('map');
        setFocusAction({
          center: [best.lat, best.lng],
          zoom: best.precision === 'kecamatan' ? 14 : best.precision === 'village' ? 15 : 16,
          nonce: Date.now(),
        });
        setIsSearchDropdownOpen(false);
      } else if (res.length === 0 && entitySearchMatches.length === 0) {
        showToast(`Lokasi "${q}" tidak ditemukan di peta. Coba sertakan nama jalan, desa, atau kecamatan.`, 'info');
      }
    } finally {
      setIsGeoSearching(false);
    }
  };

  const handleSelectGeoCandidate = (cand: GeocodePlaceResult, linkedEntity?: KepengurusanLocation) => {
    setSearchedLocationPin({ ...cand, linkedEntity });
    setViewMode('map');
    setIsSearchDropdownOpen(false);
    setFocusAction({
      center: [cand.lat, cand.lng],
      zoom: cand.precision === 'kecamatan' ? 14 : cand.precision === 'village' ? 15 : 16,
      nonce: Date.now(),
    });
  };

  const handleSelectSearchEntity = async (loc: KepengurusanLocation) => {
    setIsSearchDropdownOpen(false);
    setViewMode('map');
    if (loc.organisasi === 'IPPNU' && selectedCabang !== 'IPPNU' && mapOrgScope !== 'all') {
      setMapOrgScope('all');
    } else if (loc.organisasi === 'IPNU' && selectedCabang !== 'IPNU' && mapOrgScope !== 'all') {
      setMapOrgScope('all');
    }

    // If the entity lacks custom coordinates, geocode its real address so it focuses on the searched street/village instead of kecamatan center
    if (loc.isApproximateCoords && loc.alamat && !/^Wilayah Kecamatan\s+/i.test(loc.alamat)) {
      setIsResolvingEntityId(loc.id);
      try {
        const res = await geocodeAddress({
          address: loc.alamat,
          kecamatan: loc.kecamatan,
          namaLembaga: loc.jenjang === 'Anggota' ? undefined : loc.nama,
        });
        if (res.precision === 'address' || res.precision === 'village') {
          setSearchedLocationPin({
            lat: res.lat,
            lng: res.lng,
            displayName: `${loc.nama} — ${res.displayName}`,
            shortName: loc.nama,
            precision: res.precision,
            linkedEntity: loc,
          });
          setFocusAction({
            center: [res.lat, res.lng],
            zoom: res.precision === 'address' ? 16 : 15,
            nonce: Date.now(),
          });
          showToast(`Lokasi diarahkan ke alamat: ${res.shortName || res.displayName}`, 'success');
          return;
        }
      } finally {
        setIsResolvingEntityId(null);
      }
    }

    setSearchedLocationPin({
      lat: loc.lat,
      lng: loc.lng,
      displayName: `${loc.nama} — ${loc.alamat}`,
      shortName: loc.nama,
      precision: loc.isApproximateCoords ? 'kecamatan' : 'address',
      linkedEntity: loc,
    });
    setFocusAction({
      center: [loc.lat, loc.lng],
      zoom: loc.isApproximateCoords ? 14 : 16,
      nonce: Date.now(),
    });
  };

  const pkDistributionStats = useMemo(() => {
    const pkOnly = mapScopedLocations.filter(
      (l) => l.jenjang === 'PK' && (!activeZona || l.zona === activeZona)
    );
    const counts: Record<AccreditationGradeKey, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      Proses: 0,
      Belum: 0,
    };
    let scoreSum = 0;
    let scoreCount = 0;

    pkOnly.forEach((pk) => {
      const g = pk.akreditasiGrade || 'Belum';
      counts[g] += 1;
      if (typeof pk.akreditasiScore === 'number' && Number.isFinite(pk.akreditasiScore)) {
        scoreSum += pk.akreditasiScore;
        scoreCount += 1;
      }
    });

    const territoryMode = clusterMode === 'zona' ? 'zona' : 'kecamatan';
    const territorial = clusterByTerritory(pkOnly, territoryMode).clusters;

    return {
      total: pkOnly.length,
      counts,
      accreditedTotal: counts.A + counts.B + counts.C + counts.D,
      avgScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
      territorialClusters: territorial,
      territoryMode,
    };
  }, [mapScopedLocations, activeZona, clusterMode]);

  const effectiveClusterColorBy: 'akreditasi' | 'kepengurusan' =
    clusterColorMode === 'akreditasi'
      ? 'akreditasi'
      : clusterColorMode === 'kepengurusan'
        ? 'kepengurusan'
        : activeJenjang === 'PK' || activeAkreditasiFilter !== 'Semua'
          ? 'akreditasi'
          : 'kepengurusan';

  const visibleGridLocations = useMemo(
    () => filteredLocations.slice(0, visibleLimit),
    [filteredLocations, visibleLimit]
  );

  // Children list when inspecting PAC (shows PR & PK in that kecamatan) or PC (shows all PACs)
  const modalChildren = useMemo(() => {
    if (!selectedItem) return [];
    if (selectedItem.jenjang === 'PAC' && selectedItem.kecamatan) {
      const targetKecKey = normalizeKey(selectedItem.kecamatan);
      return allLocations
        .filter(
          (l) =>
            (l.jenjang === 'Ranting' || l.jenjang === 'PK') &&
            normalizeKey(l.kecamatan) === targetKecKey
        )
        .sort((a, b) => {
          const statusRank = (s: KepengurusanStatusType) =>
            s === 'Aktif' ? 0 : s === 'Non Aktif' ? 1 : 2;
          const rA = statusRank(a.kepengurusanStatus);
          const rB = statusRank(b.kepengurusanStatus);
          if (rA !== rB) return rA - rB;
          if (a.jenjang !== b.jenjang) return a.jenjang === 'Ranting' ? -1 : 1;
          return a.nama.localeCompare(b.nama);
        });
    }
    if (selectedItem.jenjang === 'PC') {
      return allLocations
        .filter((l) => l.jenjang === 'PAC')
        .sort((a, b) => {
          const statusRank = (s: KepengurusanStatusType) =>
            s === 'Aktif' ? 0 : s === 'Non Aktif' ? 1 : 2;
          const rA = statusRank(a.kepengurusanStatus);
          const rB = statusRank(b.kepengurusanStatus);
          if (rA !== rB) return rA - rB;
          return a.nama.localeCompare(b.nama);
        });
    }
    return [];
  }, [selectedItem, allLocations]);

  const modalChildrenStats = useMemo(() => {
    const pr = modalChildren.filter((c) => c.jenjang === 'Ranting');
    const pk = modalChildren.filter((c) => c.jenjang === 'PK');
    const pac = modalChildren.filter((c) => c.jenjang === 'PAC');
    const countBy = (arr: KepengurusanLocation[]) => ({
      total: arr.length,
      aktif: arr.filter((x) => x.kepengurusanStatus === 'Aktif').length,
      nonAktif: arr.filter((x) => x.kepengurusanStatus === 'Non Aktif').length,
      belumAda: arr.filter((x) => x.kepengurusanStatus === 'Belum Ada Kepengurusan').length,
    });
    return {
      pr: countBy(pr),
      pk: countBy(pk),
      pac: countBy(pac),
    };
  }, [modalChildren]);

  const filteredModalChildren = useMemo(() => {
    const q = modalChildSearch.trim().toLowerCase();
    return modalChildren.filter((c) => {
      const matchType = modalChildType === 'Semua' || c.jenjang === modalChildType;
      const matchStatus =
        modalChildStatus === 'Semua' || c.kepengurusanStatus === modalChildStatus;
      const matchSearch =
        !q ||
        c.nama.toLowerCase().includes(q) ||
        (c.namaKetua || '').toLowerCase().includes(q) ||
        c.alamat.toLowerCase().includes(q);
      return matchType && matchStatus && matchSearch;
    });
  }, [modalChildren, modalChildType, modalChildStatus, modalChildSearch]);

  const parentPacForItem = useMemo(() => {
    if (!selectedItem || (selectedItem.jenjang !== 'Ranting' && selectedItem.jenjang !== 'PK') || !selectedItem.kecamatan) {
      return null;
    }
    const targetKey = normalizeKey(selectedItem.kecamatan);
    return (
      allLocations.find((l) => l.jenjang === 'PAC' && normalizeKey(l.kecamatan) === targetKey) ||
      null
    );
  }, [selectedItem, allLocations]);

  const handleFindNearest = () => {
    if (!navigator.geolocation) {
      showToast('Geolokasi tidak didukung pada perangkat ini', 'error');
      return;
    }
    const pool = filteredLocations.length > 0 ? filteredLocations : allLocations;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        let nearest: KepengurusanLocation | null = null;
        let minDistance = Infinity;
        pool.forEach((loc) => {
          if (loc.lat && loc.lng) {
            const dist = Math.sqrt(
              Math.pow(loc.lat - latitude, 2) + Math.pow(loc.lng - longitude, 2)
            );
            if (dist < minDistance) {
              minDistance = dist;
              nearest = loc;
            }
          }
        });
        if (nearest) {
          openModalItem(nearest);
        } else {
          showToast('Titik kepengurusan terdekat tidak ditemukan', 'error');
        }
      },
      (err) => showToast('Gagal mendapatkan lokasi: ' + err.message, 'error')
    );
  };

  const pcDefaultOrigin = useMemo<RoutePoint>(() => {
    const activePc = pcSummaryCards[selectedCabang];
    return {
      id: 'pc-kantor',
      label: `Kantor PC ${selectedCabang} Kab. Cirebon`,
      lat: activePc?.lat ?? SHARED_PC_COORDS.lat,
      lng: activePc?.lng ?? SHARED_PC_COORDS.lng,
      kind: 'pc',
    };
  }, [selectedCabang, pcSummaryCards]);

  const routePimpinanOptions = useMemo(() => {
    const rank: Record<JenjangKepengurusan, number> = { PC: 0, PAC: 1, Ranting: 2, PK: 3, Anggota: 4 };
    return [...allLocations].sort((a, b) => {
      if (rank[a.jenjang] !== rank[b.jenjang]) return rank[a.jenjang] - rank[b.jenjang];
      return a.nama.localeCompare(b.nama);
    });
  }, [allLocations]);

  const focusRouteBounds = (coords: [number, number][], origin?: RoutePoint | null, dest?: KepengurusanLocation | null) => {
    const pts: [number, number][] = [...coords];
    if (origin) pts.push([origin.lat, origin.lng]);
    if (dest) pts.push([dest.lat, dest.lng]);
    if (pts.length === 0) return;

    let minLat = pts[0][0];
    let maxLat = pts[0][0];
    let minLng = pts[0][1];
    let maxLng = pts[0][1];
    pts.forEach(([lat, lng]) => {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    });

    const latPad = Math.max(0.0035, (maxLat - minLat) * 0.16);
    const lngPad = Math.max(0.0035, (maxLng - minLng) * 0.16);
    setFocusAction({
      bounds: [
        [minLat - latPad, minLng - lngPad],
        [maxLat + latPad, maxLng + lngPad],
      ],
      zoom: 15,
      nonce: Date.now(),
    });
  };

  const entityToRouteOrigin = (loc: KepengurusanLocation): RoutePoint => ({
    id: loc.id,
    label:
      loc.jenjang === 'Anggota'
        ? `${loc.nama} (Anggota)`
        : `${loc.jenjang === 'Ranting' ? 'PR' : loc.jenjang} ${loc.nama}`,
    lat: loc.lat,
    lng: loc.lng,
    kind: loc.jenjang === 'Anggota' ? 'anggota' : 'pimpinan',
    alamat: loc.alamat,
    entity: loc,
  });

  const buildVirtualRouteLocation = (
    id: string,
    nama: string,
    lat: number,
    lng: number,
    alamat: string,
    jenjang: JenjangKepengurusan = 'PC'
  ): KepengurusanLocation => ({
    id,
    nama,
    jenjang,
    alamat,
    zona: 'Titik Peta',
    koorzon: '-',
    status: 'Titik Rute',
    kepengurusanStatus: 'Aktif',
    hasKepengurusan: true,
    lat,
    lng,
    source: 'wilayah',
  });

  const routeOriginToDest = (pt: RoutePoint): KepengurusanLocation => {
    if (pt.entity) return pt.entity;
    const matched = allLocations.find((l) => l.id === pt.id);
    if (matched) return matched;
    return buildVirtualRouteLocation(
      pt.id,
      pt.label,
      pt.lat,
      pt.lng,
      pt.alamat || pt.label,
      pt.kind === 'anggota' ? 'Anggota' : 'PC'
    );
  };

  const fetchRoute = async (origin: RoutePoint, dest: KepengurusanLocation, mode: TravelMode) => {
    const reqId = ++routeReqSeqRef.current;
    const sameSpot =
      Math.abs(origin.lat - dest.lat) < 0.00008 && Math.abs(origin.lng - dest.lng) < 0.00008;
    if (sameSpot) {
      setRouteData({
        coordinates: [
          [origin.lat, origin.lng],
          [dest.lat, dest.lng],
        ],
        distanceMeters: 0,
        durationSeconds: 0,
        steps: [
          {
            instruction: 'Titik awal dan lokasi tujuan berada pada titik yang sama.',
            roadName: dest.nama,
            distanceMeters: 0,
            durationSeconds: 0,
            location: [dest.lat, dest.lng],
          },
        ],
        fallback: false,
        mode,
      });
      setActiveStepIndex(0);
      setFocusAction({ center: [dest.lat, dest.lng], zoom: 16, nonce: Date.now() });
      showToast('Titik awal dan tujuan berada di lokasi yang sama.', 'info');
      return;
    }

    setIsCalculatingRoute(true);
    setActiveStepIndex(null);
    try {
      let nextRoute: RouteData | null = null;

      // 1. Primary server OSRM proxy (only when online)
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        try {
          const response = await authFetch('/api/maps/route', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              originLat: origin.lat,
              originLng: origin.lng,
              destLat: dest.lat,
              destLng: dest.lng,
              mode,
            }),
          });
          if (response.ok) {
            const payload = await response.json();
            if (Array.isArray(payload?.coordinates) && payload.coordinates.length >= 2) {
              nextRoute = {
                coordinates: payload.coordinates,
                distanceMeters: Number(payload.distanceMeters || 0),
                durationSeconds: Number(payload.durationSeconds || 0),
                steps: Array.isArray(payload.steps) ? payload.steps : [],
                fallback: Boolean(payload.fallback),
                mode,
              };
            }
          }
        } catch {
          // Will try direct OSRM client fallback below
        }

        // 2. Direct client OSRM fallback if proxy failed or returned straight-line fallback
        if (!nextRoute || nextRoute.fallback) {
          const directOsrm = await fetchDirectOsrmRoute(
            origin.lat,
            origin.lng,
            dest.lat,
            dest.lng,
            mode,
            dest.nama
          );
          if (directOsrm) {
            nextRoute = directOsrm;
          }
        }
      }

      // 3. Final offline / guaranteed Haversine fallback
      if (!nextRoute) {
        nextRoute = buildDirectFallbackRoute(
          origin.lat,
          origin.lng,
          dest.lat,
          dest.lng,
          mode,
          dest.nama
        );
      }

      if (reqId !== routeReqSeqRef.current) return;

      setRouteData(nextRoute);
      setShowRouteHud(true);
      focusRouteBounds(nextRoute.coordinates, origin, dest);
      if (nextRoute.fallback) {
        showToast(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'Mode offline — menampilkan estimasi rute jalur langsung.'
            : 'Jalur jalan sibuk — menampilkan estimasi jalur langsung.',
          'info'
        );
      }
    } finally {
      if (reqId === routeReqSeqRef.current) {
        setIsCalculatingRoute(false);
      }
    }
  };

  const startRouteToLocation = (dest: KepengurusanLocation) => {
    closeModal();
    setViewMode('map');
    setRouteDestination(dest);
    setShowRouteHud(true);
    setShowRouteSteps(false);
    setIsEditingRoute(false);
    setRouteSearchTarget(null);

    if (routeOrigin) {
      void fetchRoute(routeOrigin, dest, travelMode);
      return;
    }

    if (!navigator.geolocation) {
      setRouteOrigin(pcDefaultOrigin);
      showToast('GPS tidak tersedia — titik awal memakai Kantor PC Kab. Cirebon.', 'info');
      void fetchRoute(pcDefaultOrigin, dest, travelMode);
      return;
    }

    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocatingGps(false);
        const gpsOrigin: RoutePoint = {
          id: 'gps',
          label: 'Lokasi Saya (GPS)',
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          kind: 'gps',
        };
        setRouteOrigin(gpsOrigin);
        void fetchRoute(gpsOrigin, dest, travelMode);
      },
      () => {
        setIsLocatingGps(false);
        setRouteOrigin(pcDefaultOrigin);
        showToast('GPS tidak aktif — memakai titik awal Kantor PC Kab. Cirebon (dapat diganti).', 'info');
        void fetchRoute(pcDefaultOrigin, dest, travelMode);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
    );
  };

  const handleUseGpsOrigin = () => {
    if (!navigator.geolocation) {
      showToast('Geolokasi tidak didukung di browser ini.', 'error');
      return;
    }
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingGps(false);
        const gpsOrigin: RoutePoint = {
          id: 'gps',
          label: 'Lokasi Saya (GPS)',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          kind: 'gps',
        };
        setRouteOrigin(gpsOrigin);
        if (routeDestination) {
          void fetchRoute(gpsOrigin, routeDestination, travelMode);
        }
        showToast('Titik awal diperbarui ke lokasi GPS Anda.', 'success');
      },
      (err) => {
        setIsLocatingGps(false);
        showToast('Tidak dapat mengakses GPS: ' + err.message, 'error');
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleChangeOriginOption = (value: string) => {
    if (value === 'gps') {
      handleUseGpsOrigin();
      return;
    }
    let nextOrigin: RoutePoint | null = null;
    if (value === 'pc-kantor') {
      nextOrigin = pcDefaultOrigin;
    } else if (value === '__searched__' && searchedLocationPin) {
      nextOrigin = {
        id: '__searched__',
        label: searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0],
        lat: searchedLocationPin.lat,
        lng: searchedLocationPin.lng,
        kind: 'searched',
        alamat: searchedLocationPin.displayName,
        entity: searchedLocationPin.linkedEntity,
      };
    } else if (customOriginPoint && value === customOriginPoint.id) {
      nextOrigin = customOriginPoint;
    } else {
      const matched = allLocations.find((l) => l.id === value);
      if (matched) {
        nextOrigin = entityToRouteOrigin(matched);
      }
    }
    if (!nextOrigin) return;
    setRouteOrigin(nextOrigin);
    if (routeDestination) {
      void fetchRoute(nextOrigin, routeDestination, travelMode);
    }
  };

  const handleChangeDestinationOption = (locId: string) => {
    let dest: KepengurusanLocation | null = null;
    if (locId === 'pc-kantor') {
      dest = buildVirtualRouteLocation(
        'pc-kantor',
        pcDefaultOrigin.label,
        pcDefaultOrigin.lat,
        pcDefaultOrigin.lng,
        SHARED_PC_SECRETARIAT_ADDRESS,
        'PC'
      );
    } else if (locId === '__searched__' && searchedLocationPin) {
      dest = searchedLocationPin.linkedEntity
        ? {
            ...searchedLocationPin.linkedEntity,
            lat: searchedLocationPin.lat,
            lng: searchedLocationPin.lng,
          }
        : buildVirtualRouteLocation(
            '__searched__',
            searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0],
            searchedLocationPin.lat,
            searchedLocationPin.lng,
            searchedLocationPin.displayName,
            'PC'
          );
    } else if (customDestPoint && locId === customDestPoint.id) {
      dest = customDestPoint;
    } else {
      dest = allLocations.find((l) => l.id === locId) || null;
    }
    if (!dest) return;
    setRouteDestination(dest);
    setIsEditingRoute(false);
    setShowRouteSteps(false);
    const activeOrigin = routeOrigin || pcDefaultOrigin;
    if (!routeOrigin) setRouteOrigin(activeOrigin);
    void fetchRoute(activeOrigin, dest, travelMode);
  };

  const handleSearchRoutePlace = async () => {
    const q = routeSearchQuery.trim();
    if (q.length < 2) {
      showToast('Ketik minimal 2 karakter nama alamat, desa, atau tempat.', 'info');
      return;
    }
    setIsSearchingRoutePlace(true);
    try {
      const results = await searchLocationCandidates({ address: q });
      setRouteSearchResults(results);
      if (results.length === 0) {
        showToast(`Lokasi "${q}" tidak ditemukan. Tambahkan nama desa/kecamatan.`, 'info');
      }
    } finally {
      setIsSearchingRoutePlace(false);
    }
  };

  const handleSelectRouteSearchCandidate = (cand: GeocodePlaceResult) => {
    const title = cand.shortName || cand.displayName.split(',')[0];
    if (routeSearchTarget === 'origin') {
      const nextOrigin: RoutePoint = {
        id: `custom-orig-${Date.now()}`,
        label: title,
        lat: cand.lat,
        lng: cand.lng,
        kind: 'custom',
        alamat: cand.displayName,
      };
      setCustomOriginPoint(nextOrigin);
      setRouteOrigin(nextOrigin);
      setRouteSearchTarget(null);
      setRouteSearchQuery('');
      setRouteSearchResults([]);
      if (routeDestination) {
        void fetchRoute(nextOrigin, routeDestination, travelMode);
      }
    } else if (routeSearchTarget === 'dest') {
      const nextDest = buildVirtualRouteLocation(
        `custom-dest-${Date.now()}`,
        title,
        cand.lat,
        cand.lng,
        cand.displayName,
        'PC'
      );
      setCustomDestPoint(nextDest);
      setRouteDestination(nextDest);
      setRouteSearchTarget(null);
      setRouteSearchQuery('');
      setRouteSearchResults([]);
      setIsEditingRoute(false);
      const activeOrigin = routeOrigin || pcDefaultOrigin;
      if (!routeOrigin) setRouteOrigin(activeOrigin);
      void fetchRoute(activeOrigin, nextDest, travelMode);
    }
  };

  const handleChangeTravelMode = (nextMode: TravelMode) => {
    setTravelMode(nextMode);
    if (routeOrigin && routeDestination) {
      void fetchRoute(routeOrigin, routeDestination, nextMode);
    }
  };

  const handleSwapRoutePoints = () => {
    if (!routeOrigin || !routeDestination) return;
    const nextOrigin = entityToRouteOrigin(routeDestination);
    if (routeDestination.id === 'pc-kantor') {
      nextOrigin.kind = 'pc';
    } else if (routeDestination.id.startsWith('custom-')) {
      nextOrigin.kind = 'custom';
      nextOrigin.label = routeDestination.nama;
    }
    const nextDest = routeOriginToDest(routeOrigin);
    if (nextOrigin.kind === 'custom') setCustomOriginPoint(nextOrigin);
    if (nextDest.id.startsWith('custom-') || routeOrigin.kind === 'gps' || routeOrigin.kind === 'searched') {
      setCustomDestPoint(nextDest);
    }
    setRouteOrigin(nextOrigin);
    setRouteDestination(nextDest);
    void fetchRoute(nextOrigin, nextDest, travelMode);
  };

  const handleOpenRoutePlannerPanel = () => {
    setViewMode('map');
    setShowRouteHud((prev) => {
      const next = !prev;
      if (next) {
        const activeOrigin = routeOrigin || pcDefaultOrigin;
        if (!routeOrigin) setRouteOrigin(activeOrigin);
        if (!routeDestination && searchedLocationPin) {
          const pinDest = searchedLocationPin.linkedEntity
            ? {
                ...searchedLocationPin.linkedEntity,
                lat: searchedLocationPin.lat,
                lng: searchedLocationPin.lng,
              }
            : buildVirtualRouteLocation(
                '__searched__',
                searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0],
                searchedLocationPin.lat,
                searchedLocationPin.lng,
                searchedLocationPin.displayName,
                'PC'
              );
          setRouteDestination(pinDest);
          setIsEditingRoute(true);
          void fetchRoute(activeOrigin, pinDest, travelMode);
        } else if (!routeDestination) {
          setIsEditingRoute(true);
        }
      }
      return next;
    });
  };

  const clearRoute = () => {
    routeReqSeqRef.current += 1;
    setShowRouteHud(false);
    setIsEditingRoute(false);
    setShowRouteSteps(false);
    setRouteSearchTarget(null);
    setRouteSearchQuery('');
    setRouteSearchResults([]);
    setRouteData(null);
    setRouteDestination(null);
    setActiveStepIndex(null);
  };

  const resetAllFilters = () => {
    setActiveJenjang('Semua');
    setActiveStatusFilter('Semua');
    setActiveAkreditasiFilter('Semua');
    setMapOrgScope('active');
    setClusterColorMode('auto');
    handleSelectZona(null);
    setSearchTerm('');
    setSearchedLocationPin(null);
    setIsSearchDropdownOpen(false);
  };

  const activeFilterCount =
    (activeJenjang !== 'Semua' ? 1 : 0) +
    (activeStatusFilter !== 'Semua' ? 1 : 0) +
    (activeAkreditasiFilter !== 'Semua' ? 1 : 0) +
    (mapOrgScope !== 'active' ? 1 : 0) +
    (clusterColorMode !== 'auto' ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0 || activeZona !== null || searchTerm.trim() !== '';
  const activePcCard = pcSummaryCards[selectedCabang];
  const activePcInstagram =
    cabangConfigs[selectedCabang]?.instagramHandle ||
    (selectedCabang === 'IPNU' ? '@pcipnucirebonkab' : '@pcippnucirebonkab');

  return (
    <div className="font-sans overflow-hidden transition-colors duration-500 text-[var(--text-main)]">
      {/* Compact Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-black tracking-tight leading-none">
            Peta Kepengurusan
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            PC IPNU (7 Zona) &amp; PC IPPNU (6 Zona) · Kab. Cirebon
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-[var(--bg-card)] p-1 rounded-2xl border border-[var(--border-main)] shadow-sm">
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0',
              viewMode === 'map'
                ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]'
            )}
          >
            <MapIcon size={14} />
            <span>Peta</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('grid');
              setIsMapFullscreen(false);
            }}
            className={cn(
              'px-3.5 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0',
              viewMode === 'grid'
                ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]'
            )}
          >
            <Layers size={14} />
            <span>Daftar</span>
          </button>

          <span className="w-px h-5 bg-[var(--border-main)] mx-0.5 hidden sm:inline-block" aria-hidden="true" />

          <button
            type="button"
            onClick={handleOpenRoutePlannerPanel}
            className={cn(
              'px-3.5 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0',
              showRouteHud
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-sky-600 dark:text-sky-400 hover:bg-sky-500/10'
            )}
          >
            <Route size={14} />
            <span>Rute</span>
          </button>
          <button
            type="button"
            onClick={handleFindNearest}
            className="px-3.5 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1.5 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/10 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Compass size={14} />
            <span>Terdekat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('map');
              setIsMapFullscreen((prev) => !prev);
            }}
            aria-label={isMapFullscreen ? 'Perkecil peta ke ukuran normal' : 'Perbesar peta layar penuh'}
            className={cn(
              'px-3.5 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0',
              isMapFullscreen && viewMode === 'map'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-[var(--text-main)] hover:bg-[var(--bg-app)]'
            )}
          >
            {isMapFullscreen && viewMode === 'map' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isMapFullscreen && viewMode === 'map' ? 'Normal' : 'Full Layar'}</span>
          </button>
        </div>
      </div>

      {/* Unified Map-First Control Bar */}
      <div className="mb-3 p-2.5 sm:p-3 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center gap-2">
          {/* Segmented PC Switcher */}
          <div className="inline-flex p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] shrink-0 self-start xl:self-auto">
            {(['IPNU', 'IPPNU'] as const).map((cabang) => {
              const active = selectedCabang === cabang;
              const zoneCount = cabang === 'IPNU' ? 7 : 6;
              return (
                <button
                  key={cabang}
                  type="button"
                  onClick={() => handleSelectCabang(cabang)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5',
                    active
                      ? cabang === 'IPNU'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-teal-600 text-white shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  <span>PC {cabang}</span>
                  <span className={cn('text-[10px] font-semibold', active ? 'text-white/80' : 'opacity-70')}>
                    {zoneCount} Zona
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Input + Direct OSM Location & Entity Dropdown */}
          <div className="relative flex-1 min-w-[220px] z-[520]">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                />
                <input
                  type="text"
                  value={searchTerm}
                  onFocus={() => {
                    if (searchTerm.trim().length >= 2) setIsSearchDropdownOpen(true);
                  }}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setIsSearchDropdownOpen(e.target.value.trim().length >= 2);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRunManualGeoSearch();
                    } else if (e.key === 'Escape') {
                      setIsSearchDropdownOpen(false);
                    }
                  }}
                  placeholder="Cari pimpinan, anggota, atau alamat (Jl, No, Blok, RT/RW, Desa, Kec, Patokan)..."
                  className="w-full h-10 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-9 pr-8 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setGeoSearchResults([]);
                      setIsSearchDropdownOpen(false);
                    }}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleRunManualGeoSearch()}
                disabled={isGeoSearching || !searchTerm.trim()}
                title="Cari lokasi alamat tepat di peta"
                className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isGeoSearching ? <Loader2 size={13} className="animate-spin" /> : <Navigation size={13} />}
                <span className="hidden sm:inline">Cari Lokasi</span>
              </button>
            </div>

            {isSearchDropdownOpen && searchTerm.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-[44px] bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl shadow-2xl overflow-hidden max-h-[360px] overflow-y-auto divide-y divide-[var(--border-main)] z-[600]">
                <div className="px-3 py-1.5 bg-[var(--bg-app)] flex items-center justify-between text-[10px] font-bold text-[var(--text-muted)]">
                  <span>Hasil Pencarian Pimpinan, Anggota &amp; Alamat Peta</span>
                  <button
                    type="button"
                    onClick={() => setIsSearchDropdownOpen(false)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>

                {entitySearchMatches.length > 0 && (
                  <div className="py-1">
                    <p className="px-3 py-1 text-[9px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Pimpinan &amp; Anggota Terdaftar ({entitySearchMatches.length})
                    </p>
                    {entitySearchMatches.map((loc) => {
                      const meta = JENJANG_META[loc.jenjang];
                      const isResolving = isResolvingEntityId === loc.id;
                      return (
                        <button
                          key={`search-ent-${loc.id}`}
                          type="button"
                          onClick={() => void handleSelectSearchEntity(loc)}
                          className="w-full text-left px-3 py-2 hover:bg-emerald-500/10 flex items-start justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[var(--text-main)] truncate">
                                {loc.nama}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)] line-clamp-1">
                                {loc.alamat}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isResolving && <Loader2 size={11} className="animate-spin text-emerald-500" />}
                            <span
                              className="px-1.5 py-0.5 rounded text-[9px] font-black text-white"
                              style={{ backgroundColor: meta.colorHex }}
                            >
                              {loc.jenjang === 'Ranting' ? 'PR' : loc.jenjang}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="py-1">
                  <div className="px-3 py-1 flex items-center justify-between">
                    <p className="text-[9px] font-black uppercase tracking-wider text-sky-600 dark:text-sky-400">
                      Lokasi / Alamat di Peta {geoSearchResults.length > 0 ? `(${geoSearchResults.length})` : ''}
                    </p>
                    {isGeoSearching && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <Loader2 size={10} className="animate-spin" /> Mencari titik...
                      </span>
                    )}
                  </div>
                  {geoSearchResults.length > 0 ? (
                    geoSearchResults.map((cand, idx) => (
                      <button
                        key={`search-geo-${cand.lat}-${cand.lng}-${idx}`}
                        type="button"
                        onClick={() => handleSelectGeoCandidate(cand)}
                        className="w-full text-left px-3 py-2 hover:bg-sky-500/10 flex items-start justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <MapPin size={13} className="text-rose-500 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--text-main)] truncate">
                              {cand.shortName || cand.displayName.split(',')[0]}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] line-clamp-2 leading-snug">
                              {cand.displayName}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'px-1.5 py-0.5 rounded text-[9px] font-bold border shrink-0',
                            cand.precision === 'address'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : cand.precision === 'village'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          )}
                        >
                          {cand.precision === 'address'
                            ? 'Alamat/Tempat'
                            : cand.precision === 'village'
                              ? 'Desa/Kel.'
                              : 'Kecamatan'}
                        </span>
                      </button>
                    ))
                  ) : !isGeoSearching && searchTerm.trim().length >= 3 ? (
                    <p className="px-3 py-2 text-[11px] text-[var(--text-muted)]">
                      Klik tombol &ldquo;Cari Lokasi&rdquo; atau tekan Enter untuk mencari alamat spesifik di peta.
                    </p>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {/* Zona Selector + Drawer & Action Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Pilih zona wilayah"
              value={activeZona || ''}
              onChange={(e) => handleSelectZona(e.target.value || null)}
              className={cn(
                'h-10 px-3 rounded-xl border text-xs font-semibold bg-[var(--bg-app)] text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)] cursor-pointer max-w-[230px]',
                activeZona ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]' : 'border-[var(--border-main)]'
              )}
            >
              <option value="">Semua Zona ({activeZonesList.length})</option>
              {activeZonesList.map((z) => (
                <option key={`${selectedCabang}-${z.zona}`} value={z.zona}>
                  {z.zona} · {z.kecamatan.length} Kec ({z.kecamatan.slice(0, 2).join(', ')})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowFilterDrawer((prev) => !prev)}
              aria-expanded={showFilterDrawer}
              className={cn(
                'h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap',
                showFilterDrawer || activeFilterCount > 0
                  ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                  : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-[var(--accent-primary)]/50'
              )}
            >
              <SlidersHorizontal size={14} />
              <span>Filter</span>
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-primary)] text-white text-[10px] font-black tabular-nums leading-none">
                  {activeFilterCount}
                </span>
              )}
              {showFilterDrawer ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <button
              type="button"
              onClick={() => setShowAnalyticsDrawer((prev) => !prev)}
              aria-expanded={showAnalyticsDrawer}
              className={cn(
                'h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap',
                showAnalyticsDrawer
                  ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                  : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-[var(--accent-primary)]/50'
              )}
            >
              <BarChart3 size={14} />
              <span>Ringkasan &amp; PK</span>
              {showAnalyticsDrawer ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <button
              type="button"
              onClick={() => openModalItem(activePcCard)}
              className="h-10 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-[var(--accent-primary)]/50 text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
            >
              <Building2 size={14} />
              <span>Profil PC</span>
            </button>

            {isAdminOrDeveloper(role) && (
              <button
                type="button"
                onClick={() => openEditConfigModal(selectedCabang)}
                className="h-10 px-3 rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 hover:bg-[var(--accent-primary)]/20 text-xs font-bold text-[var(--accent-primary)] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <Edit3 size={13} />
                <span>Edit Koorzon</span>
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="h-10 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Drawer 1: Filter Jenjang, Status & Pengaturan Klaster Peta */}
        <AnimatePresence>
          {showFilterDrawer && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="pt-3 mt-3 border-t border-[var(--border-main)] space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[var(--text-muted)] mr-1.5 min-w-[58px]">
                    Jenjang
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveJenjang('Semua');
                      setActiveAkreditasiFilter('Semua');
                    }}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer',
                      activeJenjang === 'Semua'
                        ? 'bg-[var(--text-main)] text-[var(--bg-app)] border-[var(--text-main)]'
                        : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    <span>Semua</span>
                    <span className="text-[10px] opacity-75 tabular-nums">
                      {tierStatusBreakdown.Semua.total}
                    </span>
                  </button>

                  {JENJANG_ORDER.map((jenjang) => {
                    const meta = JENJANG_META[jenjang];
                    const isActive = activeJenjang === jenjang;
                    return (
                      <button
                        key={jenjang}
                        type="button"
                        onClick={() => {
                          setActiveJenjang(jenjang);
                          if (jenjang !== 'PK') setActiveAkreditasiFilter('Semua');
                        }}
                        className={cn(
                          'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer',
                          isActive
                            ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                            : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: meta.colorHex }}
                        />
                        <span>{jenjang === 'Ranting' ? 'PR / Ranting' : jenjang}</span>
                        <span className="text-[10px] opacity-75 tabular-nums">
                          {tierStatusBreakdown[jenjang].total}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[var(--text-muted)] mr-1.5 min-w-[58px]">
                    Status
                  </span>
                  {(
                    [
                      { id: 'Semua', label: 'Semua', count: tierStatusBreakdown[activeJenjang].total, icon: null },
                      { id: 'Aktif', label: 'Aktif', count: tierStatusBreakdown[activeJenjang].aktif, icon: CheckCircle2 },
                      { id: 'Non Aktif', label: 'Non Aktif', count: tierStatusBreakdown[activeJenjang].nonAktif, icon: AlertTriangle },
                      { id: 'Belum Ada Kepengurusan', label: 'Belum Ada', count: tierStatusBreakdown[activeJenjang].belumAda, icon: CircleDashed },
                    ] as const
                  ).map((st) => {
                    const active = activeStatusFilter === st.id;
                    const Icon = st.icon;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setActiveStatusFilter(st.id)}
                        className={cn(
                          'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer',
                          active
                            ? st.id === 'Aktif'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                              : st.id === 'Non Aktif'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                                : st.id === 'Belum Ada Kepengurusan'
                                  ? 'bg-slate-500/15 text-slate-800 dark:text-zinc-200 border-slate-500/40'
                                  : 'bg-[var(--text-main)] text-[var(--bg-app)] border-[var(--text-main)]'
                            : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        {Icon && <Icon size={12} />}
                        <span>{st.label}</span>
                        <span className="text-[10px] opacity-75 tabular-nums">{st.count}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2.5 border-t border-[var(--border-main)] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[var(--text-muted)] mr-1 inline-flex items-center gap-1">
                      <Network size={12} className="text-[var(--accent-primary)]" />
                      Klaster Peta
                    </span>
                    {(
                      [
                        { id: 'coordinate', label: 'Koordinat' },
                        { id: 'kecamatan', label: 'Kecamatan' },
                        { id: 'zona', label: 'Zona' },
                        { id: 'none', label: 'Semua Titik' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setClusterMode(mode.id);
                          setViewMode('map');
                        }}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer whitespace-nowrap',
                          clusterMode === mode.id
                            ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                            : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <button
                        type="button"
                        onClick={() => setMapOrgScope('active')}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                          mapOrgScope === 'active'
                            ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        PC {selectedCabang}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapOrgScope('all')}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                          mapOrgScope === 'all'
                            ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        IPNU &amp; IPPNU
                      </button>
                    </div>

                    <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <button
                        type="button"
                        onClick={() => setClusterColorMode('auto')}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                          clusterColorMode === 'auto'
                            ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        Warna Otomatis
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setClusterColorMode('akreditasi');
                          if (activeJenjang !== 'PK') setActiveJenjang('PK');
                        }}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                          effectiveClusterColorBy === 'akreditasi' && clusterColorMode !== 'auto'
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        Akreditasi PK
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Collapsible Drawer 2: Ringkasan Kepengurusan & Distribusi Akreditasi PK */}
        <AnimatePresence>
          {showAnalyticsDrawer && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="pt-3 mt-3 border-t border-[var(--border-main)] space-y-4">
                {/* Flat 4-column Jenjang Summary */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {JENJANG_ORDER.map((jenjang) => {
                    const meta = JENJANG_META[jenjang];
                    const stat = tierStatusBreakdown[jenjang];
                    const isSelected = activeJenjang === jenjang;
                    const pctTerdaftar = stat.total > 0 ? Math.round((stat.sudahAda / stat.total) * 100) : 0;

                    return (
                      <button
                        key={`stat-${jenjang}`}
                        type="button"
                        onClick={() => setActiveJenjang(isSelected ? 'Semua' : jenjang)}
                        className={cn(
                          'text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2',
                          isSelected
                            ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]'
                            : 'bg-[var(--bg-app)] border-[var(--border-main)] hover:border-[var(--accent-primary)]/40'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-main)]">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            {jenjang === 'Ranting' ? 'PR / Ranting' : jenjang}
                          </span>
                          <span className="text-xs font-black tabular-nums text-[var(--text-main)]">
                            {stat.total}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{stat.aktif} Aktif</span>
                          {' · '}
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">{stat.nonAktif} Vakum</span>
                          {' · '}
                          <span>{stat.belumAda} Kosong</span>
                        </p>
                        <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pctTerdaftar}%`, backgroundColor: meta.colorHex }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Akreditasi Komisariat (PK) */}
                <div className="pt-3 border-t border-[var(--border-main)] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Award size={15} className="text-[var(--accent-primary)]" />
                      <span className="font-bold text-[var(--text-main)]">
                        Akreditasi Komisariat (PK)
                      </span>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        · {pkDistributionStats.total} PK · {pkDistributionStats.accreditedTotal} terakreditasi CORE
                        {pkDistributionStats.avgScore !== null ? ` · Rata-rata skor ${pkDistributionStats.avgScore}` : ''}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveJenjang('PK');
                        setClusterColorMode('akreditasi');
                        if (clusterMode === 'none') setClusterMode('coordinate');
                        setViewMode('map');
                      }}
                      className={cn(
                        'px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto',
                        activeJenjang === 'PK'
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-[var(--accent-primary)]'
                      )}
                    >
                      <Crosshair size={13} />
                      <span>Fokus Peta Klaster PK</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {ACCREDITATION_ORDER.map((gradeKey) => {
                      const meta = ACCREDITATION_META[gradeKey];
                      const count = pkDistributionStats.counts[gradeKey];
                      const pct =
                        pkDistributionStats.total > 0
                          ? Math.round((count / pkDistributionStats.total) * 100)
                          : 0;
                      const isSelected = activeAkreditasiFilter === gradeKey;

                      return (
                        <button
                          key={`acc-stat-${gradeKey}`}
                          type="button"
                          onClick={() => {
                            const next = isSelected ? 'Semua' : gradeKey;
                            setActiveAkreditasiFilter(next);
                            if (next !== 'Semua') {
                              setActiveJenjang('PK');
                              setClusterColorMode('akreditasi');
                            }
                          }}
                          className={cn(
                            'text-left p-2.5 rounded-xl border transition-all cursor-pointer',
                            isSelected
                              ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-app)] border-[var(--border-main)] hover:border-[var(--accent-primary)]/50'
                          )}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="inline-flex items-center gap-1.5 font-bold text-[var(--text-main)]">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: meta.colorHex }}
                              />
                              {meta.shortLabel}
                            </span>
                            <span className="text-[10px] tabular-nums text-[var(--text-muted)]">{pct}%</span>
                          </div>
                          <p className="text-base font-black tabular-nums text-[var(--text-main)] mt-1 leading-none">
                            {count}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {pkDistributionStats.territorialClusters.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-[11px] font-bold text-[var(--text-muted)]">
                        Klaster Terpadat:
                      </span>
                      {pkDistributionStats.territorialClusters.slice(0, 6).map((cl) => (
                        <button
                          key={`top-cl-${cl.id}`}
                          type="button"
                          onClick={() => {
                            setActiveJenjang('PK');
                            setClusterColorMode('akreditasi');
                            setViewMode('map');
                            setFocusAction({
                              bounds: cl.bounds,
                              zoom: 14,
                              nonce: Date.now(),
                            });
                          }}
                          className="px-2.5 py-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-[var(--accent-primary)] text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 cursor-pointer transition-all"
                        >
                          <span>{cl.label}</span>
                          <span className="text-[10px] font-bold tabular-nums text-[var(--accent-primary)]">
                            {cl.count} PK
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Zone Detail Panel (shown smoothly whenever a specific Zone is selected) */}
        <AnimatePresence>
          {activeZoneDef && (
            <motion.div
              key={`${selectedCabang}-${activeZoneDef.zona}`}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-3 pt-3 border-t border-[var(--border-main)] space-y-3"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-black text-[var(--accent-primary)]">
                      PC {selectedCabang} · {activeZoneDef.zona}
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="font-bold text-[var(--text-main)]">
                      {activeZoneDef.wilayah}
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--text-muted)]">
                      Koorzon: <strong className="text-[var(--text-main)]">{activeZoneDef.koorzon}</strong>
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {activeZoneDef.alamat}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isAdminOrDeveloper(role) && (
                    <button
                      type="button"
                      onClick={() => openEditConfigModal(selectedCabang)}
                      className="px-2.5 py-1.5 rounded-xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-[11px] font-bold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/20 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={12} />
                      <span>Edit Zona</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectZona(null)}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    Tutup Zona
                  </button>
                </div>
              </div>

              {/* Kecamatan Quick Buttons + Quiet Unit Totals */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeZoneDef.kecamatan.map((kecName) => {
                    const pacLoc = allLocations.find(
                      (l) => l.jenjang === 'PAC' && normalizeKey(l.kecamatan) === normalizeKey(kecName)
                    );
                    const badgeStyle = pacLoc
                      ? getStatusBadgeClasses(pacLoc.kepengurusanStatus)
                      : getStatusBadgeClasses('Belum Ada Kepengurusan');
                    return (
                      <button
                        key={kecName}
                        type="button"
                        onClick={() => pacLoc && openModalItem(pacLoc)}
                        className="px-2.5 py-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-[var(--accent-primary)] text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <span className={cn('w-2 h-2 rounded-full', badgeStyle.dot)} />
                        <span>Kec. {kecName}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  PAC: <strong className="text-[var(--text-main)]">{activeZoneUnitCounts.pac.total}</strong> ({activeZoneUnitCounts.pac.aktif} aktif)
                  {' · '}
                  PR: <strong className="text-[var(--text-main)]">{activeZoneUnitCounts.pr.total}</strong> ({activeZoneUnitCounts.pr.aktif} aktif)
                  {' · '}
                  PK: <strong className="text-[var(--text-main)]">{activeZoneUnitCounts.pk.total}</strong> ({activeZoneUnitCounts.pk.aktif} aktif)
                </div>
              </div>

              {/* Filter & List of Units in Selected Zone */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'Semua', label: `Semua (${activeZoneUnitCounts.total})` },
                      { id: 'PAC', label: `PAC (${activeZoneUnitCounts.pac.total})` },
                      { id: 'Ranting', label: `PR (${activeZoneUnitCounts.pr.total})` },
                      { id: 'PK', label: `PK (${activeZoneUnitCounts.pk.total})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setZoneUnitTab(t.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer',
                        zoneUnitTab === t.id
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {t.label}
                    </button>
                  ))}

                  <span className="w-px h-4 bg-[var(--border-main)] mx-1 hidden sm:inline-block" aria-hidden="true" />

                  {(
                    [
                      { id: 'Semua', label: 'Semua Status' },
                      { id: 'Aktif', label: 'Aktif' },
                      { id: 'Non Aktif', label: 'Non Aktif' },
                      { id: 'Belum Ada Kepengurusan', label: 'Belum Ada' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setZoneUnitStatus(st.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer',
                        zoneUnitStatus === st.id
                          ? 'bg-[var(--text-main)] text-[var(--bg-app)] border-[var(--text-main)]'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]'
                      )}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-64">
                  <Search
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={zoneUnitSearch}
                    onChange={(e) => setZoneUnitSearch(e.target.value)}
                    placeholder={`Cari unit di ${activeZoneDef.zona}...`}
                    className="w-full h-8 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-8 pr-3 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                {filteredZoneUnits.length === 0 ? (
                  <div className="md:col-span-2 lg:col-span-3 py-6 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-main)] rounded-xl">
                    Tidak ada PAC, PR, atau PK sesuai filter pada {activeZoneDef.zona}.
                  </div>
                ) : (
                  filteredZoneUnits.map((unit) => {
                    const meta = JENJANG_META[unit.jenjang];
                    const badge = getStatusBadgeClasses(unit.kepengurusanStatus);
                    return (
                      <button
                        key={`zone-unit-${unit.id}`}
                        type="button"
                        onClick={() => openModalItem(unit)}
                        className="text-left p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-[var(--accent-primary)]/50 transition-all flex items-center justify-between gap-2 cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            <span className="font-bold text-[var(--text-main)]">
                              {unit.jenjang === 'Ranting' ? 'PR' : unit.jenjang}
                            </span>
                            <span>·</span>
                            <span className="truncate">Kec. {unit.kecamatan}</span>
                          </div>
                          <p className="text-xs font-bold text-[var(--text-main)] group-hover:text-[var(--accent-primary)] truncate mt-0.5">
                            {unit.nama}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">
                          <span className={cn('w-1.5 h-1.5 rounded-full', badge.dot)} />
                          <span>{unit.status}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Quiet Context Line Directly Above Map */}
      <div className="mb-3 px-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span>
          Menampilkan <strong className="text-[var(--text-main)] tabular-nums">{filteredLocations.length}</strong> titik{' '}
          <strong className="text-[var(--text-main)]">
            {mapOrgScope === 'all' ? 'IPNU & IPPNU' : `PC ${selectedCabang}`}
          </strong>
          {' · '}Ketua: <strong className="text-[var(--text-main)]">{activePcCard.namaKetua || '-'}</strong>
          {' · '}
          <span className="font-mono text-[11px]">{activePcInstagram}</span>
          {activeJenjang !== 'Semua' ? ` · ${JENJANG_META[activeJenjang].label}` : ''}
          {activeAkreditasiFilter !== 'Semua'
            ? ` · ${ACCREDITATION_META[activeAkreditasiFilter].label}`
            : ''}
          {activeStatusFilter !== 'Semua' ? ` · ${activeStatusFilter}` : ''}
          {activeZona ? ` · ${activeZona}` : ''}
        </span>

        <div className="flex items-center gap-3 text-[11px]">
          <button
            type="button"
            onClick={() => openModalItem(activePcCard)}
            className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            Lihat 40 PAC
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              setActiveJenjang('PK');
              setClusterColorMode('akreditasi');
              setViewMode('map');
            }}
            className="font-semibold text-[var(--text-main)] hover:text-[var(--accent-primary)] cursor-pointer"
          >
            Fokus PK ({pkDistributionStats.total})
          </button>
        </div>
      </div>

      {/* Content Area */}
      <AnimatePresence mode="wait">
        {viewMode === 'grid' ? (
          <motion.div
            key="grid"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-5"
          >
            {filteredLocations.length === 0 ? (
              <div className="p-10 text-center bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl">
                <MapPin size={28} className="mx-auto mb-2.5 text-[var(--text-muted)] opacity-50" />
                <p className="text-sm font-bold text-[var(--text-main)]">
                  Tidak ada data kepengurusan sesuai filter saat ini
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Coba ubah jenjang kepengurusan, status, zona, atau kata kunci pencarian.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {visibleGridLocations.map((loc) => {
                    const meta = JENJANG_META[loc.jenjang];
                    const badgeStyle = getStatusBadgeClasses(loc.kepengurusanStatus);
                    const accGrade: AccreditationGradeKey = loc.akreditasiGrade || 'Belum';
                    const accMeta = ACCREDITATION_META[accGrade];
                    const unitStats =
                      loc.jenjang === 'PAC' && loc.kecamatan
                        ? kecamatanUnitSummary.get(normalizeKey(loc.kecamatan))
                        : null;

                    return (
                      <div
                        key={`grid-${loc.id}`}
                        onClick={() => openModalItem(loc)}
                        className="bg-[var(--bg-card)] border border-[var(--border-main)] p-4 sm:p-5 rounded-2xl group hover:border-[var(--accent-primary)]/50 transition-all cursor-pointer flex flex-col h-full shadow-sm hover:shadow-md"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] mb-2">
                          <div className="flex items-center gap-1.5 font-bold text-[var(--text-muted)] min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            <span className="text-[var(--text-main)]">
                              {loc.jenjang === 'Ranting' ? 'PR' : loc.jenjang} {loc.organisasi || selectedCabang}
                            </span>
                            <span>·</span>
                            <span className="truncate">{loc.zona}</span>
                          </div>

                          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold shrink-0">
                            {loc.jenjang === 'PK' && (
                              <span className="text-[var(--accent-primary)] font-black">
                                {accMeta.shortLabel} ·
                              </span>
                            )}
                            <span className={cn('w-2 h-2 rounded-full', badgeStyle.dot)} />
                            <span className="text-[var(--text-muted)]">{loc.status}</span>
                          </div>
                        </div>

                        <h3 className="font-bold text-base leading-snug mb-1.5 group-hover:text-[var(--accent-primary)] transition-colors text-[var(--text-main)]">
                          {loc.nama}
                        </h3>

                        <p className="text-[var(--text-muted)] text-xs line-clamp-2 mb-3 leading-relaxed flex-1">
                          {loc.alamat}
                        </p>

                        {loc.jenjang === 'PK' && (
                          <p className="text-[11px] text-[var(--text-muted)] mb-3 tabular-nums">
                            {loc.akreditasiStatus || accMeta.label}
                            {typeof loc.akreditasiScore === 'number' ? ` · Skor ${loc.akreditasiScore.toFixed(1)}` : ''}
                          </p>
                        )}

                        {unitStats && (
                          <p className="text-[11px] text-[var(--text-muted)] mb-3 tabular-nums">
                            PR {unitStats.prAktif}/{unitStats.prTotal} Aktif · PK {unitStats.pkAktif}/{unitStats.pkTotal} Aktif
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-main)] text-xs">
                          <span className="text-[11px] font-semibold text-[var(--text-main)] truncate">
                            {loc.namaKetua || loc.koorzon}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startRouteToLocation(loc);
                            }}
                            title={`Buat rute ke ${loc.nama}`}
                            className="px-2.5 py-1.5 rounded-xl bg-sky-600/10 text-sky-600 dark:text-sky-400 border border-sky-500/25 hover:bg-sky-600 hover:text-white transition-colors text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Route size={11} />
                            <span>Rute</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {filteredLocations.length > visibleLimit && (
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                      className="px-5 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--accent-primary)] transition-all cursor-pointer"
                    >
                      Muat Lebih Banyak ({filteredLocations.length - visibleLimit} tersisa)
                    </button>
                    <button
                      onClick={() => setVisibleLimit(filteredLocations.length)}
                      className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-xs font-bold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/20 transition-all cursor-pointer"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                )}
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="map"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              'bg-[var(--bg-card)] overflow-hidden transition-all duration-300',
              isMapFullscreen
                ? 'fixed inset-0 z-[850] w-screen h-[100dvh]'
                : 'relative h-[68vh] lg:h-[75vh] rounded-2xl lg:rounded-3xl border border-[var(--border-main)] shadow-lg'
            )}
          >
            <MapComponent
              locations={filteredLocations.map((loc) => ({
                lat: loc.lat,
                lng: loc.lng,
              }))}
              fitBoundsKey={`${mapOrgScope}-${selectedCabang}-${activeJenjang}-${activeStatusFilter}-${activeAkreditasiFilter}-${activeZona || 'all'}`}
              focusAction={focusAction}
              isFullscreen={isMapFullscreen}
            >
              <MapClusterLayer
                items={filteredLocations}
                clusterMode={clusterMode}
                colorBy={effectiveClusterColorBy}
                fallbackCabangLabel={selectedCabang}
                onSelectItem={(item) => openModalItem(item as KepengurusanLocation)}
                onNavigateToItem={(item) => startRouteToLocation(item as KepengurusanLocation)}
                onExpandClusterToPoints={() => setClusterMode('coordinate')}
              />

              <SearchedLocationPinLayer pin={searchedLocationPin} />

              <MapRouteOverlay
                coordinates={routeData?.coordinates}
                fallback={routeData?.fallback}
                origin={routeOrigin}
                destination={routeDestination}
                activeStepIndex={activeStepIndex}
                activeStep={
                  routeData && activeStepIndex !== null ? routeData.steps[activeStepIndex] : null
                }
              />
            </MapComponent>

            {/* Floating Searched Location Card */}
            {searchedLocationPin && (
              <div className="absolute top-14 left-3 z-[455] max-w-xs w-[calc(100%-24px)] sm:w-80 bg-zinc-950/92 text-white backdrop-blur-md border border-rose-500/40 rounded-2xl p-3 shadow-2xl space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={cn(
                        'inline-block px-1.5 py-0.5 rounded text-[9px] font-black uppercase border mb-1',
                        searchedLocationPin.precision === 'address'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : searchedLocationPin.precision === 'village'
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                            : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      )}
                    >
                      {searchedLocationPin.precision === 'address'
                        ? 'Titik Alamat / Tempat'
                        : searchedLocationPin.precision === 'village'
                          ? 'Area Desa / Kelurahan'
                          : 'Pusat Kecamatan'}
                    </span>
                    <p className="text-xs font-black leading-snug truncate">
                      {searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0]}
                    </p>
                    <p className="text-[10px] text-zinc-300 line-clamp-2 leading-snug">
                      {searchedLocationPin.displayName}
                    </p>
                    <p className="text-[10px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                      {searchedLocationPin.lat.toFixed(5)}, {searchedLocationPin.lng.toFixed(5)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSearchedLocationPin(null)}
                    aria-label="Tutup pin pencarian"
                    className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  {searchedLocationPin.linkedEntity && (
                    <button
                      type="button"
                      onClick={() => openModalItem(searchedLocationPin.linkedEntity!)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Detail Data
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const destObj: KepengurusanLocation = searchedLocationPin.linkedEntity
                        ? {
                            ...searchedLocationPin.linkedEntity,
                            lat: searchedLocationPin.lat,
                            lng: searchedLocationPin.lng,
                          }
                        : {
                            id: `geo-dest-${Date.now()}`,
                            nama: searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0],
                            jenjang: 'PC',
                            alamat: searchedLocationPin.displayName,
                            zona: 'Lokasi Pencarian',
                            koorzon: '-',
                            status: 'Titik Peta',
                            kepengurusanStatus: 'Aktif',
                            hasKepengurusan: true,
                            lat: searchedLocationPin.lat,
                            lng: searchedLocationPin.lng,
                            source: 'wilayah',
                          };
                      startRouteToLocation(destObj);
                    }}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Route size={11} />
                    <span>Rute ke Sini</span>
                  </button>
                </div>
              </div>
            )}

            {/* Compact Floating Route HUD (minimal footprint so map & route line remain unobstructed) */}
            <AnimatePresence>
              {showRouteHud && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-3 z-[460] w-auto sm:w-[340px] max-h-[55vh] flex flex-col bg-zinc-950/92 text-white backdrop-blur-md border border-white/15 rounded-2xl shadow-2xl overflow-hidden"
                >
                  {/* Expandable Turn-by-Turn Steps (placed above compact bar when opened) */}
                  {showRouteSteps && routeData && routeDestination && !isCalculatingRoute && !isLocatingGps && (
                    <div className="max-h-52 overflow-y-auto custom-scrollbar border-b border-zinc-800 p-2 space-y-1 bg-zinc-950/60">
                      {routeData.steps.map((step, idx) => {
                        const isSelectedStep = activeStepIndex === idx;
                        return (
                          <button
                            key={`step-${idx}`}
                            type="button"
                            onClick={() => {
                              setActiveStepIndex(idx);
                              if (step.location) {
                                setFocusAction({
                                  center: step.location,
                                  zoom: 16,
                                  nonce: Date.now(),
                                });
                              }
                            }}
                            className={cn(
                              'w-full text-left px-2 py-1.5 rounded-xl transition-all flex items-start gap-2 cursor-pointer',
                              isSelectedStep
                                ? 'bg-sky-600/25 text-white'
                                : 'text-zinc-200 hover:bg-white/5'
                            )}
                          >
                            <span
                              className={cn(
                                'w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums',
                                idx === routeData.steps.length - 1
                                  ? 'bg-red-600 text-white'
                                  : isSelectedStep
                                    ? 'bg-sky-500 text-white'
                                    : 'bg-zinc-800 text-zinc-300'
                              )}
                            >
                              {idx + 1}
                            </span>
                            <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2">
                              <span className="text-[11px] font-medium leading-snug">
                                {step.instruction}
                              </span>
                              {step.distanceMeters > 0 && (
                                <span className="text-[10px] font-mono tabular-nums text-sky-300 shrink-0">
                                  {formatRouteDistance(step.distanceMeters)}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Expandable Origin / Destination & Mode Editor */}
                  {(isEditingRoute || !routeDestination) && (
                    <div className="p-2.5 border-b border-zinc-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                          {(
                            [
                              { id: 'driving', label: 'Kendaraan', Icon: Car },
                              { id: 'cycling', label: 'Sepeda', Icon: Bike },
                              { id: 'walking', label: 'Jalan', Icon: Footprints },
                            ] as const
                          ).map(({ id, label, Icon }) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => handleChangeTravelMode(id)}
                              disabled={isCalculatingRoute}
                              className={cn(
                                'px-2 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-60',
                                travelMode === id
                                  ? 'bg-sky-600 text-white'
                                  : 'text-zinc-400 hover:text-white'
                              )}
                            >
                              <Icon size={11} />
                              <span>{label}</span>
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (routeDestination) setIsEditingRoute(false);
                            else clearRoute();
                          }}
                          aria-label={routeDestination ? 'Tutup ubah rute' : 'Tutup panel rute'}
                          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-sky-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                            A
                          </span>
                          <select
                            aria-label="Pilih titik awal perjalanan"
                            value={
                              routeOrigin?.kind === 'gps'
                                ? 'gps'
                                : routeOrigin?.kind === 'pc'
                                  ? 'pc-kantor'
                                  : routeOrigin?.id || 'pc-kantor'
                            }
                            onChange={(e) => handleChangeOriginOption(e.target.value)}
                            className="flex-1 min-w-0 h-8 bg-zinc-900 border border-zinc-700 rounded-lg px-2 text-[11px] font-medium text-white focus:outline-none focus:border-sky-500"
                          >
                            <option value="gps">
                              {routeOrigin?.kind === 'gps' ? 'Lokasi Saya (GPS Aktif)' : 'Gunakan Lokasi GPS Saya'}
                            </option>
                            <option value="pc-kantor">Kantor PC {selectedCabang} Kab. Cirebon</option>
                            {searchedLocationPin && (
                              <option value="__searched__">
                                Pin Pencarian · {searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0]}
                              </option>
                            )}
                            {customOriginPoint && (
                              <option value={customOriginPoint.id}>
                                Alamat Kustom · {customOriginPoint.label}
                              </option>
                            )}
                            {routePimpinanOptions.map((loc) => (
                              <option key={`orig-${loc.id}`} value={loc.id}>
                                {loc.jenjang === 'Ranting' ? 'PR' : loc.jenjang} · {loc.nama}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              setRouteSearchTarget((prev) => (prev === 'origin' ? null : 'origin'));
                              setRouteSearchQuery('');
                              setRouteSearchResults([]);
                            }}
                            title="Cari alamat / lokasi awal"
                            className={cn(
                              'h-8 w-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors',
                              routeSearchTarget === 'origin'
                                ? 'bg-sky-600 border-sky-500 text-white'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:text-white hover:border-sky-500'
                            )}
                          >
                            <Search size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={handleUseGpsOrigin}
                            disabled={isLocatingGps}
                            title="Deteksi GPS sekarang"
                            className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-700 text-sky-400 hover:text-white hover:border-sky-500 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {isLocatingGps ? <Loader2 size={13} className="animate-spin" /> : <LocateFixed size={13} />}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                            B
                          </span>
                          <select
                            aria-label="Pilih lokasi tujuan perjalanan"
                            value={routeDestination?.id || ''}
                            onChange={(e) => handleChangeDestinationOption(e.target.value)}
                            className="flex-1 min-w-0 h-8 bg-zinc-900 border border-zinc-700 rounded-lg px-2 text-[11px] font-medium text-white focus:outline-none focus:border-emerald-500"
                          >
                            <option value="">-- Pilih Lokasi Tujuan --</option>
                            <option value="pc-kantor">Kantor PC {selectedCabang} Kab. Cirebon</option>
                            {searchedLocationPin && (
                              <option value="__searched__">
                                Pin Pencarian · {searchedLocationPin.shortName || searchedLocationPin.displayName.split(',')[0]}
                              </option>
                            )}
                            {customDestPoint && (
                              <option value={customDestPoint.id}>
                                Alamat Kustom · {customDestPoint.nama}
                              </option>
                            )}
                            {routePimpinanOptions.map((loc) => (
                              <option key={`dest-${loc.id}`} value={loc.id}>
                                {loc.jenjang === 'Ranting' ? 'PR' : loc.jenjang} · {loc.nama}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              setRouteSearchTarget((prev) => (prev === 'dest' ? null : 'dest'));
                              setRouteSearchQuery('');
                              setRouteSearchResults([]);
                            }}
                            title="Cari alamat / lokasi tujuan"
                            className={cn(
                              'h-8 w-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors',
                              routeSearchTarget === 'dest'
                                ? 'bg-emerald-600 border-emerald-500 text-white'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:text-white hover:border-emerald-500'
                            )}
                          >
                            <Search size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={handleSwapRoutePoints}
                            disabled={!routeDestination || !routeOrigin}
                            title="Tukar titik awal dan tujuan"
                            className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ArrowUpDown size={13} />
                          </button>
                        </div>

                        {routeSearchTarget && (
                          <div className="pt-1 space-y-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={routeSearchQuery}
                                onChange={(e) => setRouteSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSearchRoutePlace();
                                  }
                                }}
                                placeholder={
                                  routeSearchTarget === 'origin'
                                    ? 'Cari alamat awal (Jl, Blok, RT/RW, Desa, Kec, Patokan)...'
                                    : 'Cari alamat tujuan (Jl, Blok, RT/RW, Desa, Kec, Patokan)...'
                                }
                                className="flex-1 min-w-0 h-8 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-500"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSearchRoutePlace()}
                                disabled={isSearchingRoutePlace}
                                className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                              >
                                {isSearchingRoutePlace ? <Loader2 size={11} className="animate-spin" /> : <Navigation size={11} />}
                                <span>Cari</span>
                              </button>
                            </div>

                            {routeSearchResults.length > 0 && (
                              <div className="max-h-32 overflow-y-auto bg-zinc-900 border border-zinc-800 rounded-lg divide-y divide-zinc-800">
                                {routeSearchResults.map((cand, idx) => (
                                  <button
                                    key={`rt-cand-${cand.lat}-${cand.lng}-${idx}`}
                                    type="button"
                                    onClick={() => handleSelectRouteSearchCandidate(cand)}
                                    className="w-full text-left px-2.5 py-1.5 hover:bg-white/10 transition-colors cursor-pointer"
                                  >
                                    <p className="text-[11px] font-bold text-white truncate">
                                      {cand.shortName || cand.displayName.split(',')[0]}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 line-clamp-1">{cand.displayName}</p>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Always-Compact Summary Bar */}
                  <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                    {isCalculatingRoute || isLocatingGps ? (
                      <div className="flex items-center gap-2 text-xs text-zinc-200 py-0.5">
                        <Loader2 size={14} className="animate-spin text-sky-400 shrink-0" />
                        <span className="font-semibold">
                          {isLocatingGps ? 'Mendeteksi GPS...' : 'Menghitung rute...'}
                        </span>
                      </div>
                    ) : routeData && routeDestination ? (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-black text-emerald-400 tabular-nums">
                            {formatRouteDuration(routeData.durationSeconds)}
                          </span>
                          <span className="text-zinc-500">·</span>
                          <span className="font-bold text-white tabular-nums">
                            {formatRouteDistance(routeData.distanceMeters)}
                          </span>
                          {routeData.fallback && (
                            <>
                              <span className="text-zinc-500">·</span>
                              <span className="text-[10px] text-amber-300 font-semibold">Estimasi</span>
                            </>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-300 truncate mt-0.5">
                          {routeOrigin?.label || 'Titik awal'} →{' '}
                          <strong className="text-white">{routeDestination.nama}</strong>
                        </p>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-zinc-300 truncate">
                          Pilih tujuan di atas atau klik pin di peta
                        </p>
                      </div>
                    )}

                    {/* Compact Action Icons */}
                    <div className="flex items-center gap-1 shrink-0">
                      {routeDestination && (
                        <>
                          <button
                            type="button"
                            onClick={() => setIsEditingRoute((prev) => !prev)}
                            title="Ubah titik awal, tujuan, atau kendaraan"
                            className={cn(
                              'p-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer',
                              isEditingRoute
                                ? 'bg-sky-600 text-white'
                                : 'bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800'
                            )}
                          >
                            <Edit3 size={13} />
                          </button>

                          {routeData && (
                            <button
                              type="button"
                              onClick={() => setShowRouteSteps((prev) => !prev)}
                              title={`Petunjuk arah (${routeData.steps.length} langkah)`}
                              className={cn(
                                'px-2 py-1.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer',
                                showRouteSteps
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800'
                              )}
                            >
                              <span>Arah</span>
                              {showRouteSteps ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              routeData && focusRouteBounds(routeData.coordinates, routeOrigin, routeDestination)
                            }
                            disabled={!routeData}
                            title="Fokuskan seluruh rute di peta"
                            className="p-1.5 rounded-lg bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <Crosshair size={13} />
                          </button>

                          <a
                            href={`https://www.google.com/maps/dir/?api=1&${
                              routeOrigin ? `origin=${routeOrigin.lat},${routeOrigin.lng}&` : ''
                            }destination=${routeDestination.lat},${routeDestination.lng}&travelmode=${
                              travelMode === 'cycling'
                                ? 'bicycling'
                                : travelMode === 'walking'
                                  ? 'walking'
                                  : 'driving'
                            }`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Buka navigasi di Google Maps"
                            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                          >
                            <ExternalLink size={13} />
                          </a>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={clearRoute}
                        aria-label="Tutup navigasi rute"
                        title="Tutup rute"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Floating Fullscreen Toggle + Fullscreen Quick Cluster Controls */}
            <div className="absolute top-3 left-3 max-w-[calc(100%-220px)] sm:max-w-none z-[450] flex flex-wrap items-center gap-2 pointer-events-none">
              <button
                type="button"
                onClick={() => setIsMapFullscreen((prev) => !prev)}
                title={
                  isMapFullscreen
                    ? 'Perkecil peta ke ukuran normal (ESC)'
                    : 'Perbesar peta ke ukuran layar penuh'
                }
                aria-label={
                  isMapFullscreen
                    ? 'Perkecil peta ke ukuran normal'
                    : 'Perbesar peta ke ukuran layar penuh'
                }
                className={cn(
                  'pointer-events-auto px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-xl border backdrop-blur-md flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0',
                  isMapFullscreen
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50'
                    : 'bg-zinc-950/90 hover:bg-zinc-900 text-white border-zinc-700/80'
                )}
              >
                {isMapFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{isMapFullscreen ? 'Perkecil Normal' : 'Perbesar Full Layar'}</span>
                {isMapFullscreen && (
                  <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-black/25 text-[9px] font-bold tracking-wider">
                    ESC
                  </span>
                )}
              </button>

              {isMapFullscreen && (
                <div className="pointer-events-auto flex flex-wrap items-center gap-1 bg-zinc-950/90 backdrop-blur-md border border-zinc-800 rounded-xl p-1 shadow-xl">
                  {(
                    [
                      { id: 'coordinate', label: 'Koordinat' },
                      { id: 'kecamatan', label: 'Kecamatan' },
                      { id: 'zona', label: 'Zona' },
                      { id: 'none', label: 'Titik' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setClusterMode(mode.id)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0',
                        clusterMode === mode.id
                          ? 'bg-[var(--accent-primary)] text-white shadow'
                          : 'text-zinc-300 hover:text-white hover:bg-white/10'
                      )}
                    >
                      {mode.label}
                    </button>
                  ))}
                  <div className="w-px h-4 bg-zinc-700 mx-0.5" />
                  <button
                    type="button"
                    onClick={() => setMapOrgScope((prev) => (prev === 'active' ? 'all' : 'active'))}
                    className={cn(
                      'px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0',
                      mapOrgScope === 'all'
                        ? 'bg-emerald-600 text-white'
                        : 'text-zinc-300 hover:text-white hover:bg-white/10'
                    )}
                  >
                    {mapOrgScope === 'all' ? 'IPNU & IPPNU' : `PC ${selectedCabang}`}
                  </button>
                </div>
              )}
            </div>

            {/* Interactive Map Legend Overlay */}
            <div
              className={cn(
                'absolute bottom-4 left-4 z-[400] bg-zinc-950/90 backdrop-blur-md border border-zinc-800 rounded-2xl p-3 shadow-2xl max-w-xs space-y-2.5',
                showRouteHud && 'hidden md:block'
              )}
            >
              {effectiveClusterColorBy === 'akreditasi' ? (
                <>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                      Klaster Akreditasi PK ({mapOrgScope === 'all' ? 'IPNU & IPPNU' : `PC ${selectedCabang}`})
                    </p>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                      {ACCREDITATION_ORDER.map((gradeKey) => {
                        const meta = ACCREDITATION_META[gradeKey];
                        const active =
                          activeAkreditasiFilter === 'Semua' || activeAkreditasiFilter === gradeKey;
                        return (
                          <button
                            key={gradeKey}
                            type="button"
                            onClick={() =>
                              setActiveAkreditasiFilter(
                                activeAkreditasiFilter === gradeKey ? 'Semua' : gradeKey
                              )
                            }
                            className={cn(
                              'flex items-center gap-2 text-left text-[11px] font-bold transition-opacity cursor-pointer',
                              active ? 'opacity-100 text-white' : 'opacity-40 text-zinc-400'
                            )}
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-white shrink-0"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            <span className="truncate tabular-nums">
                              {meta.shortLabel} ({pkDistributionStats.counts[gradeKey]})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-zinc-800 text-[10px] text-zinc-300">
                    Lingkaran donat menampilkan proporsi akreditasi &amp; koordinat wilayah.
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-zinc-400 mb-1.5">
                      {mapOrgScope === 'all' ? 'IPNU & IPPNU' : `PC ${selectedCabang}`} · Legenda Jenjang
                    </p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                      {JENJANG_ORDER.map((j) => {
                        const meta = JENJANG_META[j];
                        const active = activeJenjang === 'Semua' || activeJenjang === j;
                        return (
                          <button
                            key={j}
                            type="button"
                            onClick={() => setActiveJenjang(activeJenjang === j ? 'Semua' : j)}
                            className={cn(
                              'flex items-center gap-2 text-left text-[11px] font-bold transition-opacity cursor-pointer',
                              active ? 'opacity-100 text-white' : 'opacity-40 text-zinc-400'
                            )}
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-white shrink-0"
                              style={{ backgroundColor: meta.colorHex }}
                            />
                            <span className="tabular-nums">
                              {j} ({tierStatusBreakdown[j].total})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center gap-3 text-[10px] font-semibold text-zinc-300">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      Aktif
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      Non Aktif
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-slate-400" />
                      Belum Ada
                    </span>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Detail Modal */}
      <AnimatePresence>
        {selectedItem && (
          <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-2 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeModal}
              className="absolute inset-0 bg-black/85 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              className={cn(
                'relative w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col',
                modalChildren.length > 0 ? 'max-w-3xl' : 'max-w-xl'
              )}
            >
              <div className="shrink-0 bg-gradient-to-br from-[var(--accent-primary)] to-[var(--bg-primary)] px-4 py-4 sm:px-5 sm:py-4 relative overflow-hidden">
                {selectedItem.logoUrl ? (
                  <img
                    src={selectedItem.logoUrl}
                    alt={selectedItem.nama}
                    className="absolute inset-0 w-full h-full object-cover opacity-40 mix-blend-overlay"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <MapIcon className="absolute -right-8 -bottom-8 text-white/10 w-36 h-36 rotate-12" />
                )}

                <button
                  onClick={closeModal}
                  className="absolute top-3.5 right-3.5 w-8 h-8 bg-black/25 backdrop-blur-md rounded-lg flex items-center justify-center text-white hover:bg-black/45 transition-all z-20 cursor-pointer"
                >
                  <X size={16} />
                </button>

                {parentItem && (
                  <button
                    type="button"
                    onClick={() => openModalItem(parentItem, null)}
                    className="relative z-20 mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/30 backdrop-blur-md text-white text-[11px] font-bold hover:bg-black/50 transition-all cursor-pointer"
                  >
                    <ArrowLeft size={12} />
                    <span>Kembali ke {parentItem.nama}</span>
                  </button>
                )}

                <div className="relative z-10 flex items-center gap-3 pr-10">
                  <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center text-white shadow-lg overflow-hidden shrink-0">
                    {selectedItem.logoUrl ? (
                      <img
                        src={selectedItem.logoUrl}
                        alt="Logo"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <MapPin size={22} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span
                        className="text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-md border border-white/30"
                        style={{ backgroundColor: JENJANG_META[selectedItem.jenjang].colorHex }}
                      >
                        {JENJANG_META[selectedItem.jenjang].label} · {selectedItem.organisasi || selectedCabang}
                      </span>
                      <span className="bg-white/20 backdrop-blur-md text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-md border border-white/20">
                        {selectedItem.zona}
                      </span>
                      <span
                        className={cn(
                          'text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md border backdrop-blur-md',
                          selectedItem.kepengurusanStatus === 'Aktif'
                            ? 'bg-emerald-500/80 text-white border-emerald-300/60'
                            : selectedItem.kepengurusanStatus === 'Non Aktif'
                              ? 'bg-amber-500/80 text-white border-amber-300/60'
                              : 'bg-zinc-900/70 text-zinc-200 border-white/20'
                        )}
                      >
                        {selectedItem.status}
                      </span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-snug line-clamp-2">
                      {selectedItem.nama}
                    </h2>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar space-y-3.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-0.5">
                    <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-wider">
                      {selectedItem.namaKetua ? 'Ketua / Pimpinan' : 'Koordinator Zona'}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-main)] truncate">
                      {selectedItem.namaKetua || selectedItem.koorzon}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-0.5">
                    <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-wider">
                      Status Database
                    </p>
                    <div className="flex items-center gap-1.5">
                      <div
                        className={cn(
                          'w-2 h-2 rounded-full shrink-0',
                          getStatusBadgeClasses(selectedItem.kepengurusanStatus).dot
                        )}
                      />
                      <p className="text-xs font-bold text-[var(--text-main)] truncate">
                        {selectedItem.hasKepengurusan
                          ? `${selectedItem.status}`
                          : 'Belum Ada'}
                      </p>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-0.5">
                    <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-wider">
                      {selectedItem.excellentRating !== undefined ? 'Skor Rata-rata' : 'Kecamatan'}
                    </p>
                    <p className="text-xs font-black text-[var(--text-main)] truncate">
                      {selectedItem.excellentRating !== undefined
                        ? selectedItem.excellentRating.toFixed(1)
                        : selectedItem.kecamatan || 'Kab. Cirebon'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-0.5">
                    <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-wider">
                      Kontak / Khidmat
                    </p>
                    <p className="text-xs font-bold text-[var(--text-main)] truncate">
                      {selectedItem.noHp || selectedItem.masaKhidmat || '-'}
                    </p>
                  </div>
                </div>

                <div className="bg-[var(--bg-app)] border border-[var(--border-main)] p-3 rounded-xl space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-wider">
                        Alamat &amp; Wilayah Koordinat
                      </p>
                      <p className="text-xs text-[var(--text-main)] leading-snug">
                        {selectedItem.alamat}
                      </p>
                    </div>
                    <div className="flex flex-col sm:items-end gap-1 shrink-0">
                      <p className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                        {selectedItem.lat.toFixed(5)}, {selectedItem.lng.toFixed(5)}
                      </p>
                      {selectedItem.isApproximateCoords ? (
                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                          Perkiraan pusat wilayah (belum dipin presisi)
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          Titik koordinat tersinkron
                        </span>
                      )}
                    </div>
                  </div>

                  {isAdminOrDeveloper(role) && selectedItem.jenjang === 'PC' && (
                    <div className="pt-2 border-t border-[var(--border-main)] flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const org = selectedItem.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU';
                          closeModal();
                          openEditConfigModal(org);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)]/10 hover:bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] text-[11px] font-bold transition-all cursor-pointer"
                      >
                        <Edit3 size={12} />
                        <span>Sesuaikan Alamat &amp; Titik Kantor PC</span>
                      </button>
                    </div>
                  )}

                  {isAdminOrDeveloper(role) &&
                    selectedItem.jenjang !== 'PC' &&
                    selectedItem.firestoreCol &&
                    selectedItem.firestoreId && (
                      <div className="pt-2 border-t border-[var(--border-main)] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingItemPin((prev) => !prev);
                              setItemPinDraft({ lat: selectedItem.lat, lng: selectedItem.lng });
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--border-main)] text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold transition-all cursor-pointer"
                          >
                            <MapPin size={12} className="text-emerald-500" />
                            <span>{isEditingItemPin ? 'Tutup Editor Pin' : 'Sesuaikan Titik Peta'}</span>
                          </button>

                          {isEditingItemPin && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isGeocodingItemPin}
                                onClick={async () => {
                                  setIsGeocodingItemPin(true);
                                  try {
                                    const res = await geocodeAddress({
                                      address: selectedItem.alamat,
                                      kecamatan: selectedItem.kecamatan,
                                      namaLembaga: selectedItem.nama,
                                    });
                                    setItemPinDraft({ lat: res.lat, lng: res.lng });
                                    showToast(
                                      res.precision === 'address' || res.precision === 'village'
                                        ? 'Titik disinkronkan dengan alamat. Klik Simpan Titik.'
                                        : 'Alamat belum terindeks, geser pin pada peta lalu klik Simpan Titik.',
                                      res.precision === 'address' || res.precision === 'village' ? 'success' : 'info'
                                    );
                                  } finally {
                                    setIsGeocodingItemPin(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500/10 hover:bg-teal-500/20 text-teal-600 dark:text-teal-400 border border-teal-500/30 text-[10px] font-bold transition-all disabled:opacity-50"
                              >
                                {isGeocodingItemPin ? <Loader2 size={11} className="animate-spin" /> : <Navigation size={11} />}
                                <span>Cari dari Alamat</span>
                              </button>
                              <button
                                type="button"
                                disabled={isSavingItemPin}
                                onClick={handleSaveDetailItemPin}
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold transition-all disabled:opacity-50"
                              >
                                <Save size={11} />
                                <span>{isSavingItemPin ? 'Menyimpan...' : 'Simpan Titik'}</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {isEditingItemPin && (
                          <MapPicker
                            lat={itemPinDraft.lat}
                            lng={itemPinDraft.lng}
                            heightClassName="h-44"
                            initialQuery={selectedItem.alamat || ''}
                            contextKecamatan={selectedItem.kecamatan}
                            contextNamaLembaga={selectedItem.nama}
                            searchPlaceholder="Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                            onChange={(newLat, newLng) => setItemPinDraft({ lat: newLat, lng: newLng })}
                          />
                        )}
                      </div>
                    )}
                </div>

                {selectedItem.jenjang === 'PK' && (
                  <div className="bg-[var(--bg-app)] border border-[var(--border-main)] p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest">
                        Status Akreditasi Komisariat (CORE)
                      </p>
                      <p className="text-sm font-black text-[var(--text-main)]">
                        {selectedItem.akreditasiStatus || 'Belum Terakreditasi'}
                      </p>
                      {(selectedItem.tahapPembinaan || selectedItem.akreditasiPeriod) && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {[selectedItem.tahapPembinaan, selectedItem.akreditasiPeriod]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <span
                      className={cn(
                        'px-3 py-1.5 rounded-xl text-xs font-black border tabular-nums',
                        ACCREDITATION_META[selectedItem.akreditasiGrade || 'Belum'].badgeClasses
                      )}
                    >
                      {typeof selectedItem.akreditasiScore === 'number'
                        ? `${ACCREDITATION_META[selectedItem.akreditasiGrade || 'Belum'].shortLabel} (${selectedItem.akreditasiScore.toFixed(1)})`
                        : ACCREDITATION_META[selectedItem.akreditasiGrade || 'Belum'].shortLabel}
                    </span>
                  </div>
                )}

                {/* Quick Jump to Parent PAC if viewing PR or PK directly */}
                {parentPacForItem && !parentItem && (
                  <button
                    type="button"
                    onClick={() => openModalItem(parentPacForItem, null)}
                    className="w-full p-3.5 rounded-2xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-xs font-black text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/20 transition-all flex items-center justify-between cursor-pointer"
                  >
                    <span>
                      Lihat Semua PR &amp; PK di Kec. {parentPacForItem.kecamatan} ({parentPacForItem.status})
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )}

                {/* Child PR & PK (for PAC) or Child PAC (for PC) */}
                {modalChildren.length > 0 && (
                  <div className="pt-4 border-t border-[var(--border-main)] space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black uppercase tracking-wider text-[var(--text-main)] flex items-center gap-2">
                          <Users size={15} className="text-[var(--accent-primary)]" />
                          {selectedItem.jenjang === 'PAC'
                            ? `Daftar PR & PK ${selectedCabang} di Kec. ${selectedItem.kecamatan}`
                            : `Daftar 40 PAC ${selectedCabang} se-Kabupaten Cirebon`}
                        </h3>
                      </div>
                    </div>

                    {selectedItem.jenjang === 'PAC' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                        <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                          <div className="flex items-center justify-between font-black text-[var(--text-main)]">
                            <span className="flex items-center gap-1.5">
                              <MapPin size={12} className="text-amber-500" />
                              Ranting / PR ({modalChildrenStats.pr.total} Desa)
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Aktif: {modalChildrenStats.pr.aktif}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400">
                              Non Aktif: {modalChildrenStats.pr.nonAktif}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              Belum Ada: {modalChildrenStats.pr.belumAda}
                            </span>
                          </div>
                        </div>

                        <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                          <div className="flex items-center justify-between font-black text-[var(--text-main)]">
                            <span className="flex items-center gap-1.5">
                              <School size={12} className="text-teal-500" />
                              Komisariat / PK ({modalChildrenStats.pk.total} Sekolah)
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Aktif: {modalChildrenStats.pk.aktif}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400">
                              Non Aktif: {modalChildrenStats.pk.nonAktif}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              Belum Ada: {modalChildrenStats.pk.belumAda}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-wrap gap-3 text-[11px] font-bold">
                        <span className="text-[var(--text-main)]">Total PAC: {modalChildrenStats.pac.total}</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Aktif: {modalChildrenStats.pac.aktif}
                        </span>
                        <span className="text-amber-600 dark:text-amber-400">
                          Non Aktif: {modalChildrenStats.pac.nonAktif}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Belum Ada Kepengurusan: {modalChildrenStats.pac.belumAda}
                        </span>
                      </div>
                    )}

                    {/* Modal Child Filters */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Search
                          size={13}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        />
                        <input
                          type="text"
                          value={modalChildSearch}
                          onChange={(e) => setModalChildSearch(e.target.value)}
                          placeholder={
                            selectedItem.jenjang === 'PAC'
                              ? 'Cari desa (PR) atau sekolah (PK)...'
                              : 'Cari PAC Kecamatan...'
                          }
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl py-1.5 pl-8 pr-3 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                      </div>

                      {selectedItem.jenjang === 'PAC' && (
                        <div className="flex items-center gap-1">
                          {(
                            [
                              { id: 'Semua', label: 'Semua' },
                              { id: 'Ranting', label: 'PR' },
                              { id: 'PK', label: 'PK' },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setModalChildType(t.id)}
                              className={cn(
                                'px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase border transition-all cursor-pointer',
                                modalChildType === t.id
                                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                  : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]'
                              )}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'Semua', label: 'Semua Status' },
                          { id: 'Aktif', label: 'Aktif' },
                          { id: 'Non Aktif', label: 'Non Aktif' },
                          { id: 'Belum Ada Kepengurusan', label: 'Belum Ada' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setModalChildStatus(st.id)}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer',
                            modalChildStatus === st.id
                              ? 'bg-[var(--text-main)] text-[var(--bg-app)] border-[var(--text-main)]'
                              : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]'
                          )}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                      {filteredModalChildren.length === 0 ? (
                        <p className="text-center py-6 text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-main)] rounded-2xl">
                          Tidak ada unit PR / PK yang cocok dengan filter ini.
                        </p>
                      ) : (
                        filteredModalChildren.map((child) => {
                          const childMeta = JENJANG_META[child.jenjang];
                          const childBadge = getStatusBadgeClasses(child.kepengurusanStatus);
                          return (
                            <button
                              key={child.id}
                              type="button"
                              onClick={() => openModalItem(child, selectedItem)}
                              className="w-full text-left p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-[var(--accent-primary)]/50 transition-all flex items-center justify-between gap-3 cursor-pointer group"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={cn(
                                    'px-2 py-0.5 rounded-lg text-[9px] font-black uppercase border shrink-0',
                                    childMeta.badgeBg,
                                    childMeta.badgeText,
                                    childMeta.badgeBorder
                                  )}
                                >
                                  {child.jenjang === 'Ranting' ? 'PR' : child.jenjang}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[var(--text-main)] group-hover:text-[var(--accent-primary)] truncate">
                                    {child.nama}
                                  </p>
                                  <p className="text-[10px] text-[var(--text-muted)] truncate">
                                    {child.namaKetua
                                      ? `Ketua: ${child.namaKetua}`
                                      : child.alamat}
                                  </p>
                                </div>
                              </div>

                              <span
                                className={cn(
                                  'px-2.5 py-1 rounded-xl text-[9px] font-black uppercase border shrink-0 inline-flex items-center gap-1',
                                  childBadge.pill
                                )}
                              >
                                <span className={cn('w-1.5 h-1.5 rounded-full', childBadge.dot)} />
                                {child.status}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => startRouteToLocation(selectedItem)}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black py-3.5 px-4 rounded-2xl flex items-center justify-center gap-2.5 transition-all active:scale-95 shadow-lg shadow-emerald-600/20 cursor-pointer"
                  >
                    <Route size={18} />
                    TAMPILKAN RUTE DI PETA
                  </button>
                  <a
                    href={
                      selectedItem.lat && selectedItem.lng
                        ? `https://www.google.com/maps/dir/?api=1&destination=${selectedItem.lat},${selectedItem.lng}`
                        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            selectedItem.alamat + ' ' + selectedItem.nama
                          )}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sm:w-auto bg-[var(--text-main)] text-[var(--bg-app)] font-black py-3.5 px-5 rounded-2xl flex items-center justify-center gap-2 hover:opacity-90 transition-all active:scale-95"
                  >
                    <Navigation size={16} />
                    Google Maps
                  </a>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Admin Edit Modal: Alamat Kantor PC & Pembagian Koorzon */}
      <AnimatePresence>
        {isEditConfigOpen && editForm && (
          <div className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center p-2 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isSavingConfig && setIsEditConfigOpen(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-md"
            />
            <motion.form
              onSubmit={handleSaveCabangConfig}
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              className="relative w-full max-w-6xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden shadow-2xl max-h-[94dvh] flex flex-col"
            >
              <div className="px-4 py-3 border-b border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-app)] shrink-0">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <h2 className="text-base sm:text-lg font-black text-[var(--text-main)] truncate">
                    Edit Alamat &amp; Koorzon PC {editCabang}
                  </h2>
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] gap-1">
                    {(['IPNU', 'IPPNU'] as const).map((org) => (
                      <button
                        key={org}
                        type="button"
                        onClick={() => openEditConfigModal(org)}
                        className={cn(
                          'px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0',
                          editCabang === org
                            ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        PC {org} ({org === 'IPNU' ? '7 Zona' : '6 Zona'})
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={() => setIsEditConfigOpen(false)}
                  className="w-8 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-3.5 sm:p-4 overflow-y-auto custom-scrollbar space-y-3 flex-1">
                {/* PC Office Identity — compact multi-column row */}
                <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1">
                        Nama Lembaga Cabang
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={editForm.namaLembaga}
                        onChange={(e) =>
                          setEditForm((prev) => prev && { ...prev, namaLembaga: e.target.value })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1">
                        Nama Ketua Cabang
                      </label>
                      <input
                        type="text"
                        maxLength={160}
                        value={editForm.namaKetua}
                        onChange={(e) =>
                          setEditForm((prev) => prev && { ...prev, namaKetua: e.target.value })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1">
                        Akun Instagram Resmi
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={editForm.instagramHandle}
                        onChange={(e) =>
                          setEditForm((prev) => prev && { ...prev, instagramHandle: e.target.value })
                        }
                        placeholder="@pcipnucirebonkab"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1">
                        Masa Khidmat
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={editForm.masaKhidmat}
                        onChange={(e) =>
                          setEditForm((prev) => prev && { ...prev, masaKhidmat: e.target.value })
                        }
                        placeholder="2025–2027"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
                    <div className="lg:col-span-7 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Alamat Kantor Sekretariat PC
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isGeocodingConfig}
                            onClick={handleGeocodeConfigAddress}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            {isGeocodingConfig ? <Loader2 size={11} className="animate-spin" /> : <Navigation size={11} />}
                            <span>Cari Titik dari Alamat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHasManualConfigPin(true);
                              setEditForm(
                                (prev) =>
                                  prev && {
                                    ...prev,
                                    alamatKantor: SHARED_PC_SECRETARIAT_ADDRESS,
                                    lat: SHARED_PC_COORDS.lat,
                                    lng: SHARED_PC_COORDS.lng,
                                  }
                              );
                            }}
                            className="text-[10px] font-bold text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            Pakai Alamat Sekretariat Bersama
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        required
                        maxLength={500}
                        value={editForm.alamatKantor}
                        onChange={(e) =>
                          setEditForm((prev) => prev && { ...prev, alamatKantor: e.target.value })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="font-bold text-[var(--text-muted)]">Koordinat Pin:</span>
                        <input
                          type="number"
                          step="0.000001"
                          value={editForm.lat}
                          onChange={(e) => {
                            setHasManualConfigPin(true);
                            setEditForm((prev) => prev && { ...prev, lat: parseFloat(e.target.value) || 0 });
                          }}
                          aria-label="Latitude PC"
                          className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none"
                        />
                        <input
                          type="number"
                          step="0.000001"
                          value={editForm.lng}
                          onChange={(e) => {
                            setHasManualConfigPin(true);
                            setEditForm((prev) => prev && { ...prev, lng: parseFloat(e.target.value) || 0 });
                          }}
                          aria-label="Longitude PC"
                          className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="lg:col-span-5 space-y-2 lg:mt-5">
                      <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editForm.syncSameAddress}
                          onChange={(e) =>
                            setEditForm(
                              (prev) => prev && { ...prev, syncSameAddress: e.target.checked }
                            )
                          }
                          className="w-4 h-4 accent-[var(--accent-primary)] rounded shrink-0"
                        />
                        <CopyCheck size={14} className="text-[var(--accent-primary)] shrink-0" />
                        <span className="leading-snug">
                          Samakan alamat &amp; titik PC IPNU &amp; IPPNU
                        </span>
                      </label>
                    </div>
                  </div>

                  <MapPicker
                    lat={editForm.lat}
                    lng={editForm.lng}
                    heightClassName="h-44"
                    initialQuery={editForm.alamatKantor || ''}
                    contextKecamatan={extractKecamatanFromText(editForm.alamatKantor) || 'Weru'}
                    contextNamaLembaga={editForm.namaLembaga}
                    searchPlaceholder="Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                    onChange={(newLat, newLng) => {
                      setHasManualConfigPin(true);
                      setEditForm((prev) => prev && { ...prev, lat: newLat, lng: newLng });
                    }}
                  />
                </div>

                {/* Zone List — compact 2-column desktop grid eliminating vertical void */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-black uppercase tracking-widest text-[var(--text-main)]">
                      Daftar Zona &amp; Koorzon PC {editCabang} ({editForm.zones.length} Zona)
                    </h3>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Kecamatan dipisahkan tanda koma
                    </span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                    {editForm.zones.map((z, idx) => (
                      <div
                        key={`${editCabang}-edit-${idx}`}
                        className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2"
                      >
                        <div className="grid grid-cols-12 gap-2">
                          <div className="col-span-4">
                            <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-0.5">
                              Nama Zona
                            </label>
                            <input
                              type="text"
                              value={z.zona}
                              onChange={(e) =>
                                setEditForm((prev) => {
                                  if (!prev) return prev;
                                  const nextZones = [...prev.zones];
                                  nextZones[idx] = { ...nextZones[idx], zona: e.target.value };
                                  return { ...prev, zones: nextZones };
                                })
                              }
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                            />
                          </div>
                          <div className="col-span-8">
                            <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-0.5">
                              Nama Koorzon (Koordinator Zona)
                            </label>
                            <input
                              type="text"
                              value={z.koorzon}
                              onChange={(e) =>
                                setEditForm((prev) => {
                                  if (!prev) return prev;
                                  const nextZones = [...prev.zones];
                                  nextZones[idx] = { ...nextZones[idx], koorzon: e.target.value };
                                  return { ...prev, zones: nextZones };
                                })
                              }
                              placeholder="Nama Koorzon sesuai IG"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-0.5">
                              Label Wilayah Zona
                            </label>
                            <input
                              type="text"
                              value={z.wilayah}
                              onChange={(e) =>
                                setEditForm((prev) => {
                                  if (!prev) return prev;
                                  const nextZones = [...prev.zones];
                                  nextZones[idx] = { ...nextZones[idx], wilayah: e.target.value };
                                  return { ...prev, zones: nextZones };
                                })
                              }
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-0.5">
                              Kecamatan Cakupan
                            </label>
                            <input
                              type="text"
                              value={z.kecamatanText}
                              onChange={(e) =>
                                setEditForm((prev) => {
                                  if (!prev) return prev;
                                  const nextZones = [...prev.zones];
                                  nextZones[idx] = { ...nextZones[idx], kecamatanText: e.target.value };
                                  return { ...prev, zones: nextZones };
                                })
                              }
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold text-[var(--text-muted)] block mb-0.5">
                            Alamat / Posko Zona
                          </label>
                          <input
                            type="text"
                            value={z.alamat}
                            onChange={(e) =>
                              setEditForm((prev) => {
                                if (!prev) return prev;
                                const nextZones = [...prev.zones];
                                nextZones[idx] = { ...nextZones[idx], alamat: e.target.value };
                                return { ...prev, zones: nextZones };
                              })
                            }
                            className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-4 py-2.5 border-t border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-between gap-3 shrink-0">
                <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
                  Menampilkan seluruh {editForm.zones.length} zona PC {editCabang}
                </span>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={isSavingConfig}
                    onClick={() => setIsEditConfigOpen(false)}
                    className="px-4 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingConfig}
                    className="px-5 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Save size={14} />
                    <span>{isSavingConfig ? 'Menyimpan...' : `Simpan PC ${editCabang}`}</span>
                  </button>
                </div>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Maps;
