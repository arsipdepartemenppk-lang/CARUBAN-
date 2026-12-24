import { FormalJenjang } from './syahadahPdf';

export type LinktreeTheme = 'emerald' | 'teal' | 'midnight' | 'amber' | 'rose';
export type LinktreeButtonStyle = 'rounded' | 'pill' | 'soft';
export type LinktreeCategory =
  | 'Pendaftaran'
  | 'Dokumen & Modul'
  | 'Jadwal & Info'
  | 'Media Sosial'
  | 'Kontak'
  | 'Lainnya';

export type LinktreeJenjangTag = 'Semua' | FormalJenjang;

export interface LinktreeItem {
  id: string;
  label: string;
  url: string;
  description?: string;
  category: LinktreeCategory;
  enabled: boolean;
  jenjang?: LinktreeJenjangTag;
  linkedDiklatId?: string;
  sourceType?: 'manual' | 'linktree' | 'diklat' | 'agenda';
}

export interface KaderisasiLinktreeConfig {
  title: string;
  handle: string;
  bio: string;
  sourceUrl: string;
  avatarUrl: string;
  theme: LinktreeTheme;
  buttonStyle: LinktreeButtonStyle;
  links: LinktreeItem[];
  updatedAt?: string;
}

export interface CollaboratedDiklatSummary {
  id: string;
  namaDiklat: string;
  jenjang: FormalJenjang;
  penyelenggara: string;
  tanggal: string;
  waktu?: string;
  lokasi: string;
  status: 'Akan Datang' | 'Berlangsung' | 'Selesai';
  linkedAgendaId?: string;
}

export interface CollaboratedAgendaSummary {
  id: string;
  title: string;
  date?: string;
  time?: string;
  location?: string;
}

export const LINKTREE_STORAGE_KEY = 'caruban_kaderisasi_linktree_v1';
export const LINKTREE_DOC_PATH = 'kaderisasi_linktree';
export const LINKTREE_DOC_ID = 'official';

export const LINKTREE_CATEGORIES: LinktreeCategory[] = [
  'Pendaftaran',
  'Dokumen & Modul',
  'Jadwal & Info',
  'Media Sosial',
  'Kontak',
  'Lainnya',
];

export const LINKTREE_JENJANG_TAGS: LinktreeJenjangTag[] = [
  'Semua',
  'MAKESTA',
  'LAKMUD',
  'LAKUT',
  'LAKNAS',
];

export const LINKTREE_VALID_THEMES: LinktreeTheme[] = [
  'emerald',
  'teal',
  'midnight',
  'amber',
  'rose',
];

export const DEFAULT_LINKTREE_CONFIG: KaderisasiLinktreeConfig = {
  title: 'Kaderisasi PC IPNU IPPNU Kab. Cirebon',
  handle: 'kaderisasi.cirebon',
  bio: 'Pusat tautan pendaftaran diklat, modul materi, panduan kaderisasi, dan kontak resmi Tim Instruktur.',
  sourceUrl: '',
  avatarUrl: '',
  theme: 'emerald',
  buttonStyle: 'rounded',
  links: [
    {
      id: 'default_1',
      label: 'Daftar MAKESTA / Diklat Formal',
      url: 'https://linktr.ee',
      description: 'Sesuaikan tautan formulir pendaftaran dari Linktree Anda',
      category: 'Pendaftaran',
      enabled: true,
      jenjang: 'MAKESTA',
      sourceType: 'manual',
    },
    {
      id: 'default_2',
      label: 'Silabus & Modul Kaderisasi',
      url: 'https://linktr.ee',
      description: 'Gunakan fitur Tarik Isi Linktree untuk menyinkronkan otomatis',
      category: 'Dokumen & Modul',
      enabled: true,
      jenjang: 'Semua',
      sourceType: 'manual',
    },
  ],
};

export function isSafeExternalUrl(raw: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

export function normalizeUrlInput(raw: string, origin = ''): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/') && origin) {
    return `${origin.replace(/\/+$/, '')}${s}`;
  }
  if (/^https?:\/\//i.test(s) || s.startsWith('mailto:')) {
    return s;
  }
  return `https://${s}`;
}

export function inferJenjangFromLink(
  item: Pick<LinktreeItem, 'label' | 'description' | 'url' | 'jenjang'>
): LinktreeJenjangTag {
  if (
    item.jenjang &&
    LINKTREE_JENJANG_TAGS.includes(item.jenjang) &&
    item.jenjang !== 'Semua'
  ) {
    return item.jenjang;
  }
  const haystack = `${item.label || ''} ${item.description || ''} ${item.url || ''}`.toLowerCase();
  if (/\blaknas\b|\blatin\b|\blatpel\s*nas/.test(haystack)) return 'LAKNAS';
  if (/\blakut\b/.test(haystack)) return 'LAKUT';
  if (/\blakmud\b/.test(haystack)) return 'LAKMUD';
  if (/\bmakesta\b/.test(haystack)) return 'MAKESTA';
  return item.jenjang === 'Semua' ? 'Semua' : 'Semua';
}

