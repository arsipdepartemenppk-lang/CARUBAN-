import {
  getPedomanBanomProfile,
  resolveEffectiveWorkspaceSkDates,
} from './pedomanIpnuIppnu';
import { getSkCountdownInfo, toReadableDateString } from './timestampUtils';
import { isValidSkStructureEntry } from './skParser';
import type {
  Workspace,
  WorkspaceBanom,
  WorkspaceSkHistoryEntry,
  WorkspaceSkSummaryMember,
  WorkspaceStatusSK,
  WorkspaceTingkatan,
} from '../types/workspace';

export type SkVerificationStatusCode =
  | 'VALID_ACTIVE'
  | 'EXPIRED'
  | 'SUPERSEDED'
  | 'PENDING'
  | 'REJECTED'
  | 'MISMATCH';

export interface VerifiedWorkspaceSkPayload {
  id: string;
  banom: WorkspaceBanom;
  tingkatan: WorkspaceTingkatan;
  nama_lembaga: string;
  zona_koorzon?: string;
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  status_sk: WorkspaceStatusSK;
  sk_version?: number;
  sk_history?: WorkspaceSkHistoryEntry[];
  sk_file_url?: string;
  sk_file_name?: string;
  sk_susunan_ringkas?: WorkspaceSkSummaryMember[];
  koordinat_gps?: {
    alamat?: string;
    lat?: number;
    lng?: number;
  };
  approved_by_name?: string;
  approved_at?: string;
}

export interface SkVerificationEvaluation {
  isAuthentic: boolean;
  statusCode: SkVerificationStatusCode;
  headline: string;
  subtitle: string;
  tone: 'emerald' | 'amber' | 'rose';
  workspaceId: string;
  matchedNomorSk: string;
  currentNomorSk: string;
  namaLembaga: string;
  banom: WorkspaceBanom;
  tingkatan: WorkspaceTingkatan;
  kodeOrganisasi: string;
  skVersion: number;
  tglMulaiSk: string;
  tglBerakhirSk: string;
  tglMulaiLabel: string;
  tglBerakhirLabel: string;
  wasAdjustedToPedoman: boolean;
  countdownLabel: string;
  masaKhidmatPedoman: string;
  instansiPengesahSk: string;
  zonaKoorzon: string;
  alamatSekretariat: string;
  approvedByName: string;
  approvedAtLabel: string;
  skFileUrl: string;
  skFileName: string;
  skSusunanRingkas: WorkspaceSkSummaryMember[];
  supersededEntry?: WorkspaceSkHistoryEntry;
}

export interface ParsedVerifyUrlTarget {
  kind: 'sk_kepengurusan' | 'surat';
  workspaceId?: string;
  nomorSk?: string;
  suratId?: string;
  path: string;
}

export function normalizeSkNumberForCompare(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function buildWorkspaceVerifyUrl(
  origin: string,
  workspaceId: string,
  nomorSk: string
): string {
  const cleanOrigin = String(origin || '').replace(/\/+$/, '');
  return `${cleanOrigin}/verify?workspace=${encodeURIComponent(
    String(workspaceId || '').trim()
  )}&sk=${encodeURIComponent(String(nomorSk || '').trim())}`;
}

export function parseVerifyUrlTarget(rawText: string): ParsedVerifyUrlTarget | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  let pathname = '';
  let search = '';

  try {
    if (text.startsWith('http://') || text.startsWith('https://')) {
      const url = new URL(text);
      pathname = url.pathname;
      search = url.search;
    } else if (text.startsWith('/')) {
      const url = new URL(text, 'https://caruban.local');
      pathname = url.pathname;
      search = url.search;
    } else {
      return null;
    }
  } catch {
    return null;
  }

  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  if (!normalizedPath.startsWith('/verify')) return null;

  const params = new URLSearchParams(search);
  const workspaceId = (params.get('workspace') || params.get('ws') || '').trim();
  const nomorSk = (params.get('sk') || '').trim();

  if (workspaceId) {
    const queryParts = [`workspace=${encodeURIComponent(workspaceId)}`];
    if (nomorSk) queryParts.push(`sk=${encodeURIComponent(nomorSk)}`);
    return {
      kind: 'sk_kepengurusan',
      workspaceId,
      nomorSk,
      path: `/verify?${queryParts.join('&')}`,
    };
  }

  const segments = normalizedPath.split('/').filter(Boolean);
  if (segments.length >= 2 && segments[0] === 'verify') {
    const suratId = decodeURIComponent(segments.slice(1).join('/'));
    if (suratId.startsWith('ws_')) {
      return {
        kind: 'sk_kepengurusan',
        workspaceId: suratId,
        nomorSk,
        path: `/verify?workspace=${encodeURIComponent(suratId)}${
          nomorSk ? `&sk=${encodeURIComponent(nomorSk)}` : ''
        }`,
      };
    }
    return {
      kind: 'surat',
      suratId,
      path: `/verify/${encodeURIComponent(suratId)}`,
    };
  }

  return null;
}

