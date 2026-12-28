import {
  formatRupiah,
  ORDER_STATUS_META,
  type MarketplaceOrder,
} from '../types/marketplacePayment';

export type MarketplaceSoundKind =
  | 'incoming_order'
  | 'proof_uploaded'
  | 'payment_success'
  | 'payment_failed'
  | 'payment_pending'
  | 'order_progress'
  | 'qris_scan';

export type MarketplaceBubbleTone = 'emerald' | 'sky' | 'amber' | 'rose';

export interface MarketplaceBubbleAlert {
  id: string;
  eventKey: string;
  orderId: string;
  title: string;
  message: string;
  tone: MarketplaceBubbleTone;
  soundKind: MarketplaceSoundKind;
  targetTab: 'pesanan_saya' | 'pesanan_masuk' | 'riwayat_transaksi';
  createdAt: string;
  read: boolean;
}

const SOUND_PREF_KEY = 'caruban_marketplace_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function getMarketplaceSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setMarketplaceSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function unlockMarketplaceAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

interface ToneStep {
  freq: number;
  startOffsetSec: number;
  durationSec: number;
  type: OscillatorType;
  gain: number;
}

const SOUND_PATTERNS: Record<MarketplaceSoundKind, ToneStep[]> = {
  incoming_order: [
    { freq: 659.25, startOffsetSec: 0, durationSec: 0.11, type: 'triangle', gain: 0.14 },
    { freq: 880.0, startOffsetSec: 0.11, durationSec: 0.12, type: 'triangle', gain: 0.15 },
    { freq: 1174.66, startOffsetSec: 0.23, durationSec: 0.22, type: 'sine', gain: 0.16 },
  ],
  proof_uploaded: [
    { freq: 587.33, startOffsetSec: 0, durationSec: 0.1, type: 'sine', gain: 0.13 },
    { freq: 783.99, startOffsetSec: 0.1, durationSec: 0.16, type: 'sine', gain: 0.15 },
    { freq: 987.77, startOffsetSec: 0.24, durationSec: 0.18, type: 'sine', gain: 0.14 },
  ],
  payment_success: [
    { freq: 523.25, startOffsetSec: 0, durationSec: 0.1, type: 'sine', gain: 0.14 },
    { freq: 659.25, startOffsetSec: 0.09, durationSec: 0.1, type: 'sine', gain: 0.14 },
    { freq: 783.99, startOffsetSec: 0.18, durationSec: 0.12, type: 'sine', gain: 0.15 },
    { freq: 1046.5, startOffsetSec: 0.29, durationSec: 0.26, type: 'triangle', gain: 0.16 },
  ],
  payment_failed: [
    { freq: 392.0, startOffsetSec: 0, durationSec: 0.14, type: 'sawtooth', gain: 0.09 },
    { freq: 311.13, startOffsetSec: 0.15, durationSec: 0.24, type: 'sawtooth', gain: 0.09 },
  ],
  payment_pending: [
    { freq: 523.25, startOffsetSec: 0, durationSec: 0.12, type: 'sine', gain: 0.11 },
    { freq: 659.25, startOffsetSec: 0.13, durationSec: 0.14, type: 'sine', gain: 0.11 },
  ],
  order_progress: [
    { freq: 587.33, startOffsetSec: 0, durationSec: 0.1, type: 'sine', gain: 0.12 },
    { freq: 880.0, startOffsetSec: 0.1, durationSec: 0.18, type: 'sine', gain: 0.13 },
  ],
  qris_scan: [
    { freq: 1046.5, startOffsetSec: 0, durationSec: 0.08, type: 'sine', gain: 0.13 },
    { freq: 1318.51, startOffsetSec: 0.08, durationSec: 0.14, type: 'sine', gain: 0.14 },
  ],
};

const lastPlayedByKind = new Map<MarketplaceSoundKind, number>();
const SOUND_COOLDOWN_MS = 850;

export function playMarketplaceSound(
  kind: MarketplaceSoundKind,
  forceRespectPreference = true,
  bypassCooldown = false
): boolean {
  if (forceRespectPreference && !getMarketplaceSoundEnabled()) return false;
  const nowMs = Date.now();
  if (!bypassCooldown) {
    const prev = lastPlayedByKind.get(kind) ?? 0;
    if (nowMs - prev < SOUND_COOLDOWN_MS) return false;
  }
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime + 0.01;
    const steps = SOUND_PATTERNS[kind] || SOUND_PATTERNS.order_progress;
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, now + step.startOffsetSec);

      gain.gain.setValueAtTime(0.0001, now + step.startOffsetSec);
      gain.gain.exponentialRampToValueAtTime(step.gain, now + step.startOffsetSec + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + step.startOffsetSec + step.durationSec
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + step.startOffsetSec);
      osc.stop(now + step.startOffsetSec + step.durationSec + 0.02);
    }
    lastPlayedByKind.set(kind, nowMs);
    return true;
  } catch {
    return false;
  }
}

