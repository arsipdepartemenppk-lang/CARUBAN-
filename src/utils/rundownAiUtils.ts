export const ALLOWED_AGENDA_CATEGORIES = [
  'Kaderisasi',
  'Rapat',
  'PHBI',
  'Konferensi',
  'Umum',
] as const;

export type AgendaCategoryType = (typeof ALLOWED_AGENDA_CATEGORIES)[number];

export interface NormalizedRundownItem {
  dayNumber: number;
  title: string;
  category: AgendaCategoryType;
  startTime: string;
  endTime: string;
  location: string;
  organizer: string;
  description: string;
  targetParticipants: string;
}

export interface NormalizedAiRundown {
  summary: string;
  items: NormalizedRundownItem[];
}

export interface NormalizeRundownOptions {
  maxDays: number;
  defaultTitle: string;
  defaultLocation: string;
  defaultOrganizer: string;
  defaultTargetParticipants: string;
  maxItems?: number;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 8 * 60;
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(total)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeAgendaTime(raw: unknown, fallback = '08:00'): string {
  const cleaned = String(raw ?? '')
    .replace(/\./g, ':')
    .replace(/wib|wita|wit/gi, '')
    .trim();
  const match = cleaned.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (!match) {
    // Handle plain hour format such as "08" or "8"
    const hourOnly = cleaned.match(/^(\d{1,2})$/);
    if (hourOnly) {
      const hh = Math.min(23, Math.max(0, Number(hourOnly[1]))).toString().padStart(2, '0');
      return `${hh}:00`;
    }
    return fallback;
  }
  const hh = Math.min(23, Math.max(0, Number(match[1]))).toString().padStart(2, '0');
  const mm = Math.min(59, Math.max(0, Number(match[2]))).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

export function ensureValidTimeRange(
  rawStart: unknown,
  rawEnd: unknown,
  defaultDurationMinutes = 90
): { startTime: string; endTime: string } {
  const startTime = normalizeAgendaTime(rawStart, '08:00');
  const fallbackEnd = fromMinutes(toMinutes(startTime) + defaultDurationMinutes);
  let endTime = normalizeAgendaTime(rawEnd, fallbackEnd);

  const startMins = toMinutes(startTime);
  const endMins = toMinutes(endTime);
  if (endMins <= startMins) {
    // Avoid inverted ranges; cap at 23:59 if late evening
    endTime = startMins >= 23 * 60 + 30 ? '23:59' : fromMinutes(startMins + defaultDurationMinutes);
  }
  return { startTime, endTime };
}

export function normalizeAgendaCategory(raw: unknown): AgendaCategoryType {
  const text = String(raw ?? '').trim().toLowerCase();
  if (ALLOWED_AGENDA_CATEGORIES.some((c) => c.toLowerCase() === text)) {
    return ALLOWED_AGENDA_CATEGORIES.find((c) => c.toLowerCase() === text) as AgendaCategoryType;
  }
  if (/(rapat|raker|sidang|pleno|musyawarah|koordinasi|evaluasi|briefing)/.test(text)) {
    return 'Rapat';
  }
  if (/(phbi|sholawat|harlah|maulid|isra|istighotsah|pengajian|baksos|santunan|ramadhan|halal)/.test(text)) {
    return 'PHBI';
  }
  if (/(konferensi|konferancab|konfercab|kongres|mukernas|muktamar)/.test(text)) {
    return 'Konferensi';
  }
  if (/(umum|istirahat|ishoma|registrasi|check-?in|makan|snack|doa|penutupan|pembukaan|apel|upacara|persiapan)/.test(text)) {
    return 'Umum';
  }
  return 'Kaderisasi';
}

function parseDayNumber(raw: unknown, maxDays: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(maxDays, Math.max(1, Math.round(raw)));
  }
  const text = String(raw ?? '');
  const match = text.match(/(\d+)/);
  if (match) {
    const num = Number(match[1]);
    if (Number.isFinite(num) && num >= 1) {
      return Math.min(maxDays, Math.round(num));
    }
  }
  return 1;
}

function clampText(val: unknown, fallback: string, maxLen: number): string {
  const text = typeof val === 'string' ? val.trim() : '';
  return (text || fallback).slice(0, maxLen);
}

/**
 * Normalizes loosely structured AI JSON rundown output into clean, chronologically
 * sorted agenda sessions with valid categories and non-inverted HH:MM ranges.
 */
export function normalizeAiRundownPayload(
  raw: unknown,
  options: NormalizeRundownOptions
): NormalizedAiRundown | null {
  if (!raw || typeof raw !== 'object') return null;

  const root = raw as Record<string, unknown>;
  const maxDays = Math.min(14, Math.max(1, Math.round(options.maxDays) || 1));
  const maxItems = Math.min(60, Math.max(1, options.maxItems || 45));

  const candidateList = Array.isArray(raw)
    ? raw
    : root.items ??
      root.sessions ??
      root.rundown ??
      root.jadwal ??
      root.schedule ??
      root.acara ??
      [];

  if (!Array.isArray(candidateList) || candidateList.length === 0) {
    return null;
  }

  const normalized: NormalizedRundownItem[] = [];
  for (let i = 0; i < candidateList.length && normalized.length < maxItems; i++) {
    const entry = candidateList[i];
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;

    const rawTitle = item.title ?? item.namaSesi ?? item.nama_sesi ?? item.kegiatan ?? item.judul ?? item.agenda;
    const title = clampText(rawTitle, '', 180);
    if (!title) continue;

    const rawDay = item.dayNumber ?? item.day_number ?? item.hari ?? item.hariKe ?? item.hari_ke ?? item.day;
    const dayNumber = parseDayNumber(rawDay, maxDays);

    const rawStart = item.startTime ?? item.start_time ?? item.jamMulai ?? item.jam_mulai ?? item.mulai ?? item.waktuMulai;
    const rawEnd = item.endTime ?? item.end_time ?? item.jamSelesai ?? item.jam_selesai ?? item.selesai ?? item.waktuSelesai;

    // Support combined range field such as "waktu": "08:00 - 09:30"
    let startInput = rawStart;
    let endInput = rawEnd;
    if (!startInput && typeof (item.waktu ?? item.time ?? item.jam) === 'string') {
      const rangeParts = String(item.waktu ?? item.time ?? item.jam).split(
        /(?:\s*[-–—]\s*|\s+s\.?\/?d\.?\s+)/i
      );
      startInput = rangeParts[0];
      if (!endInput && rangeParts[1]) endInput = rangeParts[1];
    }

    const { startTime, endTime } = ensureValidTimeRange(startInput, endInput, 90);
    const categorySource = item.category ?? item.kategori ?? title;

    normalized.push({
      dayNumber,
      title,
      category: normalizeAgendaCategory(categorySource),
      startTime,
      endTime,
      location: clampText(item.location ?? item.lokasi ?? item.tempat ?? item.ruang, options.defaultLocation || 'Venue Kegiatan', 200),
      organizer: clampText(item.organizer ?? item.pemateri ?? item.pengisi ?? item.pic, options.defaultOrganizer || 'Panitia Pelaksana', 160),
      description: clampText(item.description ?? item.deskripsi ?? item.keterangan ?? item.detail, '', 800),
      targetParticipants: clampText(item.targetParticipants ?? item.target_peserta ?? item.peserta ?? item.sasaran, options.defaultTargetParticipants || '', 240),
    });
  }

  if (normalized.length === 0) return null;

  normalized.sort((a, b) => {
    if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
    return a.startTime.localeCompare(b.startTime);
  });

  const summary = clampText(
    root.summary ?? root.ringkasanAcara ?? root.ringkasan ?? root.overview,
    `Rundown ${options.defaultTitle.trim() || 'Kegiatan'}`,
    400
  );

  return { summary, items: normalized };
}
