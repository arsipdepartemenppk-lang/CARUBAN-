export interface ZoneDefinition {
  zona: string;
  koorzon: string;
  wilayah: string;
  alamat: string;
  kecamatan: string[];
}

export interface CabangZoneConfigDoc {
  organisasi: 'IPNU' | 'IPPNU';
  namaLembaga: string;
  alamatKantor: string;
  lat?: number;
  lng?: number;
  namaKetua?: string;
  instagramHandle?: string;
  masaKhidmat?: string;
  zones: ZoneDefinition[];
  updatedAt: string;
  updatedBy?: string;
}

export const SHARED_PC_SECRETARIAT_ADDRESS =
  'Jl. Pengayoman No. 09 (Depan MAN 1 Cirebon), Desa Weru Kidul, Kec. Weru, Kab. Cirebon 45154 · Komplek PCNU Jl. R. Dewi Sartika No. 9, Sumber';

export const SHARED_PC_COORDS = {
  lat: -6.7076,
  lng: 108.5048,
};

export const IPNU_ZONES: ZoneDefinition[] = [
  {
    zona: 'Zona 1',
    koorzon: 'Rekan Faiz',
    wilayah: 'Wilayah Tengah–Selatan (Pusat Cabang Sumber & Weru)',
    alamat: `Sekretariat Bersama PC IPNU–IPPNU (${SHARED_PC_SECRETARIAT_ADDRESS}) · Wilayah Kec. Dukupuntang, Plered, Plumbon, Sumber, Weru`,
    kecamatan: ['Dukupuntang', 'Plered', 'Plumbon', 'Sumber', 'Weru'],
  },
  {
    zona: 'Zona 2',
    koorzon: 'Rekan Rizky',
    wilayah: 'Wilayah Barat (Ciwaringin – Palimanan)',
    alamat: 'Korwil Barat PC IPNU Kab. Cirebon · Wilayah Kec. Ciwaringin, Depok, Gempol, Jamblang, Klangenan, Palimanan',
    kecamatan: ['Ciwaringin', 'Depok', 'Gempol', 'Jamblang', 'Klangenan', 'Palimanan'],
  },
  {
    zona: 'Zona 3',
    koorzon: 'Rekan Yazid',
    wilayah: 'Wilayah Barat Laut (Arjawinangun – Susukan)',
    alamat: 'Korwil Barat Laut PC IPNU Kab. Cirebon · Wilayah Kec. Arjawinangun, Gegesik, Kaliwedi, Panguragan, Susukan',
    kecamatan: ['Arjawinangun', 'Gegesik', 'Kaliwedi', 'Panguragan', 'Susukan'],
  },
  {
    zona: 'Zona 4',
    koorzon: 'Rekan Rohman Arif',
    wilayah: 'Wilayah Utara–Tengah (Gunung Jati – Kedawung – Talun)',
    alamat: 'Korwil Utara-Tengah PC IPNU Kab. Cirebon · Wilayah Kec. Gunung Jati, Kapetakan, Kedawung, Suranenggala, Talun, Tengah Tani',
    kecamatan: ['Gunung Jati', 'Kapetakan', 'Kedawung', 'Suranenggala', 'Talun', 'Tengah Tani'],
  },
  {
    zona: 'Zona 5',
    koorzon: 'Rekan Anton',
    wilayah: 'Wilayah Timur Pesisir (Losari – Babakan – Pangenan)',
    alamat: 'Korwil Timur Pesisir PC IPNU Kab. Cirebon · Wilayah Kec. Babakan, Gebang, Losari, Pabedilan, Pangenan',
    kecamatan: ['Babakan', 'Gebang', 'Losari', 'Pabedilan', 'Pangenan'],
  },
  {
    zona: 'Zona 6',
    koorzon: 'Belum disinkronkan (Edit via Admin)',
    wilayah: 'Wilayah Timur Selatan (Ciledug – Waled – Lemahabang)',
    alamat: 'Korwil Timur Selatan PC IPNU Kab. Cirebon · Wilayah Kec. Ciledug, Karangsembung, Karangwareng, Lemah Abang, Pabuaran, Pasaleman, Waled',
    kecamatan: ['Ciledug', 'Karangsembung', 'Karangwareng', 'Lemah Abang', 'Pabuaran', 'Pasaleman', 'Waled'],
  },
  {
    zona: 'Zona 7',
    koorzon: 'Belum disinkronkan (Edit via Admin)',
    wilayah: 'Wilayah Selatan–Tenggara (Astanajapura – Beber – Mundu)',
    alamat: 'Korwil Selatan-Tenggara PC IPNU Kab. Cirebon · Wilayah Kec. Astanajapura, Beber, Greged, Mundu, Susukan Lebak, Sedong',
    kecamatan: ['Astanajapura', 'Beber', 'Greged', 'Mundu', 'Susukan Lebak', 'Sedong'],
  },
];

