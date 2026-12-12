import { describe, it, expect } from 'vitest';
import {
  normalizeEmail,
  computeEmailHash,
  encryptMemberRecord,
  decryptMemberRecord,
} from '../memberUserSync';
import { generateAutomaticNIA, resolveMemberDualNia } from '../niaGenerator';

describe('Individual User <-> Member Sync Helpers', () => {
  it('normalizes emails and computes deterministic SHA-256 hashes', () => {
    expect(normalizeEmail('  Kader.IPNU@Example.COM ')).toBe('kader.ipnu@example.com');
    const h1 = computeEmailHash('Kader.IPNU@Example.COM');
    const h2 = computeEmailHash('  kader.ipnu@example.com  ');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(computeEmailHash('')).toBe('');
    expect(computeEmailHash('invalid-email')).toBe('');
  });

  it('encrypts PII fields with emailHash while keeping Dual-NIA searchable', () => {
    const autoNia = generateAutomaticNIA({
      statusPimpinan: 'PK',
      existingNias: ['10.20.03.26.0001'],
      year: 2026,
    });
    expect(autoNia).toBe('10.20.03.26.0002');

    const raw = {
      namaLengkap: 'Ahmad Syifaudin',
      nomorIndukAnggota: autoNia,
      niaCabang: autoNia,
      niaPusat: '10.20.00.009911',
      noHp: '081234567890',
      email: 'Kader@PCIPNUCirebon.id',
      namaSekolah: 'PC IPNU Kab. Cirebon',
      alamatSekolah: 'Jl. Tuparev No. 10',
      alamatLengkap: 'Kec. Sumber, Kab. Cirebon',
      tempatKaderisasi: 'PP Kempek Cirebon',
      tanggalLahir: '2004-05-10',
      statusPimpinan: 'PC',
      organisasi: 'IPNU',
    };

    const encrypted = encryptMemberRecord(raw);
    expect(encrypted._isEncrypted).toBe(true);
    expect(encrypted.emailHash).toBe(computeEmailHash('kader@pcipnucirebon.id'));
    expect(encrypted.nomorIndukAnggota).toBe(autoNia);
    expect(encrypted.niaCabang).toBe(autoNia);
    expect(encrypted.niaPusat).toBe('10.20.00.009911');
    expect(encrypted.namaLengkap).not.toBe(raw.namaLengkap);
    expect(encrypted.email).not.toBe(raw.email);

    const decrypted = decryptMemberRecord(encrypted, 'member_doc_1');
    expect(decrypted).not.toBeNull();
    expect(decrypted?.id).toBe('member_doc_1');
    expect(decrypted?.namaLengkap).toBe(raw.namaLengkap);
    expect(decrypted?.niaCabang).toBe(autoNia);
    expect(decrypted?.niaPusat).toBe('10.20.00.009911');
    expect(decrypted?.noHp).toBe(raw.noHp);
    expect(decrypted?.email).toBe(raw.email);
    expect(decrypted?.alamatLengkap).toBe(raw.alamatLengkap);
    expect(decrypted?.tempatKaderisasi).toBe(raw.tempatKaderisasi);
    expect(decrypted?.tanggalLahir).toBe(raw.tanggalLahir);
  });

  it('resolves Dual-NIA cleanly for Caruban Core auto-NIA, PP-only, and legacy records', () => {
    expect(
      resolveMemberDualNia({
        nomorIndukAnggota: '10.20.03.26.0042',
        niaCabang: '10.20.03.26.0042',
        niaPusat: '10.20.00.000123',
      })
    ).toEqual({
      niaCabang: '10.20.03.26.0042',
      niaPusat: '10.20.00.000123',
      primaryNia: '10.20.03.26.0042',
    });

    expect(
      resolveMemberDualNia({
        nomorIndukAnggota: '10.20.00.000123',
        niaCabang: '',
        niaPusat: '10.20.00.000123',
      })
    ).toEqual({
      niaCabang: '',
      niaPusat: '10.20.00.000123',
      primaryNia: '10.20.00.000123',
    });

    expect(
      resolveMemberDualNia({
        nomorIndukAnggota: '10.20.02.25.0010',
      })
    ).toEqual({
      niaCabang: '10.20.02.25.0010',
      niaPusat: '',
      primaryNia: '10.20.02.25.0010',
    });
  });
});

