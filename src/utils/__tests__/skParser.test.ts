import { describe, expect, it } from 'vitest';
import {
  classifyWorkspaceRole,
  detectKoorzonInfo,
  hasValidSkPersonName,
  isValidSkStructureEntry,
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

  it('ignores positions without valid names in uploaded SK and keeps only named structure', () => {
    expect(hasValidSkPersonName('Ahmad Fauzi')).toBe(true);
    expect(hasValidSkPersonName('-')).toBe(false);
    expect(hasValidSkPersonName('.......')).toBe(false);
    expect(hasValidSkPersonName('____')).toBe(false);
    expect(hasValidSkPersonName('(kosong)')).toBe(false);
    expect(hasValidSkPersonName('Tidak ada')).toBe(false);
    expect(hasValidSkPersonName('Belum diisi')).toBe(false);

    const skWithEmptyPositions = `
PENGURUS HARIAN
Ketua : Rekan Ahmad Fauzi
Wakil Ketua I : -
Wakil Ketua II : ............
Sekretaris : Rekanita Siti Aminah
Wakil Sekretaris : (kosong)
Bendahara : Belum ada

DEPARTEMEN DAKWAH
Koordinator : Tidak ada
Anggota :
1. ____
2. Rekan Budi Santoso
    `.trim();

    const parsed = parseSkText(skWithEmptyPositions, { banomHint: 'IPNU' });
    expect(parsed.entries.map((e) => `${e.jabatan}:${e.nama}`)).toEqual([
      'Ketua:Ahmad Fauzi',
      'Sekretaris:Siti Aminah',
      'Anggota:Budi Santoso',
    ]);
  });

  it('excludes non-structural SK diktum lines (Menimbang, Mengingat, Menetapkan, Ditetapkan, Tembusan) from parsed structure and roster checks', () => {
    expect(isValidSkStructureEntry('Menimbang', 'Bahwa demi kelancaran organisasi')).toBe(false);
    expect(isValidSkStructureEntry('Menetapkan', 'Surat Keputusan PC IPNU')).toBe(false);
    expect(isValidSkStructureEntry('Di tembuskan kepada', 'Ketua PCNU')).toBe(false);
    expect(isValidSkStructureEntry('Tembusan', 'Arsip')).toBe(false);
    expect(isValidSkStructureEntry('Ditetapkan di', 'Cirebon')).toBe(false);
    expect(isValidSkStructureEntry('Ketua', 'Ahmad Fauzi')).toBe(true);

    const fullTwoPageSk = `
SURAT KEPUTUSAN
PIMPINAN CABANG IPNU KABUPATEN CIREBON
Nomor : 055/PC/SK/7354/XXII/III/2026
Tentang : Pengesahan Susunan Pengurus PK IPNU MA Al-Azhar

Menimbang : Bahwa demi kelancaran dan ketertiban roda organisasi dipandang perlu mengesahkan kepengurusan.
Mengingat : 1. Peraturan Dasar dan Peraturan Rumah Tangga IPNU
Memperhatikan : Hasil Rapat Anggota Komisariat Tahun 2026
MEMUTUSKAN
Menetapkan : Keputusan PC IPNU tentang Susunan Pengurus Komisariat
Pertama : Mengesahkan susunan pengurus sebagaimana terlampir
Kedua : Keputusan ini berlaku sejak tanggal 15 Maret 2026 sampai 15 Maret 2027
Ditetapkan di : Cirebon
Pada tanggal : 15 Maret 2026
Ketua : Ketua PC Cirebon
Sekretaris : Sekretaris PC Cirebon
Tembusan :
1. Kepala MA Al-Azhar
Di tembuskan kepada : Arsip PC IPNU

LAMPIRAN SURAT KEPUTUSAN
SUSUNAN PENGURUS PK IPNU MA AL-AZHAR
PENGURUS HARIAN
Ketua : Rekan Fajar Ramadhan
Sekretaris : Rekan Bagus Pratama
Bendahara : Rekan Ilham Akbar

Ditetapkan di : Cirebon
Tembusan : Arsip
    `.trim();

    const result = parseSkText(fullTwoPageSk, { banomHint: 'IPNU' });
    expect(result.entries.map((e) => `${e.jabatan}:${e.nama}`)).toEqual([
      'Ketua:Fajar Ramadhan',
      'Sekretaris:Bagus Pratama',
      'Bendahara:Ilham Akbar',
    ]);
  });

  it('generates tailored Tupoksi per IPNU/IPPNU position and unit section', async () => {
    const { getDefaultTupoksiForRole, inferSectionTypeFromUnit } = await import('../skParser');

    expect(inferSectionTypeFromUnit('Komandan', 'Badan CBP')).toBe('BADAN');
    expect(inferSectionTypeFromUnit('Direktur', 'Lembaga Pers dan Penerbitan')).toBe('LEMBAGA');
    expect(inferSectionTypeFromUnit('Koordinator', 'Departemen Dakwah')).toBe('DEPARTEMEN');
    expect(inferSectionTypeFromUnit('Kepala Sekolah', 'Pelindung')).toBe('PELINDUNG_PEMBINA');

    const pelindungTupoksi = getDefaultTupoksiForRole('Kepala Madrasah', 'Pelindung');
    expect(pelindungTupoksi).toContain('perlindungan kelembagaan');
    expect(pelindungTupoksi).toContain('non-NIA');

    const wakilBendaharaTupoksi = getDefaultTupoksiForRole(
      'Wakil Bendahara',
      'Pengurus Harian',
      'PENGURUS_HARIAN'
    );
    expect(wakilBendaharaTupoksi).toContain('Membantu Bendahara');

    const cbpTupoksi = getDefaultTupoksiForRole('Komandan', 'Badan CBP', 'BADAN');
    expect(cbpTupoksi).toContain('komando operasional');

    const lembagaTupoksi = getDefaultTupoksiForRole(
      'Direktur',
      'Lembaga Pers dan Penerbitan (LPP)',
      'LEMBAGA'
    );
    expect(lembagaTupoksi).toContain('keahlian');
  });

  it('extracts accurate start and end dates when berlaku end date appears BEFORE Ditetapkan date (SP PK IPNU Akmala Sabila)', () => {
    const sampleSp = `
SURAT PENGESAHAN PC IPNU KABUPATEN CIREBON
Nomor : 049/PC/SP/XXII/7354/X/2026
Tentang
SUSUNAN PENGURUS PIMPINAN KOMISARIAT
IKATAN PELAJAR NAHDLATUL ULAMA SMAIT AKMALA SABILA
MASA KHIDMAT 2026-2027

Menetapkan :
1. Mengesahkan Susunan Pengurus PIMPINAN KOMISARIAT IPNU SMAIT AKMALA SABILA Masa Khidmat 2026-2027, sebagaimana terlampir;
2. Menugaskan kepada semua Pengurus untuk melaksanakan amanat organisasi;
3. Surat Pengesahan ini berlaku mulai tanggal ditetapkan sampai tanggal 05
November 2027 dan apabila terdapat kekeliruan dikemudian hari akan ditinjau kembali.

Ditetapkan di : Cirebon
Pada tanggal  : 25 Jumadil Awal 1448 H
                06 November 2026 M

LAMPIRAN SURAT PENGESAHAN PC IPNU KABUPATEN CIREBON
BADAN PENGURUS HARIAN
Ketua : Nur Muhammad
Sekretaris : Jalaludin
Bendahara : Ivan Sugistyan
    `.trim();

    const parsed = parseSkText(sampleSp, { banomHint: 'IPNU' });
    expect(parsed.metadata.banom).toBe('IPNU');
    expect(parsed.metadata.tingkatan).toBe('PK');
    expect(parsed.metadata.nomor_sk).toBe('049/PC/SP/XXII/7354/X/2026');
    expect(parsed.metadata.tgl_mulai_sk).toBe('2026-11-06');
    expect(parsed.metadata.tgl_berakhir_sk).toBe('2027-11-05');
    expect(parsed.metadata.hasExplicitEndDate).toBe(true);
  });

  it('falls back to MASA KHIDMAT years when full dates are absent in SP text', () => {
    const parsed = parseSkText(`
SURAT PENGESAHAN PC IPNU KABUPATEN CIREBON
PIMPINAN KOMISARIAT IPNU SMAIT AKMALA SABILA
MASA KHIDMAT 2026-2027
Ketua : Nur Muhammad
    `);
    expect(parsed.metadata.tgl_mulai_sk).toBe('2026-01-01');
    expect(parsed.metadata.tgl_berakhir_sk).toBe('2027-12-31');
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