export function normalizeLinktreeConfig(raw: any): KaderisasiLinktreeConfig {
  const theme: LinktreeTheme =
    raw?.theme && LINKTREE_VALID_THEMES.includes(raw.theme) ? raw.theme : 'emerald';
  const buttonStyle: LinktreeButtonStyle =
    raw?.buttonStyle === 'pill' || raw?.buttonStyle === 'soft'
      ? raw.buttonStyle
      : 'rounded';
  const links: LinktreeItem[] = Array.isArray(raw?.links)
    ? raw.links
        .filter((item: any) => item && typeof item.label === 'string' && typeof item.url === 'string')
        .slice(0, 60)
        .map((item: any, idx: number) => {
          const explicitJenjang = LINKTREE_JENJANG_TAGS.includes(item.jenjang)
            ? (item.jenjang as LinktreeJenjangTag)
            : undefined;
          const inferred = inferJenjangFromLink({
            label: item.label,
            description: item.description,
            url: item.url,
            jenjang: explicitJenjang,
          });
          const sourceType =
            item.sourceType === 'linktree' ||
            item.sourceType === 'diklat' ||
            item.sourceType === 'agenda'
              ? item.sourceType
              : 'manual';
          return {
            id: String(item.id || `lt_${idx}`),
            label: String(item.label).trim().slice(0, 120),
            url: String(item.url).trim().slice(0, 500),
            description: String(item.description || '').trim().slice(0, 160),
            category: LINKTREE_CATEGORIES.includes(item.category) ? item.category : 'Lainnya',
            enabled: item.enabled !== false,
            jenjang: explicitJenjang || inferred,
            ...(typeof item.linkedDiklatId === 'string' && item.linkedDiklatId.trim()
              ? { linkedDiklatId: item.linkedDiklatId.trim().slice(0, 120) }
              : {}),
            sourceType,
          };
        })
    : DEFAULT_LINKTREE_CONFIG.links;

  return {
    title: String(raw?.title || DEFAULT_LINKTREE_CONFIG.title).trim().slice(0, 140),
    handle: String(raw?.handle || '').trim().replace(/^@/, '').slice(0, 80),
    bio: String(raw?.bio || '').trim().slice(0, 500),
    sourceUrl: String(raw?.sourceUrl || '').trim().slice(0, 400),
    avatarUrl: String(raw?.avatarUrl || '').trim().slice(0, 1000),
    theme,
    buttonStyle,
    links,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function buildFirestoreLinktreePayload(
  config: KaderisasiLinktreeConfig,
  userUid: string
) {
  const cleanLinks = config.links
    .filter((l) => l.label.trim() && l.url.trim())
    .slice(0, 60)
    .map((l, idx) => {
      const item: Record<string, any> = {
        id: (l.id || `lt_${Date.now()}_${idx}`).slice(0, 120),
        label: l.label.trim().slice(0, 120),
        url: l.url.trim().slice(0, 500),
        description: (l.description || '').trim().slice(0, 160),
        category: LINKTREE_CATEGORIES.includes(l.category) ? l.category : 'Lainnya',
        enabled: l.enabled !== false,
        jenjang:
          l.jenjang && LINKTREE_JENJANG_TAGS.includes(l.jenjang)
            ? l.jenjang
            : inferJenjangFromLink(l),
        sourceType: l.sourceType || 'manual',
      };
      if (l.linkedDiklatId && l.linkedDiklatId.trim()) {
        item.linkedDiklatId = l.linkedDiklatId.trim().slice(0, 120);
      }
      return item;
    });

  return {
    title: (config.title || DEFAULT_LINKTREE_CONFIG.title).trim().slice(0, 140),
    handle: (config.handle || '').trim().replace(/^@/, '').slice(0, 80),
    bio: (config.bio || '').trim().slice(0, 500),
    sourceUrl: (config.sourceUrl || '').trim().slice(0, 400),
    avatarUrl: isSafeExternalUrl(config.avatarUrl) ? config.avatarUrl.trim().slice(0, 1000) : '',
    theme: LINKTREE_VALID_THEMES.includes(config.theme) ? config.theme : 'emerald',
    buttonStyle:
      config.buttonStyle === 'pill' || config.buttonStyle === 'soft'
        ? config.buttonStyle
        : 'rounded',
    links: cleanLinks,
    updatedAt: new Date().toISOString(),
    updatedBy: userUid,
  };
}

export function getLinksForJenjang(
  links: LinktreeItem[],
  jenjang: FormalJenjang | 'Semua' | 'Belum Kaderisasi'
): LinktreeItem[] {
  const active = links.filter((item) => item.enabled && isSafeExternalUrl(item.url));
  if (jenjang === 'Semua' || jenjang === 'Belum Kaderisasi') {
    if (jenjang === 'Belum Kaderisasi') {
      // Calon Makesta prioritizes MAKESTA links first, then general links
      return [...active].sort((a, b) => {
        const aScore = inferJenjangFromLink(a) === 'MAKESTA' ? 0 : 1;
        const bScore = inferJenjangFromLink(b) === 'MAKESTA' ? 0 : 1;
        return aScore - bScore;
      });
    }
    return active;
  }

  const exact: LinktreeItem[] = [];
  const general: LinktreeItem[] = [];

  for (const item of active) {
    const inferred = inferJenjangFromLink(item);
    if (inferred === jenjang) {
      exact.push(item);
    } else if (!item.jenjang || item.jenjang === 'Semua') {
      general.push(item);
    }
  }

  return [...exact, ...general];
}

export function getLinksForDiklat(
  links: LinktreeItem[],
  diklat: Pick<CollaboratedDiklatSummary, 'id' | 'namaDiklat' | 'jenjang'>
): LinktreeItem[] {
  const active = links.filter((item) => item.enabled && isSafeExternalUrl(item.url));
  const jenjangLower = diklat.jenjang.toLowerCase();
  const titleWords = diklat.namaDiklat
    .toLowerCase()
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 4 &&
        w !== jenjangLower &&
        w !== 'pelatihan' &&
        w !== 'kaderisasi' &&
        w !== 'diklat' &&
        w !== 'angkatan'
    );

  const direct: LinktreeItem[] = [];
  const byTitle: LinktreeItem[] = [];
  const byJenjang: LinktreeItem[] = [];

  for (const item of active) {
    if (item.linkedDiklatId && item.linkedDiklatId === diklat.id) {
      direct.push(item);
      continue;
    }
    const hay = `${item.label} ${item.description || ''}`.toLowerCase();
    if (titleWords.some((w) => hay.includes(w))) {
      byTitle.push(item);
      continue;
    }
    if (inferJenjangFromLink(item) === diklat.jenjang) {
      byJenjang.push(item);
    }
  }

  return [...direct, ...byTitle, ...byJenjang];
}

export function buildLinktreeItemFromDiklat(options: {
  diklat: CollaboratedDiklatSummary;
  url: string;
  label?: string;
  description?: string;
  category?: LinktreeCategory;
  jenjang?: LinktreeJenjangTag;
}): LinktreeItem {
  const { diklat } = options;
  const cleanLabel =
    (options.label || '').trim() ||
    `[${diklat.jenjang}] ${diklat.namaDiklat}`;
  const cleanDesc =
    (options.description || '').trim() ||
    [diklat.tanggal, diklat.lokasi, diklat.penyelenggara].filter(Boolean).join(' · ');

  return {
    id: `diklat_${diklat.id}_${Date.now()}`,
    label: cleanLabel.slice(0, 120),
    url: options.url.trim().slice(0, 500),
    description: cleanDesc.slice(0, 160),
    category: options.category || 'Pendaftaran',
    enabled: true,
    jenjang: options.jenjang || diklat.jenjang,
    linkedDiklatId: diklat.id,
    sourceType: 'diklat',
  };
}

export function buildLinktreeItemFromAgenda(
  agenda: CollaboratedAgendaSummary,
  origin: string
): LinktreeItem {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const url = `${cleanOrigin}/presensi/public/${agenda.id}`;
  return {
    id: `agenda_${agenda.id}`,
    label: `Presensi: ${agenda.title}`.slice(0, 120),
    url: url.slice(0, 500),
    description: [agenda.date, agenda.time ? `${agenda.time} WIB` : '', agenda.location]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 160),
    category: 'Jadwal & Info',
    enabled: true,
    jenjang: inferJenjangFromLink({
      label: agenda.title,
      description: agenda.location || '',
      url,
    }),
    sourceType: 'agenda',
  };
}

