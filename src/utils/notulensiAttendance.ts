import type { WorkspaceMember } from '../types/workspace';

export const MAX_NOTULENSI_ATTENDEES = 200;
export const MAX_ATTENDEE_LABEL_LENGTH = 160;

export interface AgendaAttendanceLike {
  id?: string;
  meetingId?: string;
  memberName?: string;
  name?: string;
  nama?: string;
  memberNia?: string;
  memberPimpinan?: string;
  memberSekolah?: string;
  guestOrigin?: string;
  isGuest?: boolean;
  status?: string;
  scannedAt?: string;
  createdAt?: string;
  checkInMethod?: string;
  scannedBy?: string;
}

export interface ParsedAttendeeLabel {
  nama: string;
  unsur: string;
}

export interface AgendaAttendanceMatchMeta {
  label: string;
  scannedAt?: string;
  methodLabel: string;
}

export function formatAttendeeLabel(nama: string, unsur?: string): string {
  const cleanNama = String(nama || '').replace(/\s+/g, ' ').trim();
  if (!cleanNama) return '';
  const cleanUnsur = String(unsur || '').replace(/\s+/g, ' ').trim();
  const combined =
    cleanUnsur && !cleanNama.toLowerCase().includes(`(${cleanUnsur.toLowerCase()})`)
      ? `${cleanNama} (${cleanUnsur})`
      : cleanNama;
  return combined.slice(0, MAX_ATTENDEE_LABEL_LENGTH);
}

export function parseAttendeeLabel(raw: string): ParsedAttendeeLabel {
  const trimmed = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return { nama: '', unsur: '' };

  if (trimmed.endsWith(')')) {
    let depth = 0;
    let openIndex = -1;
    for (let i = trimmed.length - 1; i >= 0; i--) {
      const ch = trimmed[i];
      if (ch === ')') {
        depth++;
      } else if (ch === '(') {
        depth--;
        if (depth === 0) {
          openIndex = i;
          break;
        }
      }
    }
    if (openIndex > 0) {
      const namaPart = trimmed.slice(0, openIndex).trim();
      const unsurPart = trimmed.slice(openIndex + 1, -1).trim();
      if (namaPart) {
        return { nama: namaPart, unsur: unsurPart };
      }
    }
  }

  return { nama: trimmed, unsur: '' };
}

export function normalizeAttendeeNameKey(rawOrNama: string): string {
  const { nama } = parseAttendeeLabel(rawOrNama);
  return nama.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function isAttendeePresentInList(
  pesertaList: string[],
  candidateNama: string
): boolean {
  const key = normalizeAttendeeNameKey(candidateNama);
  if (!key) return false;
  return pesertaList.some((entry) => normalizeAttendeeNameKey(entry) === key);
}

export function toggleAttendeeInList(
  pesertaList: string[],
  candidateNama: string,
  candidateUnsur?: string
): string[] {
  const key = normalizeAttendeeNameKey(candidateNama);
  if (!key) return pesertaList;
  const exists = pesertaList.some((entry) => normalizeAttendeeNameKey(entry) === key);
  if (exists) {
    return pesertaList.filter((entry) => normalizeAttendeeNameKey(entry) !== key);
  }
  const formatted = formatAttendeeLabel(candidateNama, candidateUnsur);
  if (!formatted) return pesertaList;
  if (pesertaList.length >= MAX_NOTULENSI_ATTENDEES) return pesertaList;
  return [...pesertaList, formatted];
}

export function mergeUniqueAttendees(
  existing: string[],
  additions: string[],
  maxItems = MAX_NOTULENSI_ATTENDEES
): string[] {
  const result: string[] = [];
  const seenKeys = new Set<string>();

  const tryPush = (raw: string) => {
    if (result.length >= maxItems) return;
    const clean = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, MAX_ATTENDEE_LABEL_LENGTH);
    if (!clean) return;
    const key = normalizeAttendeeNameKey(clean);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    result.push(clean);
  };

  existing.forEach(tryPush);
  additions.forEach(tryPush);
  return result;
}

export function isPengurusHarianMember(
  member: Pick<WorkspaceMember, 'jabatan' | 'unit_bidang' | 'role_workspace'>
): boolean {
  const unit = String(member.unit_bidang || '').toLowerCase();
  const jabatan = String(member.jabatan || '').toLowerCase();
  if (unit.includes('pengurus harian') || unit.includes('bph') || unit.includes('ksb')) {
    return true;
  }
  if (
    member.role_workspace === 'VALIDATOR_KETUA' ||
    member.role_workspace === 'WAKIL_ADMIN' ||
    member.role_workspace === 'BENDAHARA'
  ) {
    return true;
  }
  return /^(ketua|wakil ketua|sekretaris|wakil sekretaris|bendahara|wakil bendahara)\b/.test(
    jabatan
  );
}

function isAbsentStatus(status?: string): boolean {
  const rawStatus = String(status || 'Hadir').trim().toLowerCase();
  return (
    rawStatus === 'tidak hadir' ||
    rawStatus === 'absen' ||
    rawStatus === 'alfa' ||
    rawStatus === 'izin'
  );
}

