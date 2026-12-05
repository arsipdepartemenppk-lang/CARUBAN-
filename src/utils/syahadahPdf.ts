import jsPDF from 'jspdf';

export type FormalJenjang = 'MAKESTA' | 'LAKMUD' | 'LAKUT' | 'LAKNAS';

export const JENJANG_DETAILS: Record<
  FormalJenjang,
  {
    code: FormalJenjang;
    fullName: string;
    levelLabel: string;
    tingkat: string;
    summary: string;
    followUpRoles: string[];
    targetUnit: string;
  }
> = {
  MAKESTA: {
    code: 'MAKESTA',
    fullName: 'Masa Kesetiaan Anggota',
    levelLabel: 'Level Dasar',
    tingkat: 'Pimpinan Ranting (PR) / Pimpinan Komisariat (PK)',
    summary:
      'Gerbang awal pengenalan ideologi Aswaja An-Nahdliyah, ke-NU-an, dan ke-IPNU-IPPNU-an untuk membentuk kesetiaan anggota baru.',
    followUpRoles: [
      'Pengurus Departemen / Anggota Aktif Pimpinan Ranting (PR)',
      'Pengurus Harian / Departemen Pimpinan Komisariat (PK)',
      'Panitia Pelaksana Makesta & Kegiatan Rutin Pelajar',
    ],
    targetUnit: 'PR / PK',
  },
  LAKMUD: {
    code: 'LAKMUD',
    fullName: 'Latihan Kader Muda',
    levelLabel: 'Level Menengah',
    tingkat: 'Pimpinan Anak Cabang (PAC) / Komisariat',
    summary:
      'Penguatan kapasitas kepemimpinan, manajemen organisasi, komunikasi massa, serta kesiapan mengelola program tingkat kecamatan dan komisariat.',
    followUpRoles: [
      'Pengurus Harian PAC (Ketua, Sekretaris, Bendahara, Wakil)',
      'Ketua / Sekretaris Pimpinan Komisariat (PK) & Ranting (PR)',
      'Fasilitator / Instruktur Pendamping Makesta',
    ],
    targetUnit: 'PAC / PK',
  },
  LAKUT: {
    code: 'LAKUT',
    fullName: 'Latihan Kader Utama',
    levelLabel: 'Level Tertinggi Cabang/Wilayah',
    tingkat: 'Pimpinan Cabang (PC) / Pimpinan Wilayah (PW)',
    summary:
      'Kaderisasi tingkat lanjut untuk perumusan strategi gerakan, analisis kebijakan publik, dan kepemimpinan cabang maupun wilayah.',
    followUpRoles: [
      'Pengurus Harian / Koordinator Departemen Pimpinan Cabang (PC)',
      'Tim Instruktur & Pelatih Kaderisasi Cabang',
      'Pengurus Pimpinan Wilayah (PW) / Bidang Strategis',
    ],
    targetUnit: 'PC / PW',
  },
  LAKNAS: {
    code: 'LAKNAS',
    fullName: 'Latihan Kader Nasional',
    levelLabel: 'Level Pucuk Pimpinan',
    tingkat: 'Pimpinan Pusat (PP)',
    summary:
      'Jenjang kaderisasi formal tertinggi untuk kader paripurna yang siap mengemban amanah kepemimpinan dan arah kebijakan organisasi berskala nasional.',
    followUpRoles: [
      'Pengurus Pimpinan Pusat (PP) / Koordinator Regional',
      'Instruktur & Pengembang Kurikulum Kaderisasi Nasional',
      'Mentor Kebijakan Publik & Konsolidator Lintas Wilayah',
    ],
    targetUnit: 'PP / Nasional',
  },
};

export interface SyahadahPayload {
  nomorSyahadah: string;
  namaPeserta: string;
  nia?: string;
  organisasi: 'IPNU' | 'IPPNU';
  asalPimpinan: string;
  jenjang: FormalJenjang;
  namaDiklat: string;
  penyelenggara: string;
  tanggalDiklat: string;
  lokasiDiklat: string;
  predikat: string;
  instruktur?: string;
  tanggalTerbit?: string;
}

export function generateSyahadahNumber(
  jenjang: FormalJenjang,
  sequenceIndex: number,
  dateStr?: string
): string {
  const year =
    dateStr && dateStr.length >= 4 ? dateStr.slice(0, 4) : String(new Date().getFullYear());
  const seq = String(Math.max(1, sequenceIndex)).padStart(3, '0');
  return `SYH/${jenjang}/PC-CRB/${year}/${seq}`;
}

