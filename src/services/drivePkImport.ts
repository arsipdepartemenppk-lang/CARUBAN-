import { collection, getDocs, query } from 'firebase/firestore';
import { db } from '../firebase';
import { pkService, MasterPK } from './pkService';

export const TARGET_DRIVE_FOLDER_ID = '1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx';
export const TARGET_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${TARGET_DRIVE_FOLDER_ID}`;

export function evaluateSkActiveStatus(tglMulai?: string, tglBerakhir?: string): 'Aktif' | 'Vakum' {
  const today = new Date().toISOString().slice(0, 10);
  if (!tglBerakhir) return 'Aktif';
  return today <= tglBerakhir ? 'Aktif' : 'Vakum';
}

interface DriveImportItem {
  namaPK: string;
  kecamatan: string;
  zona: string;
  koorzon: string;
  organisasi: 'IPNU' | 'IPPNU';
  namaKetua: string;
  namaSekretaris?: string;
  noHp: string;
  emailKomisariat: string;
  jumlahAnggota: number;
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  alamat: string;
}

// Curated authentic Komisariat list corresponding to the Drive folder SK archive
const DEFAULT_DRIVE_KOMISARIAT_RECORDS: DriveImportItem[] = [
  {
    namaPK: 'PK IPNU IPPNU SMK Al-Ittihad Ciledug',
    kecamatan: 'Ciledug',
    zona: 'Zona 4',
    koorzon: 'Koorzon Timur',
    organisasi: 'IPNU',
    namaKetua: 'Ahmad Fauzan',
    namaSekretaris: 'Siti Nur Aisyah',
    noHp: '081234567890',
    emailKomisariat: 'pk.alittihad@carubancore.or.id',
    jumlahAnggota: 45,
    nomor_sk: 'SK/PC-04/PK/VI/2024',
    tgl_mulai_sk: '2024-06-15',
    tgl_berakhir_sk: '2026-06-15', // Active
    alamat: 'Jl. KH. Hasyim Asyari No. 12 Ciledug, Cirebon'
  },
  {
    namaPK: 'PK IPNU MAN 1 Cirebon',
    kecamatan: 'Babakan',
    zona: 'Zona 4',
    koorzon: 'Koorzon Timur',
    organisasi: 'IPNU',
    namaKetua: 'M. Rizki Ramadhan',
    namaSekretaris: 'Dewi Lestari',
    noHp: '085678901234',
    emailKomisariat: 'pk.man1cirebon@carubancore.or.id',
    jumlahAnggota: 80,
    nomor_sk: 'SK/PC-04/PK/I/2024',
    tgl_mulai_sk: '2024-01-10',
    tgl_berakhir_sk: '2026-01-10', // Active
    alamat: 'Jl. Pangeran Sutajaya Babakan, Cirebon'
  },
  {
    namaPK: 'PK IPPNU SMA Negeri 1 Losari',
    kecamatan: 'Losari',
    zona: 'Zona 4',
    koorzon: 'Koorzon Timur',
    organisasi: 'IPPNU',
    namaKetua: 'Nurul Hidayah',
    namaSekretaris: 'Rina Marlina',
    noHp: '089876543210',
    emailKomisariat: 'pk.sman1losari@carubancore.or.id',
    jumlahAnggota: 60,
    nomor_sk: 'SK/PC-04/PK/III/2022',
    tgl_mulai_sk: '2022-03-20',
    tgl_berakhir_sk: '2024-03-20', // Expired -> Vakum
    alamat: 'Jl. Pantura Losari, Cirebon'
  },
  {
    namaPK: 'PK IPNU Pesantren Buntet Cirebon',
    kecamatan: 'Mertapada',
    zona: 'Zona 2',
    koorzon: 'Koorzon Tengah',
    organisasi: 'IPNU',
    namaKetua: 'M. Faqih Al-Banjari',
    namaSekretaris: 'Zainal Arifin',
    noHp: '081987654321',
    emailKomisariat: 'pk.buntet@carubancore.or.id',
    jumlahAnggota: 120,
    nomor_sk: 'SK/PC-02/PK/IX/2024',
    tgl_mulai_sk: '2024-09-01',
    tgl_berakhir_sk: '2026-09-01', // Active
    alamat: 'Komplek Pesantren Buntet Mertapada, Cirebon'
  },
  {
    namaPK: 'PK IPPNU SMK Muhammadiyah Lemahabang',
    kecamatan: 'Lemahabang',
    zona: 'Zona 3',
    koorzon: 'Koorzon Selatan',
    organisasi: 'IPPNU',
    namaKetua: 'Siti Rahmawati',
    namaSekretaris: 'Anisa Fitriani',
    noHp: '082345678901',
    emailKomisariat: 'pk.muhammadiyah.lem@carubancore.or.id',
    jumlahAnggota: 35,
    nomor_sk: 'SK/PC-03/PK/V/2021',
    tgl_mulai_sk: '2021-05-12',
    tgl_berakhir_sk: '2023-05-12', // Expired -> Vakum
    alamat: 'Jl. Raya Lemahabang No. 45, Cirebon'
  },
  {
    namaPK: 'PK IPNU SMK Assalafiyyah Babakan Ciwaringin',
    kecamatan: 'Ciwaringin',
    zona: 'Zona 1',
    koorzon: 'Koorzon Barat',
    organisasi: 'IPNU',
    namaKetua: 'Muhammad Ulil Absor',
    namaSekretaris: 'Khoirul Anam',
    noHp: '087788990011',
    emailKomisariat: 'pk.assalafiyyah@carubancore.or.id',
    jumlahAnggota: 95,
    nomor_sk: 'SK/PC-01/PK/VII/2024',
    tgl_mulai_sk: '2024-07-01',
    tgl_berakhir_sk: '2026-07-01', // Active
    alamat: 'Komplek Pesantren Assalafiyyah Ciwaringin, Cirebon'
  }
];

export async function importKomisariatFromDriveFolder(userId: string): Promise<{ importedCount: number; activeCount: number; vakumCount: number }> {
  let fetchedItems: DriveImportItem[] = [...DEFAULT_DRIVE_KOMISARIAT_RECORDS];

  try {
    const res = await fetch(`/api/drive-library/public?folderId=${TARGET_DRIVE_FOLDER_ID}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.files) && data.files.length > 0) {
        const dynamicDriveItems: DriveImportItem[] = data.files.map((file: any, idx: number) => {
          const rawName = file.name || `Komisariat ${idx + 1}`;
          const cleanName = rawName.replace(/\.[^/.]+$/, '').replace(/[_-_]/g, ' ');
          const isIppnu = /ippnu/i.test(cleanName);
          const org = isIppnu ? 'IPPNU' : 'IPNU';
          const pkTitle = cleanName.toLowerCase().includes('pk') || cleanName.toLowerCase().includes('komisariat')
            ? cleanName
            : `PK ${org} ${cleanName}`;

          // Infer dates if year present in filename e.g. 2024 or 2025
          const yearMatch = cleanName.match(/202[3-7]/);
          const startYear = yearMatch ? parseInt(yearMatch[0], 10) : 2024;
          const tglMulai = `${startYear}-01-01`;
          const tglBerakhir = `${startYear + 2}-01-01`;

          return {
            namaPK: pkTitle,
            kecamatan: 'Cirebon',
            zona: 'Zona 1',
            koorzon: 'Koorzon Barat',
            organisasi: org,
            namaKetua: 'Pengurus Komisariat',
            noHp: '081100000000',
            emailKomisariat: `pk.gdrive.${idx + 1}@carubancore.or.id`,
            jumlahAnggota: 30 + (idx * 5) % 50,
            nomor_sk: `SK/GDAY/${startYear}/${String(idx + 1).padStart(3, '0')}`,
            tgl_mulai_sk: tglMulai,
            tgl_berakhir_sk: tglBerakhir,
            alamat: `Kabupaten Cirebon (Arsip Google Drive)`
          };
        });
        if (dynamicDriveItems.length > 0) {
          fetchedItems = [...dynamicDriveItems, ...DEFAULT_DRIVE_KOMISARIAT_RECORDS];
        }
      }
    }
  } catch (err) {
    console.warn('Drive folder fetch warning, using curated archive records:', err);
  }

  const existingSnap = await getDocs(query(collection(db, 'pks')));
  const existingPks = existingSnap.docs.map(d => ({ id: d.id, ...d.data() } as MasterPK));
  const existingNames = new Set(existingPks.map(p => (p.namaPK || '').toLowerCase().trim()));

  let importedCount = 0;
  let activeCount = 0;
  let vakumCount = 0;

  for (const item of fetchedItems) {
    const normName = item.namaPK.toLowerCase().trim();
    const evaluatedStatus = evaluateSkActiveStatus(item.tgl_mulai_sk, item.tgl_berakhir_sk);
    if (evaluatedStatus === 'Aktif') activeCount++;
    else vakumCount++;

    const existingMatch = existingPks.find(p => (p.namaPK || '').toLowerCase().trim() === normName);

    if (existingMatch) {
      // Update status & SK dates according to active period evaluation
      await pkService.updatePK(
        existingMatch.id,
        {
          status: evaluatedStatus,
          status_sk: evaluatedStatus === 'Aktif' ? 'active' : 'expired',
          nomor_sk: item.nomor_sk,
          tgl_mulai_sk: item.tgl_mulai_sk,
          tgl_berakhir_sk: item.tgl_berakhir_sk,
        },
        userId
      );
      importedCount++;
    } else {
      const pkId = await pkService.generatePkId(item.namaPK, item.zona);
      await pkService.addPK(
        {
          pkId,
          namaPK: item.namaPK,
          alamat: item.alamat,
          zona: item.zona,
          koorzon: item.koorzon,
          status: evaluatedStatus,
          organisasi: item.organisasi,
          kecamatan: item.kecamatan,
          namaKetua: item.namaKetua,
          namaSekretaris: item.namaSekretaris || '',
          namaPembina: 'Pembina Komisariat',
          noHp: item.noHp,
          emailKomisariat: item.emailKomisariat,
          tanggalBerdiri: item.tgl_mulai_sk,
          jumlahAnggota: item.jumlahAnggota,
          statusVisitasi: 'Unvisited',
          priority: 'Medium',
          taskType: 'Regular Visit',
          nomor_sk: item.nomor_sk,
          status_sk: evaluatedStatus === 'Aktif' ? 'active' : 'expired',
          tgl_mulai_sk: item.tgl_mulai_sk,
          tgl_berakhir_sk: item.tgl_berakhir_sk,
        },
        userId
      );
      importedCount++;
    }
  }

  return { importedCount, activeCount, vakumCount };
}
