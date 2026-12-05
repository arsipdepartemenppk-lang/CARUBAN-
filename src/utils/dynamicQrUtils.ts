import CryptoJS from 'crypto-js';

const DYNAMIC_QR_HMAC_SECRET = 'CarubanCore_DynamicAgendaQR_HMAC_2026_PC_IPNU_IPPNU';

export type DynamicQrInterval = 15 | 30 | 60;
export const DEFAULT_DYNAMIC_QR_INTERVAL: DynamicQrInterval = 30;

export interface DynamicQrPayloadInfo {
  agendaId: string;
  isDynamic: boolean;
  token?: string;
  slot?: number;
  intervalSeconds: number;
  rawText: string;
}

export interface DynamicQrVerificationResult {
  status: 'valid' | 'expired' | 'invalid' | 'static';
  isAcceptable: boolean;
  isDynamic: boolean;
  slot?: number;
  intervalSeconds: number;
  message: string;
}

export function normalizeQrInterval(interval?: number | string | null): DynamicQrInterval {
  const num = Number(interval);
  if (num === 15 || num === 30 || num === 60) {
    return num;
  }
  return DEFAULT_DYNAMIC_QR_INTERVAL;
}

export function getCurrentTimeSlot(intervalSeconds: number = DEFAULT_DYNAMIC_QR_INTERVAL, nowMs: number = Date.now()): number {
  const iv = normalizeQrInterval(intervalSeconds);
  return Math.floor(nowMs / (iv * 1000));
}

export function getRemainingSlotSeconds(intervalSeconds: number = DEFAULT_DYNAMIC_QR_INTERVAL, nowMs: number = Date.now()): number {
  const iv = normalizeQrInterval(intervalSeconds);
  const elapsedInSlot = Math.floor(nowMs / 1000) % iv;
  return iv - elapsedInSlot;
}

export function generateDynamicAgendaToken(
  agendaId: string,
  slot: number,
  intervalSeconds: number = DEFAULT_DYNAMIC_QR_INTERVAL
): string {
  const iv = normalizeQrInterval(intervalSeconds);
  const signature = CryptoJS.HmacSHA256(`${agendaId}:${slot}:${iv}`, DYNAMIC_QR_HMAC_SECRET).toString();
  return signature.slice(0, 12).toUpperCase();
}

export function buildDynamicAgendaQrUrl(
  agendaId: string,
  options?: {
    origin?: string;
    intervalSeconds?: number;
    isStatic?: boolean;
    slotOffset?: number;
    nowMs?: number;
  }
): {
  url: string;
  token?: string;
  slot?: number;
  intervalSeconds: DynamicQrInterval;
  remainingSeconds: number;
  isDynamic: boolean;
} {
  const origin = options?.origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const iv = normalizeQrInterval(options?.intervalSeconds);
  const nowMs = options?.nowMs ?? Date.now();

  if (options?.isStatic) {
    return {
      url: `${origin}/presensi/public/${agendaId}`,
      intervalSeconds: iv,
      remainingSeconds: iv,
      isDynamic: false
    };
  }

  const slot = getCurrentTimeSlot(iv, nowMs) + (options?.slotOffset || 0);
  const token = generateDynamicAgendaToken(agendaId, slot, iv);
  const remainingSeconds = getRemainingSlotSeconds(iv, nowMs);
  const url = `${origin}/presensi/public/${agendaId}?dyn=${encodeURIComponent(token)}&slot=${slot}&iv=${iv}`;

  return {
    url,
    token,
    slot,
    intervalSeconds: iv,
    remainingSeconds,
    isDynamic: true
  };
}