export function renderSyahadahPage(doc: jsPDF, payload: SyahadahPayload): void {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const detail = JENJANG_DETAILS[payload.jenjang] || JENJANG_DETAILS.MAKESTA;

  // Parchment background
  doc.setFillColor(253, 251, 246);
  doc.rect(0, 0, width, height, 'F');

  // Outer emerald frame
  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(2.2);
  doc.rect(10, 10, width - 20, height - 20);

  // Inner gold accent frame
  doc.setDrawColor(180, 130, 38);
  doc.setLineWidth(0.7);
  doc.rect(13.5, 13.5, width - 27, height - 27);

  // Corner accents
  const corners = [
    [13.5, 13.5],
    [width - 13.5, 13.5],
    [13.5, height - 13.5],
    [width - 13.5, height - 13.5],
  ];
  doc.setFillColor(180, 130, 38);
  corners.forEach(([cx, cy]) => {
    doc.circle(cx, cy, 1.8, 'F');
  });

  // Organization Header
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    'IKATAN PELAJAR NAHDLATUL ULAMA & IKATAN PELAJAR PUTRI NAHDLATUL ULAMA',
    width / 2,
    25,
    { align: 'center' }
  );

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(payload.penyelenggara || 'Pimpinan Cabang Kabupaten Cirebon', width / 2, 31, {
    align: 'center',
  });

  // Divider
  doc.setDrawColor(180, 130, 38);
  doc.setLineWidth(0.4);
  doc.line(width / 2 - 65, 35, width / 2 + 65, 35);

  // Main Certificate Title
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.text('SYAHADAH KELULUSAN', width / 2, 49, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(6, 95, 70);
  doc.text(
    `${detail.code} — ${detail.fullName.toUpperCase()} (${detail.levelLabel.toUpperCase()})`,
    width / 2,
    56.5,
    { align: 'center' }
  );

  // Nomor Syahadah
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Nomor: ${payload.nomorSyahadah}`, width / 2, 63.5, { align: 'center' });

  // Recipient introduction
  doc.setFontSize(11);
  doc.setTextColor(51, 65, 85);
  doc.text('Dengan memohon rahmat dan ridha Allah SWT, menerangkan bahwa:', width / 2, 74, {
    align: 'center',
  });

  // Participant Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(23);
  doc.setTextColor(15, 23, 42);
  doc.text((payload.namaPeserta || 'Kader IPNU-IPPNU').toUpperCase(), width / 2, 87, {
    align: 'center',
  });

  // Name underline
  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(0.5);
  doc.line(width / 2 - 70, 90.5, width / 2 + 70, 90.5);

  // Participant Details Line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(71, 85, 105);
  const identityParts = [
    `Organisasi: ${payload.organisasi}`,
    payload.nia && payload.nia !== '-' ? `NIA: ${payload.nia}` : null,
    `Utusan: ${payload.asalPimpinan || 'Kader IPNU-IPPNU'}`,
  ].filter(Boolean);
  doc.text(identityParts.join('   •   '), width / 2, 98, { align: 'center' });

  // Achievement Statement
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  const statement = `Telah mengikuti seluruh rangkaian materi, pengabdian, dan evaluasi pada kegiatan ${payload.namaDiklat} (${detail.fullName}) yang diselenggarakan pada tanggal ${payload.tanggalDiklat} bertempat di ${payload.lokasiDiklat}, dan dinyatakan:`;
  const wrappedStatement = doc.splitTextToSize(statement, width - 70);
  doc.text(wrappedStatement, width / 2, 109, { align: 'center' });

  // Graduation Status Box
  doc.setFillColor(6, 95, 70);
  doc.roundedRect(width / 2 - 48, 126, 96, 13, 3, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(`LULUS (${(payload.predikat || 'BAIK').toUpperCase()})`, width / 2, 134.5, {
    align: 'center',
  });

  // Issue Date
  const issuedDate =
    payload.tanggalTerbit ||
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Diterbitkan di Cirebon pada: ${issuedDate}`, width / 2, 149, {
    align: 'center',
  });

  // Center Official Vector Stamp / Seal
  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(0.5);
  doc.circle(width / 2, 171, 13, 'S');
  doc.setDrawColor(180, 130, 38);
  doc.setLineWidth(0.3);
  doc.circle(width / 2, 171, 10.8, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(6, 95, 70);
  doc.text('TERVERIFIKASI', width / 2, 168.5, { align: 'center' });
  doc.setFontSize(7);
  doc.text('PC IPNU-IPPNU', width / 2, 172, { align: 'center' });
  doc.setFontSize(6);
  doc.setTextColor(180, 130, 38);
  doc.text('KAB. CIREBON', width / 2, 175.5, { align: 'center' });

  // Left Signatory
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Penyelenggara / Panitia Pelaksana', 58, 161, { align: 'center' });
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(28, 179, 88, 179);
  doc.setFont('helvetica', 'bold');
  doc.text(payload.penyelenggara || 'Pimpinan Cabang Kab. Cirebon', 58, 184, {
    align: 'center',
  });

  // Right Signatory
  doc.setFont('helvetica', 'normal');
  doc.text('Koordinator Instruktur Kaderisasi', width - 58, 161, { align: 'center' });
  doc.line(width - 88, 179, width - 28, 179);
  doc.setFont('helvetica', 'bold');
  doc.text(payload.instruktur || 'Tim Instruktur PC IPNU-IPPNU', width - 58, 184, {
    align: 'center',
  });

  // Footer note
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Dokumen Syahadah Digital Resmi Jalur Kader Formal — ${payload.nomorSyahadah}`,
    width / 2,
    height - 15.5,
    { align: 'center' }
  );
}

export function createSyahadahDoc(payloads: SyahadahPayload[]): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  payloads.forEach((payload, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'landscape');
    }
    renderSyahadahPage(doc, payload);
  });

  return doc;
}

export function generateSyahadahPDF(payload: SyahadahPayload): void {
  const doc = createSyahadahDoc([payload]);
  const safeName = payload.namaPeserta
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  doc.save(`Syahadah_${payload.jenjang}_${safeName || 'Kader'}.pdf`);
}

export function generateBatchSyahadahPDF(
  payloads: SyahadahPayload[],
  customFileName?: string
): number {
  if (payloads.length === 0) return 0;
  const doc = createSyahadahDoc(payloads);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = customFileName || `Syahadah_Kolektif_Lulus_${dateStamp}.pdf`;
  doc.save(fileName);
  return payloads.length;
}
