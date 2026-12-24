export type JenisLembaga = 'Sekolah' | 'Madrasah' | 'Pondok Pesantren' | 'Perguruan Tinggi';

export type MasterPkStatusAktif = 'Aktif' | 'Masa Tenggang' | 'Perlu Revitalisasi';

export type KelengkapanArsipSk = 'SK Lengkap' | 'Arsip Susunan Pengurus';

export interface PkStrukturItem {
  jabatan: string;
  nama: string;
  kategori?: 'Pelindung & Pembina' | 'Badan Pengurus Harian' | 'Departemen' | 'Lembaga';
}

export interface MasterPkBphEntry {
  jabatan: string;
  nama: string;
}

export interface MasterPkDepartemenEntry {
  namaDepartemen: string;
  koordinator?: string;
  anggota: string[];
}

export interface MasterPkLembagaEntry {
  namaLembaga: string;
  anggota: Array<{ jabatan: string; nama: string }>;
}

export interface MasterPkStrukturGrouped {
  pelindung: string[];
  dewanPembina: string[];
  bph: MasterPkBphEntry[];
  departemen: MasterPkDepartemenEntry[];
  lembaga: MasterPkLembagaEntry[];
}

export interface MasterPkPeriode {
  id: string;
  masaKhidmat: string;
  nomorSp: string;
  tanggalDitetapkan: string;
  tanggalBerakhir: string;
  isPeriodeTerbaru: boolean;
  kelengkapanArsip: KelengkapanArsipSk;
  fileSpUrl: string;
  fileLampiranUrl: string;
  fileName?: string;
  driveFileId?: string;
  organisasi?: 'IPNU' | 'IPPNU';
  namaKetua?: string;
  namaSekretaris?: string;
  namaPembina?: string;
  struktur: MasterPkStrukturGrouped;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const ALL_MASTER_PK_ZONAS = [
  'Zona 1',
  'Zona 2',
  'Zona 3',
  'Zona 4',
  'Zona 5',
  'Zona 6',
  'Zona 7',
] as const;

export const EMPTY_MASTER_PK_STRUKTUR: MasterPkStrukturGrouped = {
  pelindung: [],
  dewanPembina: [],
  bph: [],
  departemen: [],
  lembaga: [],
};

export function normalizeInstitutionMatchKey(name?: string | null): string {
  return String(name || '')
    .toLowerCase()
    .replace(/^(pk\.?|pimpinan\s+komisariat|komisariat)[\s.]*/gi, '')
    .replace(/\b(ipnu|ippnu|pk)\b/gi, ' ')
    .replace(/\bpondok\s+pesantren\b/g, 'ponpes')
    .replace(/\bpon-?pes\b/g, 'ponpes')
    .replace(/\bmadrasah\s+tsanawiyah\b/g, 'mts')
    .replace(/\bmadrasah\s+aliyah\b/g, 'ma')
    .replace(/\bnahdlatul\s+ulama\b/g, 'nu')
    .replace(/\bcirebon\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function normalizePersonNameKey(name?: string | null): string {
  return String(name || '')
    .toLowerCase()
    .replace(/^(rekan|rekanita|kh\.?|ust\.?|drs\.?|dr\.?|prof\.?|h\.?|hj\.?)\s+/gi, '')
    .replace(/,\s*(s\.\w+|m\.\w+|m\.pd\.?i?|s\.pd\.?i?|s\.ag|sh|mh)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const KONSIDERAN_JABATAN_PREFIX_RE =
  /^(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|membaca|merujuk|berdasarkan|mengetahui|menyetujui|mengesahkan|memberhentikan|mengangkat|mengukuhkan|kesatu|kedua|ketiga|keempat|kelima|keenam|ketujuh|kedelapan|kesembilan|kesepuluh|pertama|ditetapkan(?:\s+di)?|pada\s+tanggal|tanggal|tgl|tembusan(?:\s+(?:kepada|yth))?|ditembuskan|di\s*tembus(?:kan)?|kepada(?:\s+yth)?|yth|lampiran|nomor|no(?:\s+(?:sk|sp|surat))?|tentang|perihal|hal|sifat|klasifikasi|masa\s+(?:khidmat|bakti|berlaku)|berlaku(?:\s+(?:mulai|sampai|hingga|s\.?\s*d))?|periode|surat\s+(?:pengesahan|keputusan|mandat|tugas|permohonan)|keputusan|bismillah.*|assalamu.*|wallahul.*|salinan|arsip|catatan|keterangan|ket|nb|hijriyah|hijriah|masehi|sekretariat|alamat|e-?mail|telepon|telp|whatsapp|website|nia|nik|nip|ttd|pimpinan\s+cabang|ketua\s+umum|sekretaris\s+umum|bahwa|undang|peraturan|ketetapan|hasil|rekomendasi|permohonan|berita\s+acara|sebagaimana|dengan\s+ini|untuk)\b/i;

const KONSIDERAN_JABATAN_CONTAINS_RE =
  /\b(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|mengesahkan|tembusan|ditembuskan|di\s*tembus|ditetapkan\s+di|pada\s+tanggal|surat\s+pengesahan|surat\s+keputusan|masa\s+khidmat|masa\s+bakti|wallahul\s+muwaffiq|bismillahirrahmanirrahim|assalamu['’`]?alaikum|peraturan\s+dasar|peraturan\s+rumah\s+tangga)\b/i;

const KONSIDERAN_NAMA_PREFIX_RE =
  /^(?:bahwa|menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|mengesahkan|membaca|merujuk|berdasarkan|memberhentikan|mengangkat|mengukuhkan|undang(?:-?undang)?|peraturan|keputusan|ketetapan|kongres|konferensi|konfercab|konferancab|makesta|lakmud|lakut|rapat\s+(?:anggota|kerja|pimpinan|pleno|pengurus)|hasil\s+(?:rapat|pemilihan|konferensi|konfercab|makesta|musyawarah)|rekomendasi|surat\s+(?:pengesahan|keputusan|permohonan|mandat|rekomendasi)|berita\s+acara|susunan\s+(?:ke)?pengurus|struktur\s+(?:ke)?pengurus|berlaku(?:\s+(?:mulai|sampai|sejak))?|ditetapkan(?:\s+di)?|terhitung|apabila|demikian|sebagaimana|untuk\s+(?:diketahui|dilaksanakan|kelancaran|keperluan)|dengan\s+(?:ini|senantiasa)|agar\s+(?:dapat|dilaksanakan)|kepada\s+(?:yang|yth)|yth|tembusan|ditembuskan|di\s*tembus|assalamu|bismillah|wallahul|salinan|arsip|nihil|kosong|\(kosong\)|tidak\s*ada|\(tidak\s*ada\)|belum\s*(?:ada|diisi|terisi)|none|null|vacant|pc\.?\s*ipp?nu|pimpinan\s+cabang|kabupaten\s+cirebon|jakarta|cirebon\s*,?\s*\d|nia\.)\b/i;

const KONSIDERAN_NAMA_CONTAINS_RE =
  /\b(?:menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|tembusan|ditembuskan|surat\s+pengesahan|surat\s+keputusan|undang-undang|peraturan\s+(?:dasar|rumah\s+tangga|organisasi|pimpinan)|pd\s*\/?\s*prt|ppoa|apabila\s+terdapat\s+kekeliruan|dikemudian\s+hari|ditetapkan\s+di\s+cirebon|wallahul\s+muwaffiq|bismillahirrahmanirrahim|assalamu['’`]?alaikum)\b/i;

function stripListBulletPrefix(raw: string): string {
  return String(raw || '')
    .replace(/^[\s•\-–—*]+/, '')
    .replace(/^(?:[IVXLCDM]+\.|[0-9]+[.)]|[a-z][.)])\s*/i, '')
    .replace(/[:;.,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isKonsideranOrNoiseStrukturEntry(
  jabatan?: string | null,
  nama?: string | null
): boolean {
  const cleanJab = stripListBulletPrefix(String(jabatan || ''));
  const cleanNama = stripListBulletPrefix(String(nama || ''));

  if (!cleanJab || !cleanNama) return true;
  if (!/[a-zA-Z]/.test(cleanJab) || !/[a-zA-Z]/.test(cleanNama)) return true;
  if (cleanNama.length < 2 || cleanNama.length > 95 || cleanJab.length > 90) return true;
  if (/^[-–—_./\\:]+$/.test(cleanNama) || /^\d+$/.test(cleanNama)) return true;

  const jabWords = cleanJab.split(/\s+/).filter(Boolean).length;
  const namaWords = cleanNama.split(/\s+/).filter(Boolean).length;
  if (jabWords > 10 || namaWords > 10) return true;

  if (KONSIDERAN_JABATAN_PREFIX_RE.test(cleanJab) || KONSIDERAN_JABATAN_CONTAINS_RE.test(cleanJab)) {
    return true;
  }
  if (KONSIDERAN_NAMA_PREFIX_RE.test(cleanNama) || KONSIDERAN_NAMA_CONTAINS_RE.test(cleanNama)) {
    return true;
  }
  if (KONSIDERAN_NAMA_PREFIX_RE.test(String(nama || '').trim())) {
    return true;
  }
  if (/[;]/.test(cleanNama) && namaWords >= 5) {
    return true;
  }

  return false;
}

export function filterValidPkStrukturItems(items: PkStrukturItem[] = []): PkStrukturItem[] {
  return (Array.isArray(items) ? items : []).filter(
    (item) => item && !isKonsideranOrNoiseStrukturEntry(item.jabatan, item.nama)
  );
}

export function inferJenisLembaga(namaPk?: string | null): JenisLembaga {
  const s = String(namaPk || '').toLowerCase();
  if (
    /\b(universitas|univ|institut|iain|uin|stai|stain|stkip|stie|stikom|poltek|politeknik|akademi|perguruan\s+tinggi|fakultas|kampus)\b/i.test(
      s
    )
  ) {
    return 'Perguruan Tinggi';
  }
  if (/\b(ponpes|pondok\s+pesantren|pesantren|pp\.?\s+|kh\.?\s+aqiel|buntet|kempek|babakan|gedongan)\b/i.test(s)) {
    return 'Pondok Pesantren';
  }
  if (/\b(madrasah|mts|mtsn|ma\b|man\b|manu\b|mi\b|min\b|mak\b)\b/i.test(s)) {
    return 'Madrasah';
  }
  return 'Sekolah';
}

export function formatPacInduk(kecamatan?: string | null, organisasi?: 'IPNU' | 'IPPNU' | string): string {
  const kec = String(kecamatan || '').trim();
  if (!kec || kec.toLowerCase() === 'kab. cirebon') return '';
  const banom = String(organisasi || '').toUpperCase() === 'IPPNU' ? 'IPPNU' : 'IPNU';
  return `PAC ${banom} Kec. ${kec}`;
}

export function inferEndDateFromMasaKhidmat(masaKhidmat?: string | null): string {
  const m = String(masaKhidmat || '').match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (!m) return '';
  return `${m[2]}-12-31`;
}

export function inferStartDateFromMasaKhidmat(masaKhidmat?: string | null): string {
  const m = String(masaKhidmat || '').match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (!m) return '';
  return `${m[1]}-01-01`;
}

export function computeMasterPkStatusAktif(
  tglBerakhir?: string | null,
  masaKhidmat?: string | null,
  referenceDate: Date = new Date()
): MasterPkStatusAktif {
  const refIso = referenceDate.toISOString().slice(0, 10);
  const refTime = new Date(`${refIso}T00:00:00Z`).getTime();

  const effectiveEnd =
    tglBerakhir && /^\d{4}-\d{2}-\d{2}$/.test(tglBerakhir.trim())
      ? tglBerakhir.trim()
      : inferEndDateFromMasaKhidmat(masaKhidmat);

  if (effectiveEnd) {
    const endTime = new Date(`${effectiveEnd}T00:00:00Z`).getTime();
    if (!Number.isNaN(endTime)) {
      const diffDays = Math.ceil((endTime - refTime) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) return 'Perlu Revitalisasi';
      if (diffDays < 60) return 'Masa Tenggang';
      return 'Aktif';
    }
  }

  return 'Perlu Revitalisasi';
}

export function mapStatusAktifToLegacyStatus(
  statusAktif: MasterPkStatusAktif
): 'Aktif' | 'Vakum' | 'Non Aktif' {
  if (statusAktif === 'Aktif') return 'Aktif';
  if (statusAktif === 'Masa Tenggang') return 'Vakum';
  return 'Non Aktif';
}

export function getPeriodeSortScore(p: {
  tanggalBerakhir?: string;
  tanggalDitetapkan?: string;
  masaKhidmat?: string;
  kelengkapanArsip?: string;
}): number {
  const endDate =
    p.tanggalBerakhir && /^\d{4}-\d{2}-\d{2}$/.test(p.tanggalBerakhir)
      ? p.tanggalBerakhir
      : inferEndDateFromMasaKhidmat(p.masaKhidmat);
  if (endDate) {
    const t = new Date(`${endDate}T00:00:00Z`).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const startDate =
    p.tanggalDitetapkan && /^\d{4}-\d{2}-\d{2}$/.test(p.tanggalDitetapkan)
      ? p.tanggalDitetapkan
      : inferStartDateFromMasaKhidmat(p.masaKhidmat);
  if (startDate) {
    const t = new Date(`${startDate}T00:00:00Z`).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

export function comparePeriodesDesc<
  T extends {
    tanggalBerakhir?: string;
    tanggalDitetapkan?: string;
    masaKhidmat?: string;
    kelengkapanArsip?: string;
  },
>(a: T, b: T): number {
  const diff = getPeriodeSortScore(b) - getPeriodeSortScore(a);
  if (diff !== 0) return diff;
  const aComplete = a.kelengkapanArsip === 'SK Lengkap' ? 1 : 0;
  const bComplete = b.kelengkapanArsip === 'SK Lengkap' ? 1 : 0;
  return bComplete - aComplete;
}

export function buildPeriodeDocId(
  masaKhidmat?: string,
  nomorSp?: string,
  organisasi?: string,
  driveFileId?: string
): string {
  const mk = String(masaKhidmat || '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  const sp = String(nomorSp || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '')
    .slice(-16);
  const org = String(organisasi || 'IPNU').toUpperCase().replace(/[^A-Z]/g, '');
  const driveSuffix = String(driveFileId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14);
  if (mk && sp && sp !== '-') {
    return `per_${org}_${mk}_${sp}`.slice(0, 120);
  }
  if (mk) {
    return `per_${org}_${mk}${driveSuffix ? `_${driveSuffix}` : ''}`.slice(0, 120);
  }
  if (sp && sp !== '-') {
    return `per_${org}_${sp}`.slice(0, 120);
  }
  return `per_${org}_${driveSuffix || Date.now()}`.slice(0, 120);
}

export function flatStrukturToGrouped(
  items: PkStrukturItem[] = []
): MasterPkStrukturGrouped {
  const pelindungSet = new Set<string>();
  const pembinaSet = new Set<string>();
  const bph: MasterPkBphEntry[] = [];
  const bphSeen = new Set<string>();
  const deptMap = new Map<string, { namaDepartemen: string; koordinator?: string; anggota: string[] }>();
  const lembMap = new Map<string, { namaLembaga: string; anggota: Array<{ jabatan: string; nama: string }> }>();

  for (const raw of items) {
    const jabatan = String(raw.jabatan || '').trim();
    const nama = String(raw.nama || '').trim();
    if (!jabatan || !nama) continue;
    if (isKonsideranOrNoiseStrukturEntry(jabatan, nama)) continue;

    const jLower = jabatan.toLowerCase();
    const kat = raw.kategori;

    if (kat === 'Pelindung & Pembina' || /pelindung|pembina|majelis/i.test(jLower)) {
      if (/pelindung/i.test(jLower)) {
        if (!pelindungSet.has(nama)) pelindungSet.add(nama);
      } else {
        if (!pembinaSet.has(nama)) pembinaSet.add(nama);
      }
      continue;
    }

    if (
      kat === 'Departemen' ||
      /^departemen\b/i.test(jLower)
    ) {
      const roleParen = jabatan.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      const rawUnit = roleParen ? roleParen[1].trim() : jabatan;
      const roleSub = roleParen ? roleParen[2].trim().toLowerCase() : 'anggota';
      const unitKey = rawUnit.toLowerCase();
      if (!deptMap.has(unitKey)) {
        deptMap.set(unitKey, { namaDepartemen: rawUnit, anggota: [] });
      }
      const dept = deptMap.get(unitKey)!;
      if (/ko+rdinator|ketua/i.test(roleSub) && !dept.koordinator) {
        dept.koordinator = nama;
      } else if (!dept.anggota.includes(nama) && dept.koordinator !== nama) {
        dept.anggota.push(nama);
      }
      continue;
    }

    if (
      kat === 'Lembaga' ||
      /^(lembaga|corp|cbp|kpp|lpp|pers)\b/i.test(jLower) ||
      /\b(cbp|kpp|lpp|brigade)\b/i.test(jLower)
    ) {
      const roleParen = jabatan.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      const rawUnit = roleParen ? roleParen[1].trim() : jabatan;
      const roleSub = roleParen ? roleParen[2].trim() : 'Anggota';
      const unitKey = rawUnit.toLowerCase();
      if (!lembMap.has(unitKey)) {
        lembMap.set(unitKey, { namaLembaga: rawUnit, anggota: [] });
      }
      const lemb = lembMap.get(unitKey)!;
      if (!lemb.anggota.some((a) => a.nama === nama && a.jabatan === roleSub)) {
        lemb.anggota.push({ jabatan: roleSub, nama });
      }
      continue;
    }

    // Default -> Badan Pengurus Harian (BPH)
    const bphKey = `${jLower}::${nama.toLowerCase()}`;
    if (!bphSeen.has(bphKey)) {
      bphSeen.add(bphKey);
      bph.push({ jabatan, nama });
    }
  }

  return {
    pelindung: Array.from(pelindungSet),
    dewanPembina: Array.from(pembinaSet),
    bph,
    departemen: Array.from(deptMap.values()),
    lembaga: Array.from(lembMap.values()),
  };
}

export function groupedStrukturToFlat(
  struktur?: Partial<MasterPkStrukturGrouped> | null
): PkStrukturItem[] {
  if (!struktur) return [];
  const items: PkStrukturItem[] = [];

  for (const nama of struktur.pelindung || []) {
    if (nama) items.push({ jabatan: 'Pelindung', nama, kategori: 'Pelindung & Pembina' });
  }
  for (const nama of struktur.dewanPembina || []) {
    if (nama) items.push({ jabatan: 'Dewan Pembina', nama, kategori: 'Pelindung & Pembina' });
  }
  for (const entry of struktur.bph || []) {
    if (entry?.jabatan && entry?.nama) {
      items.push({ jabatan: entry.jabatan, nama: entry.nama, kategori: 'Badan Pengurus Harian' });
    }
  }
  for (const dept of struktur.departemen || []) {
    if (!dept?.namaDepartemen) continue;
    if (dept.koordinator) {
      items.push({
        jabatan: `${dept.namaDepartemen} (Koordinator)`,
        nama: dept.koordinator,
        kategori: 'Departemen',
      });
    }
    for (const ang of dept.anggota || []) {
      if (ang) {
        items.push({
          jabatan: `${dept.namaDepartemen} (Anggota)`,
          nama: ang,
          kategori: 'Departemen',
        });
      }
    }
  }
  for (const lemb of struktur.lembaga || []) {
    if (!lemb?.namaLembaga) continue;
    for (const ang of lemb.anggota || []) {
      if (ang?.nama) {
        items.push({
          jabatan: `${lemb.namaLembaga} (${ang.jabatan || 'Anggota'})`,
          nama: ang.nama,
          kategori: 'Lembaga',
        });
      }
    }
  }
  return filterValidPkStrukturItems(items);
}

export function countStrukturMembers(struktur?: Partial<MasterPkStrukturGrouped> | null): number {
  if (!struktur) return 0;
  const deptCount = (struktur.departemen || []).reduce(
    (sum, d) => sum + (d.koordinator ? 1 : 0) + (d.anggota?.length || 0),
    0
  );
  const lembCount = (struktur.lembaga || []).reduce(
    (sum, l) => sum + (l.anggota?.length || 0),
    0
  );
  return (
    (struktur.pelindung?.length || 0) +
    (struktur.dewanPembina?.length || 0) +
    (struktur.bph?.length || 0) +
    deptCount +
    lembCount
  );
}

export function extractBphLeadersFromGrouped(struktur?: Partial<MasterPkStrukturGrouped> | null): {
  namaKetua: string;
  namaSekretaris: string;
  namaPembina: string;
} {
  const bph = struktur?.bph || [];
  const ketua = bph.find((b) => /^ketua$/i.test(b.jabatan.trim()) || (/^ketua\b/i.test(b.jabatan.trim()) && !/wakil/i.test(b.jabatan)));
  const sekretaris = bph.find((b) => /^sekretaris$/i.test(b.jabatan.trim()) || (/\bsekretaris\b/i.test(b.jabatan.trim()) && !/wakil/i.test(b.jabatan)));
  const pembina = (struktur?.dewanPembina || []).filter(Boolean).join(', ');
  return {
    namaKetua: ketua?.nama || '',
    namaSekretaris: sekretaris?.nama || '',
    namaPembina: pembina,
  };
}

function clampStr(val: unknown, maxLen: number): string {
  const s = String(val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function sanitizeGroupedStruktur(
  struktur?: Partial<MasterPkStrukturGrouped> | null
): MasterPkStrukturGrouped {
  const src = struktur || EMPTY_MASTER_PK_STRUKTUR;
  return {
    pelindung: (Array.isArray(src.pelindung) ? src.pelindung : [])
      .map((n) => clampStr(n, 200))
      .filter((n) => Boolean(n) && !isKonsideranOrNoiseStrukturEntry('Pelindung', n))
      .slice(0, 50),
    dewanPembina: (Array.isArray(src.dewanPembina) ? src.dewanPembina : [])
      .map((n) => clampStr(n, 200))
      .filter((n) => Boolean(n) && !isKonsideranOrNoiseStrukturEntry('Dewan Pembina', n))
      .slice(0, 50),
    bph: (Array.isArray(src.bph) ? src.bph : [])
      .filter((b) => b && (b.jabatan || b.nama))
      .map((b) => ({
        jabatan: clampStr(b.jabatan || 'Pengurus', 160),
        nama: clampStr(b.nama, 200),
      }))
      .filter((b) => b.nama && !isKonsideranOrNoiseStrukturEntry(b.jabatan, b.nama))
      .slice(0, 60),
    departemen: (Array.isArray(src.departemen) ? src.departemen : [])
      .filter(
        (d) =>
          d &&
          d.namaDepartemen &&
          !isKonsideranOrNoiseStrukturEntry(d.namaDepartemen, 'Anggota')
      )
      .map((d) => {
        const cleanedDept: MasterPkDepartemenEntry = {
          namaDepartemen: clampStr(d.namaDepartemen, 160),
          anggota: (Array.isArray(d.anggota) ? d.anggota : [])
            .map((a) => clampStr(a, 200))
            .filter(
              (a) => Boolean(a) && !isKonsideranOrNoiseStrukturEntry(d.namaDepartemen, a)
            )
            .slice(0, 50),
        };
        const koordinator = clampStr(d.koordinator, 200);
        if (
          koordinator &&
          !isKonsideranOrNoiseStrukturEntry(`${d.namaDepartemen} (Koordinator)`, koordinator)
        ) {
          cleanedDept.koordinator = koordinator;
        }
        return cleanedDept;
      })
      .filter((d) => Boolean(d.koordinator) || d.anggota.length > 0)
      .slice(0, 30),
    lembaga: (Array.isArray(src.lembaga) ? src.lembaga : [])
      .filter(
        (l) =>
          l &&
          l.namaLembaga &&
          !isKonsideranOrNoiseStrukturEntry(l.namaLembaga, 'Anggota')
      )
      .map((l) => ({
        namaLembaga: clampStr(l.namaLembaga, 160),
        anggota: (Array.isArray(l.anggota) ? l.anggota : [])
          .filter((a) => a && a.nama)
          .map((a) => ({
            jabatan: clampStr(a.jabatan || 'Anggota', 120),
            nama: clampStr(a.nama, 200),
          }))
          .filter(
            (a) =>
              !isKonsideranOrNoiseStrukturEntry(a.jabatan, a.nama) &&
              !isKonsideranOrNoiseStrukturEntry(l.namaLembaga, a.nama)
          )
          .slice(0, 50),
      }))
      .filter((l) => l.anggota.length > 0)
      .slice(0, 30),
  };
}

const ALLOWED_MASTER_PK_PARENT_KEYS = new Set<string>([
  'pkId',
  'namaPk',
  'jenisLembaga',
  'kecamatan',
  'pacInduk',
  'zona',
  'koorzon',
  'organisasi',
  'periodeTerakhir',
  'nomorSpTerakhir',
  'tanggalMulaiTerakhir',
  'tanggalBerakhirTerakhir',
  'statusAktif',
  'statusArsipTerakhir',
  'status_sk',
  'alamat',
  'namaKetua',
  'namaSekretaris',
  'namaPembina',
  'noHp',
  'emailKomisariat',
  'tanggalBerdiri',
  'jumlahAnggota',
  'jumlahKunjungan',
  'statusVisitasi',
  'priority',
  'taskType',
  'excellentRating',
  'coreScore',
  'coreGrade',
  'lat',
  'lng',
  'logoUrl',
  'workspace_id',
  'driveFileId',
  'driveFileName',
  'driveFileUrl',
  'fileSpUrl',
  'fileLampiranUrl',
  'periodesCount',
  'lastSyncedAt',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
]);

export function sanitizeMasterPkParentPayload(raw: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const stringLimits: Record<string, number> = {
    pkId: 160,
    namaPk: 200,
    kecamatan: 120,
    pacInduk: 160,
    zona: 80,
    koorzon: 120,
    periodeTerakhir: 40,
    nomorSpTerakhir: 160,
    tanggalMulaiTerakhir: 40,
    tanggalBerakhirTerakhir: 40,
    status_sk: 40,
    alamat: 500,
    namaKetua: 200,
    namaSekretaris: 200,
    namaPembina: 500,
    noHp: 60,
    emailKomisariat: 200,
    tanggalBerdiri: 40,
    logoUrl: 1000,
    workspace_id: 160,
    driveFileId: 160,
    driveFileName: 260,
    driveFileUrl: 1000,
    fileSpUrl: 1000,
    fileLampiranUrl: 1000,
    lastSyncedAt: 64,
    createdAt: 64,
    createdBy: 160,
    updatedAt: 64,
    updatedBy: 160,
  };

  // Remap common legacy aliases if caller passed them instead of canonical keys
  const normalizedInput: Record<string, any> = { ...raw };
  if (normalizedInput.namaPk === undefined && normalizedInput.namaPK !== undefined) {
    normalizedInput.namaPk = normalizedInput.namaPK;
  }
  if (normalizedInput.periodeTerakhir === undefined && normalizedInput.masaKhidmat !== undefined) {
    normalizedInput.periodeTerakhir = normalizedInput.masaKhidmat;
  }
  if (normalizedInput.nomorSpTerakhir === undefined && normalizedInput.nomor_sk !== undefined) {
    normalizedInput.nomorSpTerakhir = normalizedInput.nomor_sk;
  }
  if (
    normalizedInput.tanggalMulaiTerakhir === undefined &&
    normalizedInput.tgl_mulai_sk !== undefined
  ) {
    normalizedInput.tanggalMulaiTerakhir = normalizedInput.tgl_mulai_sk;
  }
  if (
    normalizedInput.tanggalBerakhirTerakhir === undefined &&
    normalizedInput.tgl_berakhir_sk !== undefined
  ) {
    normalizedInput.tanggalBerakhirTerakhir = normalizedInput.tgl_berakhir_sk;
  }

  for (const [k, v] of Object.entries(normalizedInput)) {
    if (v === undefined) continue;
    if (!ALLOWED_MASTER_PK_PARENT_KEYS.has(k)) continue;
    if (k === 'workspace_id' && v === null) {
      out[k] = null;
      continue;
    }
    if (k in stringLimits) {
      out[k] = clampStr(v, stringLimits[k]);
      continue;
    }
    if (k === 'lat') {
      if (v === null || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n) && n >= -90 && n <= 90) out.lat = n;
      continue;
    }
    if (k === 'lng') {
      if (v === null || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n) && n >= -180 && n <= 180) out.lng = n;
      continue;
    }
    if (k === 'jumlahAnggota' || k === 'jumlahKunjungan') {
      const n = Number(v);
      out[k] = Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
      continue;
    }
    if (k === 'periodesCount') {
      const n = Number(v);
      out[k] = Number.isFinite(n) ? Math.max(0, Math.min(200, Math.round(n))) : 0;
      continue;
    }
    if (k === 'excellentRating') {
      if (v === null || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = Math.max(0, Math.min(5, n));
      continue;
    }
    if (k === 'coreScore') {
      if (v === null || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = Math.max(0, Math.min(100, n));
      continue;
    }
    if (k === 'coreGrade') {
      if (['A', 'B', 'C', 'D'].includes(String(v))) out.coreGrade = String(v);
      continue;
    }
    if (k === 'statusVisitasi') {
      out.statusVisitasi = v === 'Visitasi' ? 'Visitasi' : 'Unvisited';
      continue;
    }
    if (k === 'priority') {
      out.priority = v === 'High' || v === 'Low' ? v : 'Medium';
      continue;
    }
    if (k === 'taskType') {
      out.taskType = v === 'Special Task' ? 'Special Task' : 'Regular Visit';
      continue;
    }
    out[k] = v;
  }

  if ('namaPk' in out && !out.namaPk) {
    out.namaPk = 'Komisariat Tanpa Nama';
  }
  if ('zona' in out && !out.zona) {
    out.zona = 'Zona 1';
  }
  if ('organisasi' in out && out.organisasi !== 'IPNU' && out.organisasi !== 'IPPNU') {
    out.organisasi = 'IPNU';
  }
  if (
    'jenisLembaga' in out &&
    !['Sekolah', 'Madrasah', 'Pondok Pesantren', 'Perguruan Tinggi'].includes(out.jenisLembaga)
  ) {
    out.jenisLembaga = inferJenisLembaga(out.namaPk);
  }
  if (
    'statusAktif' in out &&
    !['Aktif', 'Masa Tenggang', 'Perlu Revitalisasi'].includes(out.statusAktif)
  ) {
    out.statusAktif = 'Perlu Revitalisasi';
  }
  if (
    'statusArsipTerakhir' in out &&
    !['SK Lengkap', 'Arsip Susunan Pengurus'].includes(out.statusArsipTerakhir)
  ) {
    out.statusArsipTerakhir = 'Arsip Susunan Pengurus';
  }
  if ('nomorSpTerakhir' in out && !out.nomorSpTerakhir) {
    out.nomorSpTerakhir = '-';
  }

  return out;
}

export function isPengesahanOnlyRecord(params: {
  struktur?: Partial<MasterPkStrukturGrouped> | null;
  strukturKepengurusan?: PkStrukturItem[] | null;
  namaKetua?: string | null;
  namaSekretaris?: string | null;
  nomorSp?: string | null;
  fileSpUrl?: string | null;
  fileName?: string | null;
}): boolean {
  const groupedCount = countStrukturMembers(params.struktur);
  const flatCount = Array.isArray(params.strukturKepengurusan)
    ? params.strukturKepengurusan.filter((s) => s && String(s.nama || '').trim()).length
    : 0;
  const totalMembers = Math.max(groupedCount, flatCount);
  const hasKetuaOrSek =
    Boolean(String(params.namaKetua || '').trim()) ||
    Boolean(String(params.namaSekretaris || '').trim());
  const bphCount = Array.isArray(params.struktur?.bph) ? params.struktur!.bph!.length : 0;
  const deptCount = Array.isArray(params.struktur?.departemen)
    ? params.struktur!.departemen!.length
    : 0;
  const lembCount = Array.isArray(params.struktur?.lembaga)
    ? params.struktur!.lembaga!.length
    : 0;

  if (totalMembers === 0 && !hasKetuaOrSek) {
    return true;
  }

  const sp = String(params.nomorSp || '').trim();
  const rawFileName = String(params.fileName || '');
  const hasSpMeta =
    (Boolean(sp) && sp !== '-') ||
    Boolean(String(params.fileSpUrl || '').trim()) ||
    /(?:surat\s+pengesahan|\bsp\b)/i.test(rawFileName);

  // File tagged with SP metadata having < 2 parsed members and no BPH/Dept/Lembaga is SP-only noise
  if (hasSpMeta && totalMembers < 2 && bphCount === 0 && deptCount === 0 && lembCount === 0 && !hasKetuaOrSek) {
    return true;
  }

  // Explicitly named Surat Pengesahan file without Susunan/Lampiran and without BPH/Dept/Lembaga lists
  if (
    /(?:surat\s+pengesahan|\bsp\b)/i.test(rawFileName) &&
    !/(?:susunan|struktur|lampiran|pengurus)/i.test(rawFileName) &&
    bphCount === 0 &&
    deptCount === 0 &&
    lembCount === 0
  ) {
    return true;
  }

  return false;
}

export function sanitizeMasterPkPeriodePayload(raw: Record<string, any>): Record<string, any> {
  const kelengkapanArsip: KelengkapanArsipSk =
    raw.kelengkapanArsip === 'SK Lengkap' ? 'SK Lengkap' : 'Arsip Susunan Pengurus';
  const out: Record<string, any> = {
    masaKhidmat: clampStr(raw.masaKhidmat || '', 40),
    nomorSp: clampStr(raw.nomorSp || '-', 160) || '-',
    tanggalDitetapkan: clampStr(raw.tanggalDitetapkan || '', 40),
    tanggalBerakhir: clampStr(raw.tanggalBerakhir || '', 40),
    isPeriodeTerbaru: Boolean(raw.isPeriodeTerbaru),
    kelengkapanArsip,
    fileSpUrl: clampStr(raw.fileSpUrl || '', 1000),
    fileLampiranUrl: clampStr(raw.fileLampiranUrl || '', 1000),
    fileName: clampStr(raw.fileName || '', 260),
    driveFileId: clampStr(raw.driveFileId || '', 160),
    organisasi: raw.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
    namaKetua: clampStr(raw.namaKetua || '', 200),
    namaSekretaris: clampStr(raw.namaSekretaris || '', 200),
    namaPembina: clampStr(raw.namaPembina || '', 500),
    struktur: sanitizeGroupedStruktur(raw.struktur),
  };

  if (raw.createdAt !== undefined) out.createdAt = clampStr(raw.createdAt, 64);
  if (raw.createdBy !== undefined) out.createdBy = clampStr(raw.createdBy, 160);
  if (raw.updatedAt !== undefined) out.updatedAt = clampStr(raw.updatedAt, 64);
  if (raw.updatedBy !== undefined) out.updatedBy = clampStr(raw.updatedBy, 160);

  return out;
}

