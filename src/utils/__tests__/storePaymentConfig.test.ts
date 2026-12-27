import { describe, expect, it } from 'vitest';
import {
  getSafeQrisImageUrl,
  hasCustomStorePaymentConfig,
  isSafeQrisImageUrl,
  resolveEffectivePaymentConfig,
  sanitizeStorePaymentConfig,
  summarizeStorePaymentBadges,
} from '../storePaymentConfig';
import type { MarketplacePaymentConfig } from '../../types/marketplacePayment';

const GLOBAL_CONFIG: MarketplacePaymentConfig = {
  qrisMerchantName: 'QRIS PC IPNU IPPNU',
  qrisPayload: '000201010211GLOBAL',
  bankAccounts: [
    { bank: 'BRI', accountNumber: '111122223333', accountName: 'Kas PC IPNU' },
  ],
  eWallets: [
    { provider: 'DANA', number: '081200000000', accountName: 'PC IPNU' },
  ],
  codEnabled: true,
  instructions: 'Transfer tepat ke rekening resmi PC.',
  updatedAt: '2026-12-27T00:00:00.000Z',
  updatedBy: 'admin-uid',
};

describe('storePaymentConfig helpers', () => {
  it('validates safe QRIS image URLs strictly', () => {
    expect(isSafeQrisImageUrl('https://res.cloudinary.com/demo/qris.png')).toBe(true);
    expect(isSafeQrisImageUrl('/api/media/qris-1')).toBe(true);
    expect(isSafeQrisImageUrl('/uploads/qris-1.jpg')).toBe(true);
    expect(isSafeQrisImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeQrisImageUrl('data:image/svg+xml;base64,abc')).toBe(false);
    expect(isSafeQrisImageUrl('http://insecure.example/qris.png')).toBe(false);
    expect(isSafeQrisImageUrl('/api/media/../secret')).toBe(false);
    expect(getSafeQrisImageUrl('http://bad')).toBe('');
  });

  it('sanitizes and filters incomplete bank/e-wallet entries and caps at 10', () => {
    const manyBanks = Array.from({ length: 12 }, (_, i) => ({
      bank: `BANK-${i}`,
      accountNumber: `1000${i}`,
      accountName: `Owner ${i}`,
    }));
    const cleaned = sanitizeStorePaymentConfig({
      qrisMerchantName: '  Warung PAC Palimanan  ',
      qrisImageUrl: 'javascript:alert(1)',
      bankAccounts: [
        { bank: 'BCA', accountNumber: '', accountName: 'No Number' },
        ...manyBanks,
      ],
      eWallets: [
        { provider: 'GoPay', number: '08123456789', accountName: 'Warung PAC' },
        { provider: '', number: '08999', accountName: 'Incomplete' },
      ],
    });
    expect(cleaned.qrisMerchantName).toBe('Warung PAC Palimanan');
    expect(cleaned.qrisImageUrl).toBeUndefined();
    expect(cleaned.bankAccounts).toHaveLength(10);
    expect(cleaned.bankAccounts[0].bank).toBe('BANK-0');
    expect(cleaned.eWallets).toHaveLength(1);
    expect(cleaned.eWallets[0].provider).toBe('GoPay');
  });

  it('falls back to global official config when a store has no custom payment channels', () => {
    expect(hasCustomStorePaymentConfig(undefined)).toBe(false);
    expect(hasCustomStorePaymentConfig({ bankAccounts: [], eWallets: [] })).toBe(false);

    const resolved = resolveEffectivePaymentConfig(
      { bankAccounts: [], eWallets: [] },
      GLOBAL_CONFIG,
      'Toko Baru'
    );
    expect(resolved.source).toBe('global');
    expect(resolved.label).toBe('Rekening Resmi Pimpinan (Pusat)');
    expect(resolved.qrisPayload).toBe('000201010211GLOBAL');
    expect(resolved.bankAccounts[0].bank).toBe('BRI');
    expect(resolved.eWallets[0].provider).toBe('DANA');
    expect(resolved.hasQris).toBe(true);
  });

  it('strictly uses store own payment config and does NOT silently mix global PC accounts into empty methods', () => {
    const resolved = resolveEffectivePaymentConfig(
      {
        qrisImageUrl: '/api/media/qris-toko-a',
        qrisMerchantName: 'Toko A Palimanan',
        bankAccounts: [{ bank: 'BSI', accountNumber: '777888999', accountName: 'Toko A' }],
        eWallets: [],
        instructions: 'Konfirmasi via WA setelah bayar.',
      },
      GLOBAL_CONFIG,
      'Toko A'
    );

    expect(resolved.source).toBe('store');
    expect(resolved.label).toBe('Pembayaran Langsung Toko: Toko A');
    expect(resolved.qrisImageUrl).toBe('/api/media/qris-toko-a');
    expect(resolved.qrisPayload).toBe('');
    expect(resolved.hasQris).toBe(true);
    expect(resolved.bankAccounts).toEqual([
      { bank: 'BSI', accountNumber: '777888999', accountName: 'Toko A' },
    ]);
    expect(resolved.eWallets).toEqual([]);
    expect(resolved.hasEWallet).toBe(false);
    expect(resolved.instructions).toBe('Konfirmasi via WA setelah bayar.');
  });

  it('summarizes configured payment badges clearly', () => {
    expect(
      summarizeStorePaymentBadges({
        qrisImageUrl: '/api/media/qris-1',
        bankAccounts: [
          { bank: 'BCA', accountNumber: '123', accountName: 'A' },
          { bank: 'BRI', accountNumber: '456', accountName: 'B' },
        ],
        eWallets: [{ provider: 'DANA', number: '0812', accountName: 'C' }],
      })
    ).toEqual(['QRIS', '2 Bank', '1 E-Wallet']);
  });
});
