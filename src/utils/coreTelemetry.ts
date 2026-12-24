import type { CoreScores, PKSkStatus } from '../constants/coreRules';
import type { MasterPK } from '../services/pkService';
import type {
  Workspace,
  WorkspaceNotulensi,
  WorkspaceProgram,
} from '../types/workspace';
import { computeTorRabTotal, hasTorContent } from './torTemplates';

export interface CoreTelemetryInputs {
  pk?: MasterPK;
  namaPK: string;
  organisasi?: string;
  members: Array<Record<string, any>>;
  visitasis: Array<Record<string, any>>;
  workspaces: Workspace[];
  suratKeluar: Array<Record<string, any>>;
  suratMasuk: Array<Record<string, any>>;
  agendas: Array<Record<string, any>>;
  attendances: Array<Record<string, any>>;
  programs: WorkspaceProgram[];
  notulensi: WorkspaceNotulensi[];
  kasTransaksi: Array<Record<string, any>>;
}

export interface CorePillarEvidence {
  summary: string;
  appMenuLabel: string;
  appRoute: string;
  hasEvidence: boolean;
}

export interface PkAppTelemetry {
  workspace?: Workspace;
  hasActiveSkWorkspace: boolean;
  skStatusLabel: PKSkStatus;
  skPengurusCount: number;
  suratKeluarCount: number;
  suratMasukCount: number;
  notulensiCount: number;
  memberCount: number;
  niaCount: number;
  kaderisasiAgendaCount: number;
  attendanceCount: number;
  kasCount: number;
  programsWithRabCount: number;
  totalRabOrEstimasi: number;
  programCount: number;
  completedProgramCount: number;
  torCount: number;
  agendaCount: number;
  visitCount: number;
  connectedPillarsCount: number;
  digitalReadinessPercent: number;
  pillarEvidence: Record<keyof CoreScores, CorePillarEvidence>;
  suggestedScores: CoreScores;
}

export function normalizePkEntityKey(value?: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/\bpimpinan komisariat\b/gi, '')
    .replace(/^pk\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
}

export function pkTextMatches(candidate?: string, targetNorm?: string): boolean {
  if (!candidate || !targetNorm || targetNorm.length < 3) return false;
  const candNorm = normalizePkEntityKey(candidate);
  if (!candNorm || candNorm.length < 3) return false;
  return candNorm === targetNorm || candNorm.includes(targetNorm) || targetNorm.includes(candNorm);
}

function clampScore(val: number): number {
  return Math.min(5, Math.max(1, Math.round(val)));
}

function resolveWorkspaceSkStatus(ws?: Workspace, pk?: MasterPK): PKSkStatus {
  const statusSk = (ws?.status_sk || pk?.status_sk || '').toLowerCase();
  const endDateStr = ws?.tgl_berakhir_sk || pk?.tgl_berakhir_sk || '';
  if (statusSk === 'active' || statusSk === 'aktif') {
    if (endDateStr) {
      const endMs = Date.parse(endDateStr);
      const daysLeft = Number.isFinite(endMs) ? (endMs - Date.now()) / 86_400_000 : 999;
      if (daysLeft <= 0) return 'Masa Perpanjangan';
      if (daysLeft <= 45) return 'Masa Perpanjangan';
    }
    return 'SK Aktif';
  }
  if (statusSk === 'expired' || statusSk === 'pending') {
    return 'Masa Perpanjangan';
  }
  if (pk?.nomor_sk) return 'SK Aktif';
  return 'Belum Ber-SK';
}