export const IPPNU_ZONES: ZoneDefinition[] = [
  {
    zona: 'Zona 1',
    koorzon: 'Kholisatul Fikriyyah',
    wilayah: 'Wilayah Barat Laut (Arjawinangun – Ciwaringin – Susukan)',
    alamat: 'Korwil Barat Laut PC IPPNU Kab. Cirebon · Wilayah Kec. Ciwaringin, Gempol, Arjawinangun, Susukan, Gegesik, Kaliwedi',
    kecamatan: ['Ciwaringin', 'Gempol', 'Arjawinangun', 'Susukan', 'Gegesik', 'Kaliwedi'],
  },
  {
    zona: 'Zona 2',
    koorzon: 'Azza Emila',
    wilayah: 'Wilayah Tengah–Barat (Palimanan – Plumbon – Weru)',
    alamat: `Sekretariat Bersama PC IPNU–IPPNU (${SHARED_PC_SECRETARIAT_ADDRESS}) · Wilayah Kec. Dukupuntang, Depok, Palimanan, Klangenan, Jamblang, Plumbon, Plered, Weru`,
    kecamatan: ['Dukupuntang', 'Depok', 'Palimanan', 'Klangenan', 'Jamblang', 'Plumbon', 'Plered', 'Weru'],
  },
  {
    zona: 'Zona 3',
    koorzon: 'Siti Munawaroh, Inayah',
    wilayah: 'Wilayah Utara (Gunung Jati – Kapetakan – Kedawung)',
    alamat: 'Korwil Utara PC IPPNU Kab. Cirebon · Wilayah Kec. Gunung Jati, Kapetakan, Suranenggala, Kedawung, Tengah Tani, Panguragan',
    kecamatan: ['Gunung Jati', 'Kapetakan', 'Suranenggala', 'Kedawung', 'Tengah Tani', 'Panguragan'],
  },
  {
    zona: 'Zona 4',
    koorzon: 'Aisyah',
    wilayah: 'Wilayah Tengah–Selatan (Sumber – Talun – Beber – Mundu)',
    alamat: 'Korwil Tengah-Selatan PC IPPNU Kab. Cirebon · Wilayah Kec. Greged, Sedong, Sumber, Talun, Mundu, Beber',
    kecamatan: ['Greged', 'Sedong', 'Sumber', 'Talun', 'Mundu', 'Beber'],
  },
  {
    zona: 'Zona 5',
    koorzon: 'Siti Hameliya, Isma',
    wilayah: 'Wilayah Tengah–Timur (Astanajapura – Lemahabang – Karangsembung)',
    alamat: 'Korwil Tengah-Timur PC IPPNU Kab. Cirebon · Wilayah Kec. Pangenan, Astanajapura, Lemahabang, Susukan Lebak, Karangsembung, Karang Wareng',
    kecamatan: ['Pangenan', 'Astanajapura', 'Lemahabang', 'Susukan Lebak', 'Karangsembung', 'Karang Wareng'],
  },
  {
    zona: 'Zona 6',
    koorzon: 'Lailatul Zahra, Ghina',
    wilayah: 'Wilayah Timur (Losari – Gebang – Ciledug – Waled)',
    alamat: 'Korwil Timur PC IPPNU Kab. Cirebon · Wilayah Kec. Gebang, Losari, Pabedilan, Ciledug, Pabuaran, Pasaleman, Babakan, Waled',
    kecamatan: ['Gebang', 'Losari', 'Pabedilan', 'Ciledug', 'Pabuaran', 'Pasaleman', 'Babakan', 'Waled'],
  },
];