export function upsertLinkInConfig(
  config: KaderisasiLinktreeConfig,
  newItem: LinktreeItem
): { nextConfig: KaderisasiLinktreeConfig; mode: 'updated' | 'added' } {
  const normalizedUrl = newItem.url.trim();
  const existingIdx = config.links.findIndex(
    (l) =>
      (newItem.linkedDiklatId &&
        l.linkedDiklatId === newItem.linkedDiklatId &&
        l.category === newItem.category) ||
      l.url.trim().toLowerCase() === normalizedUrl.toLowerCase()
  );

  const nextLinks = [...config.links];
  if (existingIdx >= 0) {
    nextLinks[existingIdx] = {
      ...nextLinks[existingIdx],
      ...newItem,
      id: nextLinks[existingIdx].id,
    };
    return {
      nextConfig: { ...config, links: nextLinks.slice(0, 60) },
      mode: 'updated',
    };
  }

  return {
    nextConfig: {
      ...config,
      links: [newItem, ...nextLinks].slice(0, 60),
    },
    mode: 'added',
  };
}

export function syncInternalDiklatsAndAgendas(options: {
  config: KaderisasiLinktreeConfig;
  diklats: CollaboratedDiklatSummary[];
  agendas: CollaboratedAgendaSummary[];
  origin: string;
}): {
  nextConfig: KaderisasiLinktreeConfig;
  addedCount: number;
  skippedCount: number;
} {
  const { config, diklats, agendas, origin } = options;
  const cleanOrigin = origin.replace(/\/+$/, '');
  const nextLinks = [...config.links];
  let addedCount = 0;
  let skippedCount = 0;

  const hasMatchingUrlOrDiklat = (url: string, diklatId?: string, category?: LinktreeCategory) => {
    const lowerUrl = url.trim().toLowerCase();
    return nextLinks.some(
      (l) =>
        l.url.trim().toLowerCase() === lowerUrl ||
        (diklatId && l.linkedDiklatId === diklatId && (!category || l.category === category))
    );
  };

  // Sync active/upcoming Diklat that have linkedAgendaId
  for (const dk of diklats) {
    if (dk.status === 'Selesai') continue;
    if (!dk.linkedAgendaId || !cleanOrigin) continue;
    if (nextLinks.length >= 60) break;

    const presensiUrl = `${cleanOrigin}/presensi/public/${dk.linkedAgendaId}`;
    if (hasMatchingUrlOrDiklat(presensiUrl, dk.id, 'Pendaftaran')) {
      skippedCount += 1;
      continue;
    }

    const item = buildLinktreeItemFromDiklat({
      diklat: dk,
      url: presensiUrl,
      label: `[${dk.jenjang}] Presensi & Info: ${dk.namaDiklat}`,
      category: 'Pendaftaran',
    });
    nextLinks.unshift(item);
    addedCount += 1;
  }

  // Sync Kaderisasi agendas
  for (const ag of agendas) {
    if (nextLinks.length >= 60) break;
    if (!cleanOrigin) continue;
    const item = buildLinktreeItemFromAgenda(ag, cleanOrigin);
    if (hasMatchingUrlOrDiklat(item.url)) {
      skippedCount += 1;
      continue;
    }
    nextLinks.push(item);
    addedCount += 1;
  }

  return {
    nextConfig: {
      ...config,
      links: nextLinks.slice(0, 60),
    },
    addedCount,
    skippedCount,
  };
}