export function verifyDynamicAgendaToken(
  agendaId: string,
  token?: string | null,
  slotParam?: string | number | null,
  intervalParam?: string | number | null,
  nowMs: number = Date.now()
): DynamicQrVerificationResult {
  const iv = normalizeQrInterval(intervalParam);

  if (!token && !slotParam) {
    return {
      status: 'static',
      isAcceptable: true,
      isDynamic: false,
      intervalSeconds: iv,
      message: 'Tautan presensi statis acara.'
    };
  }

  const parsedSlot = Number(slotParam);
  const cleanToken = (token || '').trim().toUpperCase();

  if (!agendaId || !cleanToken || !Number.isInteger(parsedSlot) || parsedSlot <= 0) {
    return {
      status: 'invalid',
      isAcceptable: false,
      isDynamic: true,
      intervalSeconds: iv,
      message: 'Token QR dinamis tidak valid atau telah dimodifikasi.'
    };
  }

  const expectedTokenForSlot = generateDynamicAgendaToken(agendaId, parsedSlot, iv);
  if (cleanToken !== expectedTokenForSlot) {
    return {
      status: 'invalid',
      isAcceptable: false,
      isDynamic: true,
      slot: parsedSlot,
      intervalSeconds: iv,
      message: 'Tanda tangan kriptografi QR dinamis tidak cocok.'
    };
  }

  const currentSlot = getCurrentTimeSlot(iv, nowMs);
  // Tolerate current slot, 1 previous slot (grace period for camera scan + network), or +1 slight clock skew
  if (Math.abs(currentSlot - parsedSlot) <= 1) {
    return {
      status: 'valid',
      isAcceptable: true,
      isDynamic: true,
      slot: parsedSlot,
      intervalSeconds: iv,
      message: `QR Dinamis aktif terverifikasi (slot #${parsedSlot}).`
    };
  }

  return {
    status: 'expired',
    isAcceptable: false,
    isDynamic: true,
    slot: parsedSlot,
    intervalSeconds: iv,
    message: 'Kode QR Dinamis sudah kedaluwarsa. Pindai kode QR terbaru di layar panitia.'
  };
}

export function parseAgendaQRPayload(rawText: string): DynamicQrPayloadInfo | null {
  const text = (rawText || '').trim();
  if (!text) return null;

  // 1. Check URL pattern /presensi/public/:agendaId
  if (text.includes('/presensi/public/')) {
    try {
      const urlObj = text.startsWith('http')
        ? new URL(text)
        : new URL(text, typeof window !== 'undefined' ? window.location.origin : 'https://carubancore.app');
      const match = urlObj.pathname.match(/\/presensi\/public\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) {
        const dyn = urlObj.searchParams.get('dyn') || urlObj.searchParams.get('token') || undefined;
        const slotStr = urlObj.searchParams.get('slot');
        const ivStr = urlObj.searchParams.get('iv');
        const slot = slotStr ? Number(slotStr) : undefined;
        const intervalSeconds = normalizeQrInterval(ivStr);
        return {
          agendaId: match[1],
          isDynamic: Boolean(dyn && slot),
          token: dyn,
          slot: Number.isFinite(slot) ? slot : undefined,
          intervalSeconds,
          rawText: text
        };
      }
    } catch {
      const match = text.match(/\/presensi\/public\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) {
        return {
          agendaId: match[1],
          isDynamic: false,
          intervalSeconds: DEFAULT_DYNAMIC_QR_INTERVAL,
          rawText: text
        };
      }
    }
  }

  // 2. Check JSON format { agendaId, dyn, slot, iv }
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text);
      if (json && typeof json.agendaId === 'string' && json.agendaId.trim()) {
        const dyn = json.dyn || json.token || undefined;
        const slot = json.slot !== undefined ? Number(json.slot) : undefined;
        return {
          agendaId: json.agendaId.trim(),
          isDynamic: Boolean(dyn && slot),
          token: dyn,
          slot: Number.isFinite(slot) ? slot : undefined,
          intervalSeconds: normalizeQrInterval(json.iv),
          rawText: text
        };
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  return null;
}

export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const clean: Record<string, any> = {};
  Object.entries(obj).forEach(([key, value]) => {
    if (value !== undefined) {
      clean[key] = value;
    }
  });
  return clean as T;
}