export interface TrackedOrderSnapshot {
  status: MarketplaceOrder['status'];
  proofUrl?: string;
  proofSubmittedAt?: string;
  proofRejectedAt?: string;
  updatedAt?: string;
}

export function toOrderSnapshotMap(orders: MarketplaceOrder[]): Record<string, TrackedOrderSnapshot> {
  const map: Record<string, TrackedOrderSnapshot> = {};
  for (const o of orders) {
    if (!o?.orderId) continue;
    map[o.orderId] = {
      status: o.status,
      proofUrl: o.proofUrl,
      proofSubmittedAt: o.proofSubmittedAt,
      proofRejectedAt: o.proofRejectedAt,
      updatedAt: o.updatedAt,
    };
  }
  return map;
}

/**
 * Pure event detector comparing previous & next order maps across buyer and seller feeds.
 * Emits categorized audio + bubble notifications for incoming orders, proof uploads,
 * payment success, payment rejections/failures/expirations, and fulfillment updates.
 */
export function detectMarketplaceOrderEvents(
  prevMap: Record<string, TrackedOrderSnapshot>,
  nextMyOrders: MarketplaceOrder[],
  nextIncomingOrders: MarketplaceOrder[],
  nowIso: string = new Date().toISOString()
): MarketplaceBubbleAlert[] {
  const events: MarketplaceBubbleAlert[] = [];
  const seenEventKeys = new Set<string>();

  const pushEvent = (ev: Omit<MarketplaceBubbleAlert, 'id' | 'read'>) => {
    if (seenEventKeys.has(ev.eventKey)) return;
    seenEventKeys.add(ev.eventKey);
    events.push({
      ...ev,
      id: ev.eventKey,
      read: false,
    });
  };

  // 1. Seller / Admin incoming orders feed
  for (const order of nextIncomingOrders) {
    const prev = prevMap[order.orderId];
    if (!prev) {
      pushEvent({
        eventKey: `incoming-new:${order.orderId}`,
        orderId: order.orderId,
        title: `Pesanan Masuk Baru (${order.orderId})`,
        message: `${order.buyerName} memesan ${order.itemTitle} (${order.quantity}x · ${formatRupiah(order.totalAmount)}).`,
        tone: 'emerald',
        soundKind: 'incoming_order',
        targetTab: 'pesanan_masuk',
        createdAt: order.createdAt || nowIso,
      });
      continue;
    }

    const proofJustSubmitted =
      (order.status === 'menunggu_verifikasi' && prev.status !== 'menunggu_verifikasi') ||
      (Boolean(order.proofSubmittedAt) && order.proofSubmittedAt !== prev.proofSubmittedAt) ||
      (Boolean(order.proofUrl) && !prev.proofUrl);

    if (proofJustSubmitted) {
      pushEvent({
        eventKey: `seller-proof:${order.orderId}:${order.proofSubmittedAt || order.updatedAt}`,
        orderId: order.orderId,
        title: `Bukti Pembayaran Diterima (${order.orderId})`,
        message: `${order.buyerName} mengirim bukti bayar ${formatRupiah(order.totalAmount)}. Segera verifikasi lunas.`,
        tone: 'sky',
        soundKind: 'proof_uploaded',
        targetTab: 'pesanan_masuk',
        createdAt: nowIso,
      });
      continue;
    }

    if (order.status !== prev.status) {
      if (order.status === 'lunas') {
        pushEvent({
          eventKey: `seller-paid:${order.orderId}:${order.paidAt || order.updatedAt}`,
          orderId: order.orderId,
          title: `Pembayaran Lunas (${order.orderId})`,
          message: `Pesanan ${order.itemTitle} dari ${order.buyerName} (${formatRupiah(order.totalAmount)}) sudah LUNAS.`,
          tone: 'emerald',
          soundKind: 'payment_success',
          targetTab: 'pesanan_masuk',
          createdAt: nowIso,
        });
      } else if (order.status === 'selesai') {
        pushEvent({
          eventKey: `seller-done:${order.orderId}:${order.updatedAt}`,
          orderId: order.orderId,
          title: `Transaksi Selesai (${order.orderId})`,
          message: `${order.buyerName} / sistem menandai pesanan ${order.itemTitle} SELESAI.`,
          tone: 'emerald',
          soundKind: 'payment_success',
          targetTab: 'riwayat_transaksi',
          createdAt: nowIso,
        });
      } else if (order.status === 'dibatalkan' || order.status === 'kedaluwarsa') {
        pushEvent({
          eventKey: `seller-failed:${order.orderId}:${order.status}`,
          orderId: order.orderId,
          title:
            order.status === 'kedaluwarsa'
              ? `Pembayaran Kedaluwarsa (${order.orderId})`
              : `Pesanan Dibatalkan (${order.orderId})`,
          message: `Pesanan ${order.itemTitle} oleh ${order.buyerName} berstatus ${ORDER_STATUS_META[order.status].label}.`,
          tone: 'rose',
          soundKind: 'payment_failed',
          targetTab: 'riwayat_transaksi',
          createdAt: nowIso,
        });
      }
    }
  }

  // 2. Buyer orders feed
  for (const order of nextMyOrders) {
    const prev = prevMap[order.orderId];
    if (!prev) {
      pushEvent({
        eventKey: `buyer-new:${order.orderId}`,
        orderId: order.orderId,
        title: `Tagihan Pesanan Dibuat (${order.orderId})`,
        message: `${order.itemTitle} · ${formatRupiah(order.totalAmount)}. Silakan selesaikan pembayaran.`,
        tone: 'amber',
        soundKind: 'payment_pending',
        targetTab: 'pesanan_saya',
        createdAt: order.createdAt || nowIso,
      });
      continue;
    }

    const proofJustRejected =
      Boolean(order.proofRejectedAt) && order.proofRejectedAt !== prev.proofRejectedAt;
    if (proofJustRejected) {
      pushEvent({
        eventKey: `buyer-proof-rejected:${order.orderId}:${order.proofRejectedAt}`,
        orderId: order.orderId,
        title: `Bukti Pembayaran Ditolak (${order.orderId})`,
        message: order.proofRejectedReason
          ? `Alasan penjual: ${order.proofRejectedReason}. Silakan unggah ulang bukti yang valid.`
          : 'Penjual meminta Anda mengunggah ulang bukti pembayaran yang jelas dan sesuai nominal.',
        tone: 'rose',
        soundKind: 'payment_failed',
        targetTab: 'pesanan_saya',
        createdAt: nowIso,
      });
      continue;
    }

    if (order.status !== prev.status) {
      if (order.status === 'menunggu_verifikasi') {
        pushEvent({
          eventKey: `buyer-proof-sent:${order.orderId}:${order.proofSubmittedAt || order.updatedAt}`,
          orderId: order.orderId,
          title: `Bukti Bayar Terkirim (${order.orderId})`,
          message: `Bukti untuk ${order.itemTitle} sedang menunggu verifikasi penjual.`,
          tone: 'sky',
          soundKind: 'proof_uploaded',
          targetTab: 'pesanan_saya',
          createdAt: nowIso,
        });
      } else if (order.status === 'lunas') {
        pushEvent({
          eventKey: `buyer-paid:${order.orderId}:${order.paidAt || order.updatedAt}`,
          orderId: order.orderId,
          title: `Pembayaran Berhasil & Lunas (${order.orderId})`,
          message: `Pembayaran ${order.itemTitle} (${formatRupiah(order.totalAmount)}) telah terverifikasi LUNAS.`,
          tone: 'emerald',
          soundKind: 'payment_success',
          targetTab: 'pesanan_saya',
          createdAt: nowIso,
        });
      } else if (order.status === 'diproses' || order.status === 'siap_diambil' || order.status === 'selesai') {
        pushEvent({
          eventKey: `buyer-progress:${order.orderId}:${order.status}`,
          orderId: order.orderId,
          title: `${ORDER_STATUS_META[order.status].label} (${order.orderId})`,
          message: `Pesanan ${order.itemTitle} kini berstatus "${ORDER_STATUS_META[order.status].label}".`,
          tone: 'emerald',
          soundKind: order.status === 'selesai' ? 'payment_success' : 'order_progress',
          targetTab: 'pesanan_saya',
          createdAt: nowIso,
        });
      } else if (order.status === 'dibatalkan' || order.status === 'kedaluwarsa') {
        pushEvent({
          eventKey: `buyer-failed:${order.orderId}:${order.status}`,
          orderId: order.orderId,
          title:
            order.status === 'kedaluwarsa'
              ? `Pembayaran Tidak Berhasil / Kedaluwarsa (${order.orderId})`
              : `Pesanan Dibatalkan (${order.orderId})`,
          message: `Pesanan ${order.itemTitle} (${formatRupiah(order.totalAmount)}) ${order.status === 'kedaluwarsa' ? 'melewati batas waktu pembayaran' : 'dibatalkan'}.`,
          tone: 'rose',
          soundKind: 'payment_failed',
          targetTab: 'pesanan_saya',
          createdAt: nowIso,
        });
      }
    }
  }

  return events;
}
