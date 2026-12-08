import { describe, expect, it } from 'vitest';
import {
  classifyWorkspaceRole,
  detectKoorzonInfo,
  normalizeMemberName,
  parseSkText,
} from '../skParser';
import {
  getSkCountdownInfo,
  isWithinAccessWindow,
  toReadableDateString,
} from '../timestampUtils';

describe('skParser (AI-Free Browser SK Parser)', () => {
  it('strips Rekan / Rekanita salutations and trailing punctuation cleanly', () => {
    expect(normalizeMemberName('Rekan Ahmad Syifaudin')).toBe('Ahmad Syifaudin');
    expect(normalizeMemberName('Rekanita Siti Nurjanah, S.Pd.')).toBe('Siti Nurjanah, S.Pd');
    expect(normalizeMemberName('1. Rekan Budi Santoso')).toBe('Budi Santoso');
  });

  it('distinguishes Sekretaris in PENGURUS HARIAN (WAKIL_ADMIN) from Sekretaris in DEPARTEMEN/BADAN/LEMBAGA (BPH_BIDANG)', () => {
    expect(classifyWorkspaceRole('Sekretaris', 'PENGURUS_HARIAN')).toBe('WAKIL_ADMIN');
    expect(classifyWorkspaceRole('Sekretaris Umum', 'PENGURUS_HARIAN')).toBe('WAKIL_ADMIN');
    expect(classifyWorkspaceRole('Sekretaris', 'DEPARTEMEN')).toBe('BPH_BIDANG');
    expect(classifyWorkspaceRole('Sekretaris', 'BADAN')).toBe('BPH_BIDANG');
    expect(classifyWorkspaceRole('Sekretaris', 'LEMBAGA')).toBe('BPH_BIDANG');
    expect(classifyWorkspaceRole('Ketua', 'PENGURUS_HARIAN')).toBe('VALIDATOR_KETUA');
    expect(classifyWorkspaceRole('Bendahara', 'PENGURUS_HARIAN')).toBe('BENDAHARA');
    expect(classifyWorkspaceRole('Wakil Ketua I', 'PENGURUS_HARIAN')).toBe('BPH_BIDANG');
  });

  it('parses full multi-section SK text, performs NIA auto-lookup, detects Koorzon & covered_kecamatan, and assigns Tupoksi', () => {
    const sampleSk = `
LAMPIRAN SURAT KEPUTUSAN
PIMPINAN CABANG IPNU KABUPATEN CIREBON
Nomor : 042/PC/SK/XX/7354/I/2025
Masa Khidmat 10 Januari 2025 sampai 10 Januari 2027

PENGURUS HARIAN
Ketua : Rekan Ahmad Syifaudin
Wakil Ketua I : Rekan M. Faiz Abdillah
Sekretaris : Rekan Rizky Pratama
Wakil Sekretaris I : Rekan Dani Kurniawan
Bendahara : Rekan Hendra Wijaya

DEPARTEMEN ORGANISASI DAN KADERISASI
Koordinator : Rekan Dedi Setiawan
Sekretaris : Rekan Ilham Maulana
Anggota :
1. Rekan Arif Rahman
2. Rekan Dimas Putra

BADAN KOORDINATOR ZONA
Koordinator Zona 1 : Rekan Faiz Koorzon

LEMBAGA PERS DAN PENERBITAN
Ketua : Rekan Farhan Hakim
Sekretaris : Rekan Naufal Aziz
    `.trim();

    const decryptedMembers = [
      {
        id: 'mem-1',
        namaLengkap: 'Ahmad Syifaudin',
        nomorIndukAnggota: '3209.01.2024.0001',
        userId: 'uid-ahmad',
      },
      {
        id: 'mem-2',
        namaLengkap: 'Rizky Pratama',
        nomorIndukAnggota: '3209.01.2024.0002',
        userId: 'uid-rizky',
      },
      {
        id: 'mem-3',
        namaLengkap: 'Ilham Maulana',
        nomorIndukAnggota: '3209.01.2024.0009',
      },
    ];

    const result = parseSkText(sampleSk, {
      banomHint: 'IPNU',
      decryptedMembers,
    });

    expect(result.metadata.banom).toBe('IPNU');
    expect(result.metadata.tingkatan).toBe('PC');
    expect(result.metadata.tgl_mulai_sk).toBe('2025-01-10');
    expect(result.metadata.tgl_berakhir_sk).toBe('2027-01-10');

    const ketua = result.entries.find((e) => e.nama === 'Ahmad Syifaudin');
    expect(ketua?.role_workspace).toBe('VALIDATOR_KETUA');
    expect(ketua?.nia).toBe('3209.01.2024.0001');
    expect(ketua?.member_id).toBe('mem-1');
    expect(ketua?.uid).toBe('uid-ahmad');

    const sekUmum = result.entries.find((e) => e.nama === 'Rizky Pratama');
    expect(sekUmum?.role_workspace).toBe('WAKIL_ADMIN');
    expect(sekUmum?.unit_bidang).toBe('Pengurus Harian');
    expect(sekUmum?.nia).toBe('3209.01.2024.0002');

    const sekDept = result.entries.find((e) => e.nama === 'Ilham Maulana');
    expect(sekDept?.role_workspace).toBe('BPH_BIDANG');
    expect(sekDept?.unit_bidang).toBe('DEPARTEMEN ORGANISASI DAN KADERISASI');
    expect(sekDept?.nia).toBe('3209.01.2024.0009');

    const sekLembaga = result.entries.find((e) => e.nama === 'Naufal Aziz');
    expect(sekLembaga?.role_workspace).toBe('BPH_BIDANG');
    expect(sekLembaga?.section_type).toBe('LEMBAGA');

    const bendahara = result.entries.find((e) => e.nama === 'Hendra Wijaya');
    expect(bendahara?.role_workspace).toBe('BENDAHARA');

    const anggota1 = result.entries.find((e) => e.nama === 'Arif Rahman');
    expect(anggota1?.jabatan).toBe('Anggota');
    expect(anggota1?.role_workspace).toBe('BPH_BIDANG');

    const koorzon = result.entries.find((e) => e.nama === 'Faiz Koorzon');
    expect(koorzon?.is_koorzon).toBe(true);
    expect(koorzon?.assigned_zona).toBe('Zona 1');
    expect(koorzon?.covered_kecamatan).toContain('Weru');
    expect(koorzon?.tupoksi).toContain('visitasi roadshow');
  });

  it('detects IPPNU zones accurately for Koorzon', () => {
    const info = detectKoorzonInfo('Koordinator Zona 4', 'Badan Koorzon', 'IPPNU');
    expect(info.is_koorzon).toBe(true);
    expect(info.assigned_zona).toBe('Zona 4');
    expect(info.covered_kecamatan).toContain('Sumber');
  });
});

describe('timestampUtils (Timestamp safety & Access Window)', () => {
  it('safely formats Firestore Timestamp-like objects and avoids object leaks', () => {
    const fakeTimestamp = { seconds: 1735689600, nanoseconds: 0, toDate: () => new Date('2025-01-01T00:00:00Z') };
    const text = toReadableDateString(fakeTimestamp);
    expect(typeof text).toBe('string');
    expect(text).not.toBe('-');
  });

  it('enforces Wakil Admin time-bound access window accurately', () => {
    const now = new Date('2026-06-15T10:00:00Z');
    expect(isWithinAccessWindow('2026-06-01', '2026-06-30', now)).toBe(true);
    expect(isWithinAccessWindow('2026-07-01', '2026-07-30', now)).toBe(false);
    expect(isWithinAccessWindow('2026-05-01', '2026-06-01', now)).toBe(false);
  });

  it('calculates SK expiry countdown accurately', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    expect(getSkCountdownInfo('2026-05-01', now).status).toBe('expired');
    expect(getSkCountdownInfo('2026-06-20', now).status).toBe('expiring_soon');
    expect(getSkCountdownInfo('2027-06-01', now).status).toBe('active');
  });
});
