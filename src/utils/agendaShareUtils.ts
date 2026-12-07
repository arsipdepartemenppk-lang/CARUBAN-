import { formatDisplayDate } from './dateUtils';
import { isValidLatLng } from './coordinateSync';
import { clampRadiusMeters, hasValidVenueCoords } from './geoUtils';

export interface ShareableAgendaInput {
  id: string;
  title: string;
  category?: string;
  tingkat?: string;
  date?: string;
  time?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  enforceLocation?: boolean;
  enforceTime?: boolean;
  description?: string;
  organizer?: string;
}

export interface AgendaSharePayload {
  title: string;
  dateLabel: string;
  timeLabel: string;
  venueLabel: string;
  mapsUrl?: string;
  radiusLabel: string;
  attendanceUrl: string;
  summaryUrl: string;
  shareText: string;
  whatsappUrl: string;
}

export function resolveAgendaTimeRange(item: Pick<ShareableAgendaInput, 'time' | 'startTime' | 'endTime'>): {
  startTime: string;
  endTime: string;
  timeLabel: string;
} {
  const rawParts = String(item.time || '')
    .split(/\s*[-–—]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const startTime = (item.startTime || rawParts[0] || '08:00').trim();
  const endTime = (item.endTime || rawParts[1] || '').trim();
  const timeLabel = endTime && endTime !== startTime ? `${startTime} - ${endTime} WIB` : `${startTime} WIB`;

  return { startTime, endTime, timeLabel };
}

export function buildAgendaShareData(
  item: ShareableAgendaInput,
  originOverride?: string
): AgendaSharePayload {
  const origin =
    originOverride ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://carubancore.or.id');

  const dateLabel = item.date
    ? formatDisplayDate(item.date, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : 'Sesuai Jadwal';

  const { timeLabel } = resolveAgendaTimeRange(item);
  const venueLabel = item.location?.trim() || 'Lokasi Kegiatan';

  const hasCoords =
    hasValidVenueCoords(item.latitude, item.longitude) &&
    isValidLatLng(item.latitude, item.longitude);

  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${Number(item.latitude).toFixed(6)},${Number(item.longitude).toFixed(6)}`
    : undefined;

  const enforceLocation = item.enforceLocation !== false;
  const radiusMeters = clampRadiusMeters(item.radiusMeters, 100);
  const radiusLabel = enforceLocation
    ? `Radius Presensi: ${radiusMeters} meter${hasCoords ? '' : ' (titik peta belum diset)'}`
    : 'Presensi: Bebas Lokasi (tanpa batas radius)';

  const attendanceUrl = `${origin}/presensi/public/${item.id}`;
  const summaryUrl = `${origin}/event-summary/${item.id}`;

  const lines = [
    '*AGENDA KEGIATAN*',
    item.organizer ? `Penyelenggara: ${item.organizer}` : null,
    '',
    `📌 *${item.title}*`,
    `🗓️ ${dateLabel}`,
    `⏰ ${timeLabel}`,
    `📍 ${venueLabel}`,
    mapsUrl ? `🗺️ Peta Lokasi: ${mapsUrl}` : null,
    `📡 ${radiusLabel}`,
    item.description?.trim() ? `\n_${item.description.trim()}_` : null,
    '',
    `✅ Form Presensi: ${attendanceUrl}`,
    `📄 Info Lengkap: ${summaryUrl}`,
  ].filter((line): line is string => line !== null);

  const shareText = lines.join('\n');
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  return {
    title: item.title,
    dateLabel,
    timeLabel,
    venueLabel,
    mapsUrl,
    radiusLabel,
    attendanceUrl,
    summaryUrl,
    shareText,
    whatsappUrl,
  };
}
