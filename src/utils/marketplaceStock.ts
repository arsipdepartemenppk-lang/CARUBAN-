import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import type { MarketplaceCartEntry, MarketplaceItem, MarketplaceOrder } from '../types/marketplacePayment';

export interface StockReservationLine {
  itemId: string;
  title: string;
  quantity: number;
}

export interface StockDeltaResult {
  ok: true;
  nextStock: number;
  nextStatus: MarketplaceItem['status'];
}

export interface StockDeltaError {
  ok: false;
  reason: string;
}

/**
 * Only non-seed Firestore marketplace_items documents with an explicit numeric stock
 * are tracked by atomic stock reservations.
 */
export function shouldTrackItemStock(item: Pick<MarketplaceItem, 'id' | 'stock' | 'isCatalogSeed'>): boolean {
  if (!item?.id || item.isCatalogSeed) return false;
  if (item.id.startsWith('seed-')) return false;
  return typeof item.stock === 'number' && Number.isFinite(item.stock);
}

/**
 * Pure helper computing the next stock & status on reservation.
 * Rejects insufficient stock or invalid quantities.
 */
export function computeStockReservation(
  currentStock: number,
  currentStatus: MarketplaceItem['status'],
  quantity: number
): StockDeltaResult | StockDeltaError {
  const qty = Math.trunc(Number(quantity) || 0);
  if (qty < 1 || qty > 1000) {
    return { ok: false, reason: 'Jumlah pembelian tidak valid untuk reservasi stok.' };
  }
  const stock = Math.trunc(Number(currentStock));
  if (!Number.isFinite(stock) || stock < 0) {
    return { ok: false, reason: 'Data stok produk tidak valid.' };
  }
  if (stock < qty) {
    return {
      ok: false,
      reason:
        stock <= 0
          ? 'Stok produk baru saja habis.'
          : `Stok tersisa ${stock}, tidak cukup untuk ${qty} item.`,
    };
  }
  const nextStock = stock - qty;
  const nextStatus: MarketplaceItem['status'] = nextStock === 0 ? 'Habis' : currentStatus;
  return { ok: true, nextStock, nextStatus };
}

/**
 * Pure helper computing the next stock & status when a seller/admin cancels/expires an order.
 */
export function computeStockRelease(
  currentStock: number,
  currentStatus: MarketplaceItem['status'],
  quantity: number
): StockDeltaResult {
  const qty = Math.max(0, Math.min(1000, Math.trunc(Number(quantity) || 0)));
  const stock = Math.max(0, Math.trunc(Number(currentStock) || 0));
  const nextStock = Math.min(100000, stock + qty);
  const nextStatus: MarketplaceItem['status'] =
    currentStatus === 'Habis' && nextStock > 0 ? 'Tersedia' : currentStatus;
  return { ok: true, nextStock, nextStatus };
}

/**
 * Aggregate cart entries by Firestore itemId (multiple variants of the same item combine).
 */
export function aggregateCartStockLines(cart: MarketplaceCartEntry[]): StockReservationLine[] {
  const byId = new Map<string, StockReservationLine>();
  for (const entry of cart) {
    if (!shouldTrackItemStock(entry.item)) continue;
    const prev = byId.get(entry.item.id);
    if (prev) {
      prev.quantity = Math.min(1000, prev.quantity + Math.max(1, Math.trunc(entry.quantity || 1)));
    } else {
      byId.set(entry.item.id, {
        itemId: entry.item.id,
        title: entry.item.title,
        quantity: Math.max(1, Math.min(1000, Math.trunc(entry.quantity || 1))),
      });
    }
  }
  return Array.from(byId.values());
}

/**
 * Atomically decrements stock in Firestore for all stock-tracked cart items.
 * Returns the list of lines actually decremented so callers can roll back on failure.
 */
export async function reserveMarketplaceStock(
  cart: MarketplaceCartEntry[]
): Promise<{ ok: true; reserved: StockReservationLine[] } | { ok: false; error: string }> {
  const lines = aggregateCartStockLines(cart);
  if (lines.length === 0) return { ok: true, reserved: [] };

  const reserved: StockReservationLine[] = [];
  const nowIso = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const snaps = await Promise.all(
        lines.map((line) => tx.get(doc(db, 'marketplace_items', line.itemId)))
      );
      const pendingWrites: Array<{
        line: StockReservationLine;
        nextStock: number;
        nextStatus: MarketplaceItem['status'];
      }> = [];

      for (let i = 0; i < lines.length; i++) {
        const snap = snaps[i];
        const line = lines[i];
        if (!snap.exists()) continue;
        const data = snap.data() as Partial<MarketplaceItem>;
        if (typeof data.stock !== 'number' || !Number.isFinite(data.stock)) continue;
        const currentStatus: MarketplaceItem['status'] =
          data.status === 'Pre-Order' || data.status === 'Habis' ? data.status : 'Tersedia';
        const calc = computeStockReservation(data.stock, currentStatus, line.quantity);
        if ('reason' in calc) {
          throw new Error(`STOCK_INSUFFICIENT:${line.title}: ${calc.reason}`);
        }
        pendingWrites.push({ line, nextStock: calc.nextStock, nextStatus: calc.nextStatus });
      }

      for (const write of pendingWrites) {
        tx.update(doc(db, 'marketplace_items', write.line.itemId), {
          stock: write.nextStock,
          status: write.nextStatus,
          updatedAt: nowIso,
        });
        reserved.push(write.line);
      }
    });
    return { ok: true, reserved };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('STOCK_INSUFFICIENT:')) {
      return { ok: false, error: msg.slice('STOCK_INSUFFICIENT:'.length) };
    }
    return {
      ok: false,
      error: 'Gagal menahan stok produk. Periksa koneksi Anda atau coba ulangi.',
    };
  }
}

/**
 * Restores stock for an order when a seller or admin cancels/expires it.
 * Safe no-op for catalog seed items or items without explicit numeric stock.
 */
export async function releaseMarketplaceStockForOrder(
  order: Pick<MarketplaceOrder, 'itemId' | 'quantity'>
): Promise<boolean> {
  if (!order.itemId || order.itemId.startsWith('seed-')) return false;
  const qty = Math.max(1, Math.min(1000, Math.trunc(Number(order.quantity) || 1)));
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'marketplace_items', order.itemId);
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data() as Partial<MarketplaceItem>;
      if (typeof data.stock !== 'number' || !Number.isFinite(data.stock)) return;
      const currentStatus: MarketplaceItem['status'] =
        data.status === 'Pre-Order' || data.status === 'Habis' ? data.status : 'Tersedia';
      const next = computeStockRelease(data.stock, currentStatus, qty);
      tx.update(ref, {
        stock: next.nextStock,
        status: next.nextStatus,
        updatedAt: new Date().toISOString(),
      });
    });
    return true;
  } catch {
    return false;
  }
}