export function evaluateWorkspaceSkVerification(
  ws: VerifiedWorkspaceSkPayload | Workspace,
  requestedSk?: string | null,
  referenceDate: Date = new Date()
): SkVerificationEvaluation {
  const banom: WorkspaceBanom = ws.banom === 'IPPNU' ? 'IPPNU' : 'IPNU';
  const tingkatan: WorkspaceTingkatan = (
    ['PC', 'PAC', 'PK', 'PR', 'PAR'].includes(String(ws.tingkatan))
      ? ws.tingkatan
      : 'PK'
  ) as WorkspaceTingkatan;

  const pedoman = getPedomanBanomProfile(banom, tingkatan);
  const resolvedDates = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: ws.tgl_mulai_sk,
    tglBerakhirSk: ws.tgl_berakhir_sk,
    tingkatan,
  });
  const countdown = getSkCountdownInfo(resolvedDates.effectiveEndDate, referenceDate);

  const normalizedReq = normalizeSkNumberForCompare(requestedSk);
  const normalizedCurrent = normalizeSkNumberForCompare(ws.nomor_sk);
  const historyList = Array.isArray(ws.sk_history) ? ws.sk_history : [];

  const matchedHistory = normalizedReq
    ? historyList.find(
        (entry) => normalizeSkNumberForCompare(entry?.nomor_sk) === normalizedReq
      )
    : undefined;

  const isSkNumberProvided = normalizedReq.length > 0;
  const matchesCurrentSk = !isSkNumberProvided || normalizedReq === normalizedCurrent;

  const sanitizedRingkas: WorkspaceSkSummaryMember[] = Array.isArray(ws.sk_susunan_ringkas)
    ? ws.sk_susunan_ringkas
        .filter(
          (row) =>
            row && isValidSkStructureEntry(row.jabatan, row.nama, row.unit_bidang)
        )
        .map((row) => ({
          unit_bidang: String(row.unit_bidang || 'Pengurus Harian'),
          jabatan: String(row.jabatan),
          nama: String(row.nama),
        }))
    : [];

  const baseInfo = {
    workspaceId: ws.id,
    matchedNomorSk: requestedSk?.trim() || ws.nomor_sk || '-',
    currentNomorSk: ws.nomor_sk || '-',
    namaLembaga: ws.nama_lembaga || '-',
    banom,
    tingkatan,
    kodeOrganisasi: pedoman.kodeOrganisasi,
    skVersion: Number(ws.sk_version || 1),
    tglMulaiSk: ws.tgl_mulai_sk || '',
    tglBerakhirSk: resolvedDates.effectiveEndDate || '',
    tglMulaiLabel: toReadableDateString(ws.tgl_mulai_sk),
    tglBerakhirLabel: toReadableDateString(resolvedDates.effectiveEndDate),
    wasAdjustedToPedoman: resolvedDates.wasCorrectedToPedoman,
    countdownLabel: countdown.label,
    masaKhidmatPedoman: pedoman.masaKhidmatLabel,
    instansiPengesahSk: pedoman.instansiPengesahSk,
    zonaKoorzon: ws.zona_koorzon || 'Belum ditentukan',
    alamatSekretariat: ws.koordinat_gps?.alamat || 'Belum dilengkapi',
    approvedByName: ws.approved_by_name || pedoman.instansiPengesahSk,
    approvedAtLabel: ws.approved_at ? toReadableDateString(ws.approved_at) : '-',
    skFileUrl: String(ws.sk_file_url || ''),
    skFileName: String(ws.sk_file_name || ''),
    skSusunanRingkas: sanitizedRingkas,
  };

  if (!matchesCurrentSk && matchedHistory) {
    return {
      ...baseInfo,
      isAuthentic: true,
      statusCode: 'SUPERSEDED',
      headline: 'SP VERSI TERDAHULU (TELAH DIPERBARUI)',
      subtitle: `Nomor SP ${requestedSk} tercatat sebagai SP v${matchedHistory.sk_version} yang telah digantikan oleh Reshuffle/PAW ke SP v${baseInfo.skVersion} (${ws.nomor_sk}).`,
      tone: 'amber',
      supersededEntry: matchedHistory,
    };
  }

  if (!matchesCurrentSk) {
    return {
      ...baseInfo,
      isAuthentic: false,
      statusCode: 'MISMATCH',
      headline: 'NOMOR SP TIDAK COCOK',
      subtitle: `Nomor SP pada QR (${requestedSk}) tidak sesuai dengan SP resmi lembaga yang tercatat (${ws.nomor_sk}).`,
      tone: 'rose',
    };
  }

  if (ws.status_sk === 'rejected') {
    return {
      ...baseInfo,
      isAuthentic: false,
      statusCode: 'REJECTED',
      headline: 'SP DITOLAK / TIDAK BERLAKU',
      subtitle: 'Pengajuan SP kepengurusan ini berstatus ditolak pada sistem.',
      tone: 'rose',
    };
  }

  if (ws.status_sk === 'pending') {
    return {
      ...baseInfo,
      isAuthentic: false,
      statusCode: 'PENDING',
      headline: 'SP MENUNGGU PENGESAHAN',
      subtitle: 'SP sudah terdaftar di sistem namun masih menunggu persetujuan Admin / Sekretaris PC.',
      tone: 'amber',
    };
  }

  if (ws.status_sk === 'expired' || countdown.status === 'expired') {
    return {
      ...baseInfo,
      isAuthentic: true,
      statusCode: 'EXPIRED',
      headline: 'SP TERCATAT — MASA KHIDMAT BERAKHIR',
      subtitle: `SP kepengurusan ini sah tercatat atas nama ${ws.nama_lembaga}, namun masa khidmatnya telah selesai (${countdown.label}).`,
      tone: 'amber',
    };
  }

  return {
    ...baseInfo,
    isAuthentic: true,
    statusCode: 'VALID_ACTIVE',
    headline: 'SP KEPENGURUSAN SAH & AKTIF',
    subtitle: `Terverifikasi resmi atas nama ${ws.nama_lembaga} (${banom} · ${tingkatan}).`,
    tone: 'emerald',
  };
}
