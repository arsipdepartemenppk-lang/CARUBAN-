import type {
  BankAccountEntry,
  EWalletEntry,
  MarketplacePaymentConfig,
  StorePaymentConfig,
} from '../types/marketplacePayment';

const MAX_ACCOUNTS = 10;

/**
 * Allows only strict HTTPS URLs or same-origin uploaded media paths (/api/media/... or /uploads/...).
 * Rejects javascript:, data:, http://, path traversal, and markup characters.
 */
export function isSafeQrisImageUrl(raw?: string | null): boolean {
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

export function getSafeQrisImageUrl(raw?: string | null): string {
  const url = String(raw || '').trim();
  return isSafeQrisImageUrl(url) ? url : '';
}

/**
 * Sanitizes and clamps a store's own payment configuration to match Firestore rules
 * and firebase-blueprint.json bounds.
 */
export function sanitizeStorePaymentConfig(
  raw?: Partial<StorePaymentConfig> | null
): StorePaymentConfig {
  const qrisMerchantName = String(raw?.qrisMerchantName || '').trim().slice(0, 120);
  const qrisPayload = String(raw?.qrisPayload || '').trim().slice(0, 1500);
  const qrisImageUrl = getSafeQrisImageUrl(raw?.qrisImageUrl).slice(0, 1000);
  const instructions = String(raw?.instructions || '').trim().slice(0, 1500);

  const bankAccounts: BankAccountEntry[] = Array.isArray(raw?.bankAccounts)
    ? raw.bankAccounts
        .map((acc) => ({
          bank: String(acc?.bank || '').trim().slice(0, 60),
          accountNumber: String(acc?.accountNumber || '').trim().slice(0, 60),
          accountName: String(acc?.accountName || '').trim().slice(0, 100),
        }))
        .filter((acc) => Boolean(acc.bank && acc.accountNumber && acc.accountName))
        .slice(0, MAX_ACCOUNTS)
    : [];

  const eWallets: EWalletEntry[] = Array.isArray(raw?.eWallets)
    ? raw.eWallets
        .map((w) => ({
          provider: String(w?.provider || '').trim().slice(0, 60),
          number: String(w?.number || '').trim().slice(0, 60),
          accountName: String(w?.accountName || '').trim().slice(0, 100),
        }))
        .filter((w) => Boolean(w.provider && w.number && w.accountName))
        .slice(0, MAX_ACCOUNTS)
    : [];

  const out: StorePaymentConfig = {
    bankAccounts,
    eWallets,
  };
  if (qrisMerchantName) out.qrisMerchantName = qrisMerchantName;
  if (qrisPayload) out.qrisPayload = qrisPayload;
  if (qrisImageUrl) out.qrisImageUrl = qrisImageUrl;
  if (instructions) out.instructions = instructions;
  if (raw?.updatedAt && typeof raw.updatedAt === 'string') {
    out.updatedAt = raw.updatedAt.slice(0, 64);
  }
  return out;
}

/**
 * Returns true if the store has configured at least one of its own QRIS,
 * bank account, or e-wallet channels.
 */
export function hasCustomStorePaymentConfig(
  raw?: Partial<StorePaymentConfig> | null
): boolean {
  if (!raw) return false;
  const clean = sanitizeStorePaymentConfig(raw);
  return Boolean(
    clean.qrisPayload ||
      clean.qrisImageUrl ||
      clean.bankAccounts.length > 0 ||
      clean.eWallets.length > 0
  );
}

export interface ResolvedEffectivePaymentConfig {
  source: 'store' | 'global';
  label: string;
  qrisMerchantName: string;
  qrisPayload: string;
  qrisImageUrl: string;
  bankAccounts: BankAccountEntry[];
  eWallets: EWalletEntry[];
  instructions: string;
  codEnabled: boolean;
  hasQris: boolean;
  hasBank: boolean;
  hasEWallet: boolean;
}

/**
 * Resolves the effective payment details for checkout and invoice views.
 * - If the store defines ANY own payment channel (QRIS / bank / e-wallet),
 *   strictly uses the store's own payment config (never silently mixes global PC accounts
 *   into a method the store intentionally left empty).
 * - If the store has NOT configured any own payment channel yet, falls back to
 *   the global official config so existing stores continue working seamlessly.
 */
export function resolveEffectivePaymentConfig(
  storeConfig?: Partial<StorePaymentConfig> | null,
  globalConfig?: MarketplacePaymentConfig | null,
  storeName?: string
): ResolvedEffectivePaymentConfig {
  const cleanStore = sanitizeStorePaymentConfig(storeConfig);
  const useStoreOwn = hasCustomStorePaymentConfig(cleanStore);
  const codEnabled = globalConfig?.codEnabled !== false;

  if (useStoreOwn) {
    const cleanName = String(storeName || '').trim();
    return {
      source: 'store',
      label: cleanName ? `Pembayaran Langsung Toko: ${cleanName}` : 'Pembayaran Langsung Toko',
      qrisMerchantName:
        cleanStore.qrisMerchantName || (cleanName ? `QRIS ${cleanName}` : 'QRIS Toko'),
      qrisPayload: cleanStore.qrisPayload || '',
      qrisImageUrl: cleanStore.qrisImageUrl || '',
      bankAccounts: cleanStore.bankAccounts,
      eWallets: cleanStore.eWallets,
      instructions: cleanStore.instructions || globalConfig?.instructions || '',
      codEnabled,
      hasQris: Boolean(cleanStore.qrisPayload || cleanStore.qrisImageUrl),
      hasBank: cleanStore.bankAccounts.length > 0,
      hasEWallet: cleanStore.eWallets.length > 0,
    };
  }

  const globalBanks = Array.isArray(globalConfig?.bankAccounts) ? globalConfig.bankAccounts : [];
  const globalWallets = Array.isArray(globalConfig?.eWallets) ? globalConfig.eWallets : [];
  const globalQrisPayload = String(globalConfig?.qrisPayload || '').trim();

  return {
    source: 'global',
    label: 'Rekening Resmi Pimpinan (Pusat)',
    qrisMerchantName:
      String(globalConfig?.qrisMerchantName || '').trim() || 'QRIS Marketplace Pimpinan',
    qrisPayload: globalQrisPayload,
    qrisImageUrl: '',
    bankAccounts: globalBanks,
    eWallets: globalWallets,
    instructions: String(globalConfig?.instructions || '').trim(),
    codEnabled,
    hasQris: Boolean(globalQrisPayload),
    hasBank: globalBanks.length > 0,
    hasEWallet: globalWallets.length > 0,
  };
}

/**
 * Counts configured payment channel groups (QRIS, Bank, E-Wallet) on a store.
 */
export function summarizeStorePaymentBadges(raw?: Partial<StorePaymentConfig> | null): string[] {
  const clean = sanitizeStorePaymentConfig(raw);
  const labels: string[] = [];
  if (clean.qrisImageUrl || clean.qrisPayload) labels.push('QRIS');
  if (clean.bankAccounts.length > 0) labels.push(`${clean.bankAccounts.length} Bank`);
  if (clean.eWallets.length > 0) labels.push(`${clean.eWallets.length} E-Wallet`);
  return labels;
}