export function computePkAppTelemetry(input: CoreTelemetryInputs): PkAppTelemetry {
  const pkNorm = normalizePkEntityKey(input.namaPK);
  const orgUpper = (input.organisasi || input.pk?.organisasi || '').toUpperCase();

  const workspace = input.workspaces.find((ws) => {
    if (input.pk?.workspace_id && ws.id === input.pk.workspace_id) return true;
    if (input.pk?.id && ws.master_pk_id === input.pk.id) return true;
    if (ws.tingkatan !== 'PK') return false;
    const sameOrg = !orgUpper || orgUpper === 'BERSAMA' || ws.banom === orgUpper;
    return sameOrg && pkTextMatches(ws.nama_lembaga, pkNorm);
  });

  const matchedMembers = input.members.filter((m) => {
    const schoolHit = pkTextMatches(m.namaSekolah || m.asalPimpinan, pkNorm);
    if (!schoolHit) return false;
    if (!orgUpper || orgUpper === 'BERSAMA' || !m.organisasi) return true;
    return String(m.organisasi).toUpperCase() === orgUpper;
  });

  const memberCount = Math.max(input.pk?.jumlahAnggota || 0, matchedMembers.length);
  const niaCount = matchedMembers.filter(
    (m) => typeof m.nomorIndukAnggota === 'string' && m.nomorIndukAnggota.trim().length >= 4
  ).length;

  const matchedVisits = input.visitasis.filter((v) => pkTextMatches(v.targetLembaga, pkNorm));
  const visitCount = Math.max(matchedVisits.length, input.pk?.jumlahKunjungan || 0);

  const matchedSuratKeluar = input.suratKeluar.filter(
    (s) =>
      (workspace && s.workspace_id === workspace.id) ||
      pkTextMatches(s.tujuan || s.asalPimpinan || s.perihal, pkNorm)
  );
  const matchedSuratMasuk = input.suratMasuk.filter(
    (s) =>
      (workspace && s.workspace_id === workspace.id) ||
      pkTextMatches(s.asalSurat || s.pengirim || s.perihal, pkNorm)
  );

  const matchedAgendas = input.agendas.filter(
    (a) =>
      (workspace && a.workspace_id === workspace.id) ||
      pkTextMatches(a.organizer || a.title || a.location, pkNorm)
  );
  const agendaIdSet = new Set(matchedAgendas.map((a) => String(a.id)));
  const kaderisasiAgendaCount = matchedAgendas.filter((a) =>
    /(kader|makesta|lakmud|pelatihan|upgrade|latihan)/i.test(
      `${a.category || ''} ${a.title || ''}`
    )
  ).length;

  const matchedAttendances = input.attendances.filter(
    (att) =>
      agendaIdSet.has(String(att.meetingId || '')) ||
      pkTextMatches(att.memberSekolah || att.memberPimpinan, pkNorm)
  );

  const matchedPrograms = workspace
    ? input.programs.filter((p) => p.workspace_id === workspace.id)
    : [];
  const completedProgramCount = matchedPrograms.filter(
    (p) => p.status_realisasi === 'Terlaksana'
  ).length;
  const torPrograms = matchedPrograms.filter((p) => hasTorContent(p.tor));
  const torAgendas = matchedAgendas.filter((a) => hasTorContent(a.tor));
  const torCount = torPrograms.length + torAgendas.length;

  const matchedNotulensi = workspace
    ? input.notulensi.filter((n) => n.workspace_id === workspace.id)
    : [];

  const matchedKas = workspace
    ? input.kasTransaksi.filter((k) => k.workspace_id === workspace.id)
    : [];

  const programsWithRab = matchedPrograms.filter(
    (p) => (p.tor?.rincian_anggaran?.length || 0) > 0 || (p.estimasi_biaya || 0) > 0
  );
  const totalRabOrEstimasi = matchedPrograms.reduce((sum, p) => {
    const torRab = computeTorRabTotal(p.tor);
    return sum + (torRab > 0 ? torRab : Number(p.estimasi_biaya || 0));
  }, 0);

  const skStatusLabel = resolveWorkspaceSkStatus(workspace, input.pk);
  const hasActiveSkWorkspace = Boolean(workspace && workspace.status_sk === 'active');
  const skPengurusCount = workspace?.sk_susunan_ringkas?.length || 0;

  const totalLetters = matchedSuratKeluar.length + matchedSuratMasuk.length;
  const rakerOrRapatCount = matchedNotulensi.length + matchedAgendas.filter((a) => /rapat|raker|pleno/i.test(`${a.category || ''} ${a.title || ''}`)).length;

  // Deterministic suggested 5-pillar scores grounded in real app records
  const legalitasScore: number[] = [
    skStatusLabel === 'SK Aktif' ? 5 : skStatusLabel === 'Masa Perpanjangan' ? 3 : 1,
    skPengurusCount >= 10 ? 5 : skPengurusCount >= 5 ? 4 : input.pk?.namaKetua ? 3 : 1,
    rakerOrRapatCount >= 2 ? 5 : rakerOrRapatCount === 1 ? 4 : 2,
    hasActiveSkWorkspace ? 4 : input.pk?.nomor_sk ? 3 : 2,
    skStatusLabel === 'SK Aktif' ? 4 : 2,
  ];

  const administrasiScore: number[] = [
    matchedSuratKeluar.length >= 4 ? 5 : matchedSuratKeluar.length >= 2 ? 4 : matchedSuratKeluar.length === 1 ? 3 : 1,
    matchedNotulensi.length >= 2 ? 5 : matchedNotulensi.length === 1 ? 4 : 2,
    torCount >= 2 ? 5 : torCount === 1 ? 4 : totalLetters > 0 ? 3 : 1,
    matchedAttendances.length >= 15 ? 5 : matchedAttendances.length >= 5 ? 4 : matchedAgendas.length > 0 ? 3 : 1,
    matchedSuratMasuk.length + matchedSuratKeluar.length >= 3 ? 4 : totalLetters > 0 ? 3 : 2,
  ];

  const kaderisasiScore: number[] = [
    kaderisasiAgendaCount >= 2 ? 5 : kaderisasiAgendaCount === 1 ? 4 : matchedAgendas.length > 0 ? 3 : 1,
    niaCount >= 20 ? 5 : niaCount >= 10 ? 4 : memberCount >= 10 ? 3 : memberCount > 0 ? 2 : 1,
    completedProgramCount >= 2 ? 4 : memberCount >= 15 ? 3 : 2,
    matchedAttendances.length >= 10 ? 4 : kaderisasiAgendaCount > 0 ? 3 : 2,
    memberCount >= 25 ? 5 : memberCount >= 12 ? 4 : memberCount > 0 ? 3 : 1,
  ];

  const keuanganScore: number[] = [
    matchedKas.length >= 6 ? 5 : matchedKas.length >= 2 ? 4 : matchedKas.length === 1 ? 3 : 2,
    matchedKas.length >= 3 ? 5 : programsWithRab.length > 0 ? 4 : 2,
    matchedKas.length >= 2 ? 4 : programsWithRab.length > 0 ? 3 : 2,
    totalRabOrEstimasi > 0 ? 4 : 2,
    programsWithRab.length >= 2 ? 4 : programsWithRab.length === 1 ? 3 : 2,
  ];

  const inovasiScore: number[] = [
    completedProgramCount >= 3 ? 5 : completedProgramCount >= 1 ? 4 : matchedPrograms.length > 0 ? 3 : 1,
    visitCount >= 2 ? 5 : visitCount === 1 ? 4 : input.pk?.namaPembina ? 3 : 2,
    matchedAgendas.length >= 3 ? 4 : matchedAgendas.length >= 1 ? 3 : 2,
    torCount >= 1 ? 4 : matchedPrograms.length > 0 ? 3 : 2,
    clampScore((completedProgramCount + visitCount + (memberCount >= 15 ? 1 : 0)) >= 3 ? 4 : 2),
  ];

  const displaySpStatus =
    skStatusLabel === 'SK Aktif'
      ? 'SP Aktif'
      : skStatusLabel === 'Belum Ber-SK'
        ? 'Belum Ber-SP'
        : skStatusLabel;

  const pillarEvidence: Record<keyof CoreScores, CorePillarEvidence> = {
    legalitas: {
      summary: hasActiveSkWorkspace
        ? `Ruang Kerja SP aktif (${skPengurusCount} pengurus SP) · ${displaySpStatus}`
        : `${displaySpStatus}${input.pk?.nomor_sk ? ` · No. ${input.pk.nomor_sk}` : ' · Belum terhubung Ruang Kerja SP'}`,
      appMenuLabel: 'Ruang Kerja & Master PK',
      appRoute: '/ruang-kerja',
      hasEvidence: hasActiveSkWorkspace || Boolean(input.pk?.nomor_sk),
    },
    administrasi: {
      summary: `${matchedSuratKeluar.length} Surat Keluar · ${matchedSuratMasuk.length} Surat Masuk · ${matchedNotulensi.length} Notulensi`,
      appMenuLabel: 'Persuratan & Template',
      appRoute: '/templates',
      hasEvidence: totalLetters > 0 || matchedNotulensi.length > 0,
    },
    kaderisasi: {
      summary: `${memberCount} Kader (${niaCount} ber-NIA) · ${kaderisasiAgendaCount} Agenda Kaderisasi · ${matchedAttendances.length} Presensi QR`,
      appMenuLabel: 'Data Anggota & Agenda',
      appRoute: '/anggota',
      hasEvidence: memberCount > 0 || kaderisasiAgendaCount > 0 || matchedAttendances.length > 0,
    },
    keuangan: {
      summary: `${matchedKas.length} Catatan Kas · ${programsWithRab.length} Proker ber-RAB`,
      appMenuLabel: 'Pelaporan & RAB Proker',
      appRoute: '/laporan',
      hasEvidence: matchedKas.length > 0 || programsWithRab.length > 0,
    },
    inovasi: {
      summary: `${completedProgramCount}/${matchedPrograms.length} Proker Terlaksana · ${torCount} TOR · ${visitCount}x Visitasi`,
      appMenuLabel: 'Agenda & Visitasi',
      appRoute: '/visitasi',
      hasEvidence: matchedPrograms.length > 0 || torCount > 0 || visitCount > 0 || matchedAgendas.length > 0,
    },
  };

  const connectedPillarsCount = (Object.values(pillarEvidence) as CorePillarEvidence[]).filter(
    (ev) => ev.hasEvidence
  ).length;
  const digitalReadinessPercent = Math.round((connectedPillarsCount / 5) * 100);

  return {
    workspace,
    hasActiveSkWorkspace,
    skStatusLabel,
    skPengurusCount,
    suratKeluarCount: matchedSuratKeluar.length,
    suratMasukCount: matchedSuratMasuk.length,
    notulensiCount: matchedNotulensi.length,
    memberCount,
    niaCount,
    kaderisasiAgendaCount,
    attendanceCount: matchedAttendances.length,
    kasCount: matchedKas.length,
    programsWithRabCount: programsWithRab.length,
    totalRabOrEstimasi,
    programCount: matchedPrograms.length,
    completedProgramCount,
    torCount,
    agendaCount: matchedAgendas.length,
    visitCount,
    connectedPillarsCount,
    digitalReadinessPercent,
    pillarEvidence,
    suggestedScores: {
      legalitas: legalitasScore,
      administrasi: administrasiScore,
      kaderisasi: kaderisasiScore,
      keuangan: keuanganScore,
      inovasi: inovasiScore,
    },
  };
}
