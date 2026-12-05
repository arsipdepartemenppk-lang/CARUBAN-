import { toJSDate } from './dateUtils';

export interface VisitasiRecordLike {
  id: string;
  idPK?: string;
  targetLembaga?: string;
  tanggalVisitasi?: string;
  tglVisitasi?: string;
  waktu?: string;
  zona?: string;
  status?: string;
  timVisitasi?: string[] | string;
  rekomendasi?: string;
  contactPhone?: string;
}

export interface PkRecordLike {
  id: string;
  pkId?: string;
  namaPK?: string;
  nama?: string | { nama?: string };
  zona?: string;
  alamat?: string;
  kontak?: string;
  noHp?: string;
}

export interface ScheduledReminderLike {
  id: string;
  title: string;
  date: string;
  type: 'deadline' | 'visit';
}

export interface VisitReminderItem {
  id: string;
  targetLembaga: string;
  tanggalVisitasi: string;
  waktu: string;
  zona: string;
  status: string;
  timVisitasi: string[];
  rekomendasi: string;
  contactPhone: string;
  urgency: 'HARI_INI' | 'BESOK' | 'MENDATANG' | 'TERLEWAT' | 'TERTUNDA';
  daysDiff: number;
}

export interface UnvisitedPkItem {
  id: string;
  namaPK: string;
  zona: string;
  contactPhone: string;
}

export interface ReportReminderSummary {
  urgentVisits: VisitReminderItem[];
  overdueOrPendingVisits: VisitReminderItem[];
  allActionableVisits: VisitReminderItem[];
  unvisitedPks: UnvisitedPkItem[];
  personalReminders: ScheduledReminderLike[];
  totalActionableCount: number;
}

function getPkDisplayName(pk: PkRecordLike): string {
  if (typeof pk.namaPK === 'string' && pk.namaPK.trim()) return pk.namaPK.trim();
  if (typeof pk.nama === 'string' && pk.nama.trim()) return pk.nama.trim();
  if (pk.nama && typeof pk.nama === 'object' && typeof pk.nama.nama === 'string' && pk.nama.nama.trim()) {
    return pk.nama.nama.trim();
  }
  return 'Pimpinan Komisariat';
}

function startOfDayTime(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Analyzes real Firestore visitasis, Master PK records, and personal scheduled reminders
 * for the Laporan (Pelaporan) Reminders modal and notification dispatcher.
 */
export function analyzeReportReminders(params: {
  visitasis: VisitasiRecordLike[];
  pks: PkRecordLike[];
  scheduledReminders?: ScheduledReminderLike[];
  now?: Date;
}): ReportReminderSummary {
  const now = params.now || new Date();
  const todayMs = startOfDayTime(now);
  const msPerDay = 24 * 60 * 60 * 1000;

  const urgentVisits: VisitReminderItem[] = [];
  const overdueOrPendingVisits: VisitReminderItem[] = [];

  for (const v of params.visitasis || []) {
    const rawStatus = String(v.status || 'Terjadwal');
    const lowerStatus = rawStatus.toLowerCase();
    const isCompleted = lowerStatus.includes('selesai') || lowerStatus === 'visited';
    if (isCompleted) continue;

    const rawDate = v.tanggalVisitasi || v.tglVisitasi;
    let parsedDate: Date;
    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
      const [yr, mo, dy] = rawDate.trim().split('-').map(Number);
      parsedDate = new Date(yr, mo - 1, dy);
    } else {
      parsedDate = rawDate ? toJSDate(rawDate) : now;
    }
    const validDate = !isNaN(parsedDate.getTime()) ? parsedDate : now;
    const isoDate =
      typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)
        ? rawDate.slice(0, 10)
        : `${validDate.getFullYear()}-${String(validDate.getMonth() + 1).padStart(2, '0')}-${String(validDate.getDate()).padStart(2, '0')}`;

    const daysDiff = Math.round((startOfDayTime(validDate) - todayMs) / msPerDay);
    const timList = Array.isArray(v.timVisitasi)
      ? v.timVisitasi
      : typeof v.timVisitasi === 'string' && v.timVisitasi.trim()
      ? v.timVisitasi.split(',').map((s) => s.trim())
      : [];

    let urgency: VisitReminderItem['urgency'] = 'MENDATANG';
    if (lowerStatus.includes('tunda')) {
      urgency = 'TERTUNDA';
    } else if (daysDiff < 0) {
      urgency = 'TERLEWAT';
    } else if (daysDiff === 0) {
      urgency = 'HARI_INI';
    } else if (daysDiff === 1) {
      urgency = 'BESOK';
    } else if (daysDiff <= 14) {
      urgency = 'MENDATANG';
    } else {
      continue;
    }

    const item: VisitReminderItem = {
      id: v.id,
      targetLembaga: v.targetLembaga || 'Komisariat Sasaran',
      tanggalVisitasi: isoDate,
      waktu: v.waktu || '09:00',
      zona: v.zona || '-',
      status: rawStatus,
      timVisitasi: timList,
      rekomendasi: v.rekomendasi || '',
      contactPhone: v.contactPhone || '',
      urgency,
      daysDiff,
    };

    if (urgency === 'TERLEWAT' || urgency === 'TERTUNDA') {
      overdueOrPendingVisits.push(item);
    } else {
      urgentVisits.push(item);
    }
  }

  urgentVisits.sort((a, b) => a.daysDiff - b.daysDiff);
  overdueOrPendingVisits.sort((a, b) => b.daysDiff - a.daysDiff);

  const visitedPkIds = new Set<string>();
  const visitedPkNames = new Set<string>();
  for (const v of params.visitasis || []) {
    if (v.idPK) visitedPkIds.add(String(v.idPK).trim());
    if (v.targetLembaga) visitedPkNames.add(String(v.targetLembaga).toLowerCase().trim());
  }

  const unvisitedPks: UnvisitedPkItem[] = [];
  for (const pk of params.pks || []) {
    const namaPK = getPkDisplayName(pk);
    const isMatched =
      visitedPkIds.has(pk.id) ||
      (pk.pkId && visitedPkIds.has(String(pk.pkId).trim())) ||
      visitedPkNames.has(namaPK.toLowerCase());
    if (!isMatched) {
      unvisitedPks.push({
        id: pk.id,
        namaPK,
        zona: pk.zona || '-',
        contactPhone: pk.noHp || pk.kontak || '',
      });
    }
  }

  const personalReminders = [...(params.scheduledReminders || [])].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const allActionableVisits = [...urgentVisits, ...overdueOrPendingVisits];

  return {
    urgentVisits,
    overdueOrPendingVisits,
    allActionableVisits,
    unvisitedPks,
    personalReminders,
    totalActionableCount: allActionableVisits.length + unvisitedPks.length,
  };
}