function resolveCheckInMethodLabel(rec: AgendaAttendanceLike): string {
  const method = String(rec.checkInMethod || '').toLowerCase();
  const by = String(rec.scannedBy || '').toLowerCase();
  if (method.includes('dynamic_qr') || by.includes('qr dinamis')) return 'QR Dinamis';
  if (method.includes('public') || by.includes('publik')) return 'Presensi Publik';
  if (method.includes('face') || by.includes('wajah')) return 'Presensi Wajah';
  if (method.includes('qr') || by.includes('scan')) return 'Scan QR';
  if (rec.isGuest) return 'Presensi Tamu';
  return 'Presensi Agenda';
}

export function formatAgendaCheckInRecordLabel(
  rec: AgendaAttendanceLike,
  byNia?: Map<string, WorkspaceMember>,
  byName?: Map<string, WorkspaceMember>
): string {
  const rawName = String(rec.memberName || rec.name || rec.nama || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rawName) return '';

  const niaKey = String(rec.memberNia || '').trim().toLowerCase();
  const matchedMember =
    (niaKey && niaKey !== 'guest' && niaKey !== 'tamu' ? byNia?.get(niaKey) : undefined) ||
    byName?.get(normalizeAttendeeNameKey(rawName));

  if (matchedMember) {
    return formatAttendeeLabel(matchedMember.nama, matchedMember.jabatan);
  }

  const origin = String(
    rec.guestOrigin ||
      (rec.memberSekolah && rec.memberSekolah !== '-' ? rec.memberSekolah : '') ||
      (rec.memberPimpinan && rec.memberPimpinan !== '-' ? rec.memberPimpinan : '') ||
      (rec.isGuest ? 'Tamu / Undangan' : 'Kader')
  )
    .replace(/\s+/g, ' ')
    .trim();

  return formatAttendeeLabel(rawName, origin);
}

function buildMemberLookupMaps(wsMembers: WorkspaceMember[] = []) {
  const activeMembers = wsMembers.filter(
    (m) => m.is_active !== false && String(m.nama || '').trim()
  );
  const byNia = new Map<string, WorkspaceMember>();
  const byName = new Map<string, WorkspaceMember>();

  activeMembers.forEach((m) => {
    if (m.nia && m.nia !== '-' && m.nia !== 'GUEST') {
      byNia.set(String(m.nia).trim().toLowerCase(), m);
    }
    const key = normalizeAttendeeNameKey(m.nama);
    if (key) byName.set(key, m);
  });

  return { byNia, byName };
}

export function extractAttendeesFromAgendaRecords(
  records: AgendaAttendanceLike[],
  wsMembers: WorkspaceMember[] = []
): string[] {
  const { byNia, byName } = buildMemberLookupMaps(wsMembers);
  const labels: string[] = [];

  records.forEach((rec) => {
    if (isAbsentStatus(rec.status)) return;
    const label = formatAgendaCheckInRecordLabel(rec, byNia, byName);
    if (label) labels.push(label);
  });

  return mergeUniqueAttendees([], labels);
}

export function buildAgendaAttendanceMatchMap(
  records: AgendaAttendanceLike[],
  wsMembers: WorkspaceMember[] = []
): Map<string, AgendaAttendanceMatchMeta> {
  const { byNia, byName } = buildMemberLookupMaps(wsMembers);
  const map = new Map<string, AgendaAttendanceMatchMeta>();

  records.forEach((rec) => {
    if (isAbsentStatus(rec.status)) return;
    const label = formatAgendaCheckInRecordLabel(rec, byNia, byName);
    if (!label) return;
    const key = normalizeAttendeeNameKey(label);
    if (!key || map.has(key)) return;
    map.set(key, {
      label,
      scannedAt: rec.scannedAt || rec.createdAt,
      methodLabel: resolveCheckInMethodLabel(rec),
    });
  });

  return map;
}

export function diffUnsyncedAgendaAttendees(
  currentPesertaList: string[],
  agendaRecords: AgendaAttendanceLike[],
  wsMembers: WorkspaceMember[] = [],
  dismissedKeys?: Set<string>
): string[] {
  const existingKeys = new Set(
    currentPesertaList.map((entry) => normalizeAttendeeNameKey(entry)).filter(Boolean)
  );
  const agendaLabels = extractAttendeesFromAgendaRecords(agendaRecords, wsMembers);
  return agendaLabels.filter((label) => {
    const key = normalizeAttendeeNameKey(label);
    if (!key || existingKeys.has(key)) return false;
    if (dismissedKeys?.has(key)) return false;
    return true;
  });
}

export function parseAgendaTimeRange(agenda: {
  startTime?: string;
  endTime?: string;
  time?: string;
}): { start: string; end: string } {
  const normalizeHhMm = (val?: string) => {
    const raw = String(val || '').trim();
    const match = raw.match(/(\d{1,2})[:.](\d{2})/);
    if (!match) return '';
    const hh = match[1].padStart(2, '0');
    const mm = match[2];
    const hourNum = Number(hh);
    const minNum = Number(mm);
    if (hourNum < 0 || hourNum > 23 || minNum < 0 || minNum > 59) return '';
    return `${hh}:${mm}`;
  };

  let start = normalizeHhMm(agenda.startTime);
  let end = normalizeHhMm(agenda.endTime);

  if ((!start || !end) && agenda.time) {
    const parts = String(agenda.time).split(/[-–]|s\.?d\.?/i);
    if (!start && parts[0]) start = normalizeHhMm(parts[0]);
    if (!end && parts[1]) end = normalizeHhMm(parts[1]);
  }

  return { start, end };
}
