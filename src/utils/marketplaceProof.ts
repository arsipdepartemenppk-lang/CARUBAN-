export interface ProofAnalysisResult {
  isPaymentProof: boolean;
  detectedType: 'bank_transfer' | 'qris' | 'ewallet' | 'cash_receipt' | 'not_payment_proof';
  detectedAmountRp: number | null;
  detectedRef: string;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  amountMismatch?: boolean;
}

const ALLOWED_PROOF_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export function validateProofImageFile(file: {
  type?: string;
  size?: number;
  name?: string;
}): { ok: true } | { ok: false; error: string } {
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase().match(/\.[a-z0-9]+$/)?.[0] || '';
  const hasAllowedExt = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'].includes(ext);

  if (!ALLOWED_PROOF_MIME.has(mime) && !hasAllowedExt) {
    return {
      ok: false,
      error: 'Format bukti pembayaran wajib berupa foto JPG, PNG, WEBP, atau HEIC.',
    };
  }
  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size < 1024) {
    return {
      ok: false,
      error: 'Ukuran file foto terlalu kecil atau kosong. Unggah tangkapan layar struk asli.',
    };
  }
  if (size > 8 * 1024 * 1024) {
    return {
      ok: false,
      error: 'Ukuran foto bukti pembayaran maksimal 8 MB.',
    };
  }
  return { ok: true };
}

/**
 * Accepts only strict HTTPS URLs or same-origin uploaded media paths (/api/media/... or /uploads/...).
 * Blocks javascript:, data:, http://, or arbitrary relative paths.
 */
export function isSafeProofUrl(raw?: string | null): boolean {
  const url = String(raw || '').trim();
  if (!url || url.length > 1000) return false;
  if (url.startsWith('/api/media/') || url.startsWith('/uploads/')) {
    return !url.includes('..') && !/[\s"'<>]/.test(url);
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Normalizes a payment proof URL into a safe src/href string.
 */
export function getSafeProofUrl(raw?: string | null): string {
  const url = String(raw || '').trim();
  return isSafeProofUrl(url) ? url : '';
}

/**
 * Compares extracted nominal from AI proof check against expected order total.
 * Allows exact match only (within Rp 0 tolerance for manual unique-code transfers).
 */
export function checkProofAmountMatch(
  detectedAmountRp: number | null | undefined,
  expectedAmountRp: number | null | undefined
): { matched: boolean; mismatch: boolean; diffRp: number } {
  if (
    typeof detectedAmountRp !== 'number' ||
    !Number.isFinite(detectedAmountRp) ||
    detectedAmountRp <= 0 ||
    typeof expectedAmountRp !== 'number' ||
    !Number.isFinite(expectedAmountRp) ||
    expectedAmountRp <= 0
  ) {
    return { matched: false, mismatch: false, diffRp: 0 };
  }
  const diff = Math.round(detectedAmountRp) - Math.round(expectedAmountRp);
  return {
    matched: diff === 0,
    mismatch: Math.abs(diff) > 0,
    diffRp: diff,
  };
}

export function getProofTypeLabel(type: ProofAnalysisResult['detectedType']): string {
  switch (type) {
    case 'bank_transfer':
      return 'Transfer Bank / M-Banking';
    case 'qris':
      return 'Pembayaran QRIS';
    case 'ewallet':
      return 'Transfer E-Wallet';
    case 'cash_receipt':
      return 'Struk Pembayaran Tunai / EDC';
    default:
      return 'Bukan Bukti Pembayaran';
  }
}
