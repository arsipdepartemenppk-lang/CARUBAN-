export interface ParsedQrisResult {
  raw: string;
  kind: 'emv_qris' | 'payment_url' | 'marketplace_link' | 'unknown';
  isValid: boolean;
  title: string;
  summary: string;
  merchantName?: string;
  merchantCity?: string;
  amountRp?: number;
  currencyCode?: string;
  pointOfInitiation?: 'static' | 'dynamic' | string;
  acquirerDomain?: string;
  crcValid?: boolean;
  paymentUrl?: string;
  storeSlug?: string;
  errorReason?: string;
}

function parseEmvTlv(payload: string): Map<string, string> {
  const map = new Map<string, string>();
  let idx = 0;
  while (idx + 4 <= payload.length) {
    const tag = payload.slice(idx, idx + 2);
    const lenStr = payload.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      break;
    }
    const len = parseInt(lenStr, 10);
    const startVal = idx + 4;
    if (startVal + len > payload.length) {
      break;
    }
    const val = payload.slice(startVal, startVal + len);
    map.set(tag, val);
    idx = startVal + len;
  }
  return map;
}

/**
 * Standard EMVCo CRC-16/CCITT-FALSE checksum verification used in QRIS payloads.
 */
export function computeEmvCrc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function extractAcquirerDomain(tlv: Map<string, string>): string | undefined {
  for (let tagNum = 26; tagNum <= 51; tagNum++) {
    const tag = String(tagNum).padStart(2, '0');
    const nestedRaw = tlv.get(tag);
    if (!nestedRaw) continue;
    const nested = parseEmvTlv(nestedRaw);
    const aid = nested.get('00');
    if (aid) return aid;
  }
  return undefined;
}

export function parseQrisPayload(rawInput: string): ParsedQrisResult {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return {
      raw: '',
      kind: 'unknown',
      isValid: false,
      title: 'QR Kosong',
      summary: 'Tidak ada data QR yang terbaca.',
      errorReason: 'Payload QR kosong.',
    };
  }

  // 1. Check EMVCo QRIS standard (starts with Payload Format Indicator 000201)
  if (raw.startsWith('000201')) {
    const tlv = parseEmvTlv(raw);
    const formatIndicator = tlv.get('00');
    const merchantName = tlv.get('59')?.trim() || undefined;
    const merchantCity = tlv.get('60')?.trim() || undefined;
    const currencyCode = tlv.get('53')?.trim() || undefined;
    const rawAmount = tlv.get('54')?.trim();
    const parsedAmount =
      rawAmount && /^\d+(\.\d+)?$/.test(rawAmount) ? Math.round(Number(rawAmount)) : undefined;
    const initCode = tlv.get('01');
    const pointOfInitiation =
      initCode === '11' ? 'static' : initCode === '12' ? 'dynamic' : initCode;
    const acquirerDomain = extractAcquirerDomain(tlv);

    let crcValid: boolean | undefined;
    const crcTagIdx = raw.lastIndexOf('6304');
    if (crcTagIdx !== -1 && crcTagIdx + 8 === raw.length) {
      const providedCrc = raw.slice(crcTagIdx + 4).toUpperCase();
      const expectedCrc = computeEmvCrc16(raw.slice(0, crcTagIdx + 4));
      crcValid = providedCrc === expectedCrc;
    }

    const looksLikeIndonesianQris =
      formatIndicator === '01' &&
      (Boolean(merchantName) || Boolean(acquirerDomain) || currencyCode === '360' || tlv.get('58') === 'ID');

    if (looksLikeIndonesianQris && crcValid !== false) {
      const amountLabel =
        typeof parsedAmount === 'number' && parsedAmount > 0
          ? `Nominal: Rp ${parsedAmount.toLocaleString('id-ID')}`
          : 'QRIS Statis (isi nominal sesuai tagihan)';
      return {
        raw,
        kind: 'emv_qris',
        isValid: true,
        title: merchantName || 'Merchant QRIS Terdeteksi',
        summary: `${merchantCity ? `${merchantCity} · ` : ''}${amountLabel}`,
        merchantName,
        merchantCity,
        amountRp: parsedAmount,
        currencyCode,
        pointOfInitiation,
        acquirerDomain,
        crcValid,
      };
    }

    if (crcValid === false) {
      return {
        raw,
        kind: 'emv_qris',
        isValid: false,
        title: 'Checksum QRIS Tidak Valid',
        summary: 'Kode QRIS rusak atau telah dimodifikasi (CRC tidak cocok).',
        merchantName,
        merchantCity,
        amountRp: parsedAmount,
        crcValid: false,
        errorReason: 'Validasi CRC-16 QRIS gagal.',
      };
    }
  }

  // 2. Check HTTPS payment / marketplace URL
  try {
    const parsedUrl = new URL(raw);
    if (parsedUrl.protocol === 'https:') {
      const tokoParam =
        parsedUrl.searchParams.get('toko') || parsedUrl.searchParams.get('store') || '';
      if (tokoParam || parsedUrl.pathname.includes('/marketplace')) {
        return {
          raw,
          kind: 'marketplace_link',
          isValid: true,
          title: tokoParam ? `Tautan Toko: ${tokoParam}` : 'Tautan Marketplace Pimpinan',
          summary: 'QR mengarah ke halaman katalog atau checkout toko resmi.',
          paymentUrl: raw,
          storeSlug: tokoParam || undefined,
        };
      }
      return {
        raw,
        kind: 'payment_url',
        isValid: true,
        title: `Tautan Pembayaran (${parsedUrl.hostname})`,
        summary: 'QR berisi tautan HTTPS pembayaran. Buka di tab baru untuk menyelesaikan transaksi.',
        paymentUrl: raw,
      };
    }
  } catch {
    // Not a URL
  }

  return {
    raw,
    kind: 'unknown',
    isValid: false,
    title: 'Bukan Kode QRIS / Pembayaran Valid',
    summary: 'QR terbaca bukan standar QRIS EMVCo ataupun tautan pembayaran HTTPS.',
    errorReason: 'Format QR tidak dikenali sebagai QRIS pembayaran.',
  };
}
