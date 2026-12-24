import { describe, expect, it } from 'vitest';
import { parseSkTextToRecord } from '../skDocumentParser';
import {
  filterValidPkStrukturItems,
  flatStrukturToGrouped,
  groupedStrukturToFlat,
  sanitizeGroupedStruktur,
} from '../masterPkUtils';

describe('Master PK konsideran filtering (e.g. PK SMA IT Akmala Sabila)', () => {
  it('excludes konsideran and closing clauses while keeping real organizational structure on SP + Lampiran parse', () => {
    const plainText = `
SURAT PENGESAHAN
Nomor : 108/PC/SP/XXII/7354/IX/2025
Tentang : Pengesahan Susunan Pengurus Pimpinan Komisariat IPNU SMA IT Akmala Sabila
Menimbang : a. bahwa untuk kelancaran roda organisasi dipandang perlu mengesahkan kepengurusan PK IPNU SMA IT Akmala Sabila;
Mengingat : 1. Peraturan Dasar dan Peraturan Rumah Tangga (PD/PRT) IPNU;
Memperhatikan : Hasil Rapat Anggota PK IPNU SMA IT Akmala Sabila Tanggal 12 September 2025;
MEMUTUSKAN
Menetapkan : Kesatu Mengesahkan Susunan Pengurus Pimpinan Komisariat IPNU SMA IT Akmala Sabila Masa Khidmat 2025-2026 sebagaimana terlampir;
Mengetahui : Kepala SMA IT Akmala Sabila
Ditetapkan di : Cirebon
Pada tanggal : 18 September 2025
Tembusan : 1. Ketua PC IPNU Kabupaten Cirebon

LAMPIRAN SURAT PENGESAHAN
SUSUNAN PENGURUS
PIMPINAN KOMISARIAT IPNU SMA IT AKMALA SABILA
MASA KHIDMAT 2025-2026
Pelindung : Kepala SMA IT Akmala Sabila
Dewan Pembina : Ust. Ahmad Syaifudin
BADAN PENGURUS HARIAN
Ketua : Muhammad Faiz Alamsyah
Wakil Ketua : Rifqi Ramadhan
Sekretaris : Aditya Nugroho
Bendahara : Hasan Basri
DEPARTEMEN-DEPARTEMEN
Departemen Kaderisasi
Koordinator : Fajar Maulana
Anggota : Yusuf Hidayat
LEMBAGA-LEMBAGA
Lembaga Pers dan Penerbitan
Direktur : Zaki Mubarak
Mengetahui : Pembina OSIS SMA IT Akmala Sabila
Tembusan : PAC IPNU Kec. Talun
    `.trim();

    const record = parseSkTextToRecord(
      {
        plainText,
        lampiranRows: [
          { cells: [['Menimbang'], ['a. bahwa untuk kelancaran roda organisasi']] },
          { cells: [['Mengingat'], ['1. PD/PRT IPNU']] },
          { cells: [['Mengetahui'], ['Kepala Sekolah']] },
        ],
        lampiranTailLines: plainText.split('\n'),
      },
      {
        driveFileId: 'drive-akmala-1',
        driveFileName: 'SP PK IPNU SMA IT Akmala Sabila 2025-2026.pdf',
        driveFileUrl: 'https://drive.google.com/file/d/drive-akmala-1/view',
      }
    );

    expect(record).not.toBeNull();
    const flat = record!.strukturKepengurusan;
    const jabatans = flat.map((item) => item.jabatan.toLowerCase());
    const names = flat.map((item) => item.nama.toLowerCase());

    expect(jabatans.some((j) => /menimbang|mengingat|memperhatikan|memutuskan|menetapkan|mengetahui|tembusan|ditetapkan|tentang/.test(j))).toBe(false);
    expect(names.some((n) => /bahwa|pd\/prt|hasil rapat|apabila terdapat/.test(n))).toBe(false);

    expect(flat.some((item) => item.jabatan === 'Ketua' && item.nama === 'Muhammad Faiz Alamsyah')).toBe(true);
    expect(flat.some((item) => item.jabatan === 'Sekretaris' && item.nama === 'Aditya Nugroho')).toBe(true);
    expect(flat.some((item) => item.jabatan === 'Bendahara' && item.nama === 'Hasan Basri')).toBe(true);
    expect(flat.some((item) => /kaderisasi/i.test(item.jabatan) && item.nama === 'Fajar Maulana')).toBe(true);
  });

  it('strips pre-existing konsideran rows from saved Firestore struktur and grouped struktur', () => {
    const dirtyFlat = [
      { jabatan: 'Menimbang', nama: 'a. bahwa demi kelancaran organisasi perlu dibentuk pengurus', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Mengingat', nama: 'Peraturan Organisasi IPNU Nomor 01 Tahun 2024', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Memperhatikan', nama: 'Berita Acara Rapat Anggota', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Mengetahui', nama: 'Kepala SMA IT Akmala Sabila', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Tembusan', nama: 'PAC IPNU Talun', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Pelindung', nama: 'Kepala Madrasah', kategori: 'Pelindung & Pembina' as const },
      { jabatan: 'Dewan Pembina', nama: 'Ust. Ahmad Syaifudin', kategori: 'Pelindung & Pembina' as const },
      { jabatan: 'Ketua', nama: 'Muhammad Faiz Alamsyah', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Sekretaris', nama: 'Aditya Nugroho', kategori: 'Badan Pengurus Harian' as const },
      { jabatan: 'Departemen Kaderisasi (Koordinator)', nama: 'Fajar Maulana', kategori: 'Departemen' as const },
      { jabatan: 'Lembaga Pers (Direktur)', nama: 'Zaki Mubarak', kategori: 'Lembaga' as const },
    ];

    const filteredFlat = filterValidPkStrukturItems(dirtyFlat);
    expect(filteredFlat).toHaveLength(6);
    expect(filteredFlat.map((x) => x.jabatan)).toEqual([
      'Pelindung',
      'Dewan Pembina',
      'Ketua',
      'Sekretaris',
      'Departemen Kaderisasi (Koordinator)',
      'Lembaga Pers (Direktur)',
    ]);

    const grouped = flatStrukturToGrouped(dirtyFlat);
    expect(grouped.bph).toEqual([
      { jabatan: 'Ketua', nama: 'Muhammad Faiz Alamsyah' },
      { jabatan: 'Sekretaris', nama: 'Aditya Nugroho' },
    ]);

    const sanitizedGrouped = sanitizeGroupedStruktur({
      pelindung: ['Kepala SMA IT Akmala Sabila', 'Mengetahui: Kepala Sekolah'],
      dewanPembina: ['Ust. Ahmad Syaifudin', 'bahwa pembina ditetapkan oleh rapat'],
      bph: [
        { jabatan: 'Menimbang', nama: 'bahwa untuk kelancaran program kerja' },
        { jabatan: 'Ketua', nama: 'Muhammad Faiz Alamsyah' },
      ],
      departemen: [
        { namaDepartemen: 'Departemen Dakwah', koordinator: 'Mengetahui: Yth Ketua', anggota: ['Nabil Hakim'] },
      ],
      lembaga: [
        {
          namaLembaga: 'Lembaga CBP',
          anggota: [
            { jabatan: 'Tembusan', nama: 'PC IPNU' },
            { jabatan: 'Komandan', nama: 'Bagas Prakoso' },
          ],
        },
      ],
    });

    expect(sanitizedGrouped.pelindung).toEqual(['Kepala SMA IT Akmala Sabila']);
    expect(sanitizedGrouped.dewanPembina).toEqual(['Ust. Ahmad Syaifudin']);
    expect(sanitizedGrouped.bph).toEqual([{ jabatan: 'Ketua', nama: 'Muhammad Faiz Alamsyah' }]);
    expect(sanitizedGrouped.departemen).toEqual([
      { namaDepartemen: 'Departemen Dakwah', anggota: ['Nabil Hakim'] },
    ]);
    expect(sanitizedGrouped.lembaga).toEqual([
      { namaLembaga: 'Lembaga CBP', anggota: [{ jabatan: 'Komandan', nama: 'Bagas Prakoso' }] },
    ]);
    expect(groupedStrukturToFlat(sanitizedGrouped)).toHaveLength(5);
  });
});