export function buildKaderisasiWhatsappShareText(options: {
  config: KaderisasiLinktreeConfig;
  hubUrl: string;
  diklat?: CollaboratedDiklatSummary;
  sectionLabel?: string;
}): string {
  const { config, hubUrl, diklat, sectionLabel } = options;
  const lines: string[] = [];

  lines.push(`*${config.title}*`);
  if (sectionLabel) {
    lines.push(`_${sectionLabel}_`);
  }

  if (diklat) {
    lines.push('');
    lines.push(`*${diklat.jenjang} — ${diklat.namaDiklat}*`);
    lines.push(`Penyelenggara: ${diklat.penyelenggara}`);
    lines.push(`Jadwal: ${diklat.tanggal}${diklat.waktu ? ` (${diklat.waktu})` : ''}`);
    lines.push(`Lokasi: ${diklat.lokasi}`);
  }

  const matchedLinks = diklat
    ? getLinksForDiklat(config.links, diklat)
    : config.links.filter((l) => l.enabled && isSafeExternalUrl(l.url));

  const pickedLinks = matchedLinks.slice(0, 5);
  if (pickedLinks.length > 0) {
    lines.push('');
    lines.push('*Tautan Resmi:*');
    pickedLinks.forEach((l, idx) => {
      lines.push(`${idx + 1}. ${l.label} (${l.category})`);
      lines.push(`   ${l.url}`);
    });
  }

  const portalUrl = (config.sourceUrl && isSafeExternalUrl(config.sourceUrl) ? config.sourceUrl : hubUrl).trim();
  if (portalUrl) {
    lines.push('');
    lines.push(`Hub Linktree Kaderisasi: ${portalUrl}`);
  }

  return lines.join('\n');
}
