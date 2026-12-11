import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import JSZip from 'jszip';
import type {
  Workspace,
  WorkspaceMember,
  WorkspacePolicy,
  WorkspaceProgram,
} from '../types/workspace';
import { toReadableDateString, safeRenderText } from './timestampUtils';
import { resolveWorkspaceKopSpec } from './pedomanIpnuIppnu';

export interface LpjAttendanceSummaryRow {
  agendaId: string;
  agendaTitle: string;
  agendaDate: string;
  unitBidang: string;
  totalAttendees: number;
  qrCount: number;
  locationCount: number;
}

export interface LpjLetterSummaryRow {
  id: string;
  nomorSurat: string;
  perihal: string;
  tujuan: string;
  tanggal: string;
  status?: string;
}

export interface LpjFinanceSummary {
  totalMasuk: number;
  totalKeluar: number;
  saldoAkhir: number;
  transactions: Array<{
    id: string;
    tanggal: string;
    uraian: string;
    jenis: 'masuk' | 'keluar';
    nominal: number;
    bidang?: string;
  }>;
}

export interface LpjCompilationPayload {
  workspace: Workspace;
  activeMembers: WorkspaceMember[];
  archivedMembers: WorkspaceMember[];
  policies: WorkspacePolicy[];
  programs: WorkspaceProgram[];
  attendanceSummaries: LpjAttendanceSummaryRow[];
  letters: LpjLetterSummaryRow[];
  finance: LpjFinanceSummary;
  generatedAt: string;
  generatedByName: string;
}

export interface LpjMissingSectionAlert {
  key: string;
  label: string;
  description: string;
  severity: 'warning' | 'info';
}

export function evaluateLpjCompleteness(payload: LpjCompilationPayload): LpjMissingSectionAlert[] {
  const alerts: LpjMissingSectionAlert[] = [];

  if (!payload.workspace.nomor_sk || !payload.workspace.tgl_mulai_sk || !payload.workspace.tgl_berakhir_sk) {
    alerts.push({
      key: 'sk',
      label: 'Identitas & Legalitas SK Belum Lengkap',
      description: 'Nomor SK atau masa berlaku SK belum terisi lengkap pada Profil Lembaga.',
      severity: 'warning',
    });
  }

  if (payload.activeMembers.length === 0) {
    alerts.push({
      key: 'struktur',
      label: 'Daftar Pengurus SK Kosong',
      description: 'Unggah lampiran SK atau tambahkan struktur pengurus beserta tupoksinya.',
      severity: 'warning',
    });
  } else {
    const missingTupoksi = payload.activeMembers.filter((m) => !m.tupoksi || m.tupoksi.trim().length < 5);
    if (missingTupoksi.length > 0) {
      alerts.push({
        key: 'tupoksi',
        label: `${missingTupoksi.length} Pengurus Belum Memiliki Tupoksi`,
        description: 'Lengkapi uraian tupoksi pengurus di menu Struktur, Tupoksi, & Reshuffle.',
        severity: 'info',
      });
    }
  }

  if (payload.policies.length === 0) {
    alerts.push({
      key: 'kebijakan',
      label: 'Log Kebijakan Pimpinan Belum Terisi',
      description: 'Belum ada keputusan rapat atau kebijakan pimpinan yang dicatat untuk lampiran LPJ.',
      severity: 'warning',
    });
  }

  if (payload.programs.length === 0) {
    alerts.push({
      key: 'program',
      label: 'Program Kerja Belum Tercatat',
      description: 'Tambahkan program kerja per bidang beserta status realisasinya.',
      severity: 'warning',
    });
  } else {
    const unreasonedChanges = payload.programs.filter(
      (p) =>
        (p.status_realisasi === 'Perubahan Waktu' || p.status_realisasi === 'Tidak Terlaksana') &&
        !String(p.alasan_perubahan || p.kendala_teknis || '').trim()
    );
    if (unreasonedChanges.length > 0) {
      alerts.push({
        key: 'program_alasan',
        label: `${unreasonedChanges.length} Program Belum Dilengkapi Alasan/Kendala`,
        description: 'Program berstatus Perubahan Waktu atau Tidak Terlaksana wajib mencantumkan alasan/kendala teknis.',
        severity: 'warning',
      });
    }
  }

  if (payload.letters.length === 0) {
    alerts.push({
      key: 'surat',
      label: 'Arsip Surat Keluar Pimpinan Kosong',
      description: 'Belum ada arsip surat keluar yang tertaut ke Ruang Kerja Pimpinan ini.',
      severity: 'info',
    });
  }

  if (payload.finance.transactions.length === 0) {
    alerts.push({
      key: 'keuangan',
      label: 'Buku Kas / Laporan Keuangan Belum Diinput',
      description: 'Bendahara dapat mencatat transaksi pemasukan dan pengeluaran di menu Kebendaharaan & Kas (Bendahara).',
      severity: 'warning',
    });
  }

  return alerts;
}

function formatRupiah(num: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
}

interface LoadedKopImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

async function loadKopLogoAsset(src?: string | null): Promise<LoadedKopImage | null> {
  if (!src || typeof window === 'undefined') return null;
  try {
    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read logo blob'));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith('data:image/')) return null;

    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 100, height: img.naturalHeight || 100 });
      img.onerror = () => resolve({ width: 100, height: 100 });
      img.src = dataUrl;
    });

    const format = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
    return { dataUrl, format, ...dims };
  } catch {
    return null;
  }
}

export async function exportLpjToPdf(payload: LpjCompilationPayload): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const ws = payload.workspace;
  const kop = resolveWorkspaceKopSpec(ws);
  const logoAsset = await loadKopLogoAsset(kop.logoUrl);

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const kopRightX = pageWidth - marginX;
  const kopTextMaxWidth = contentWidth - 28;
  const logoStartY = 12;

  if (logoAsset) {
    const ratio = logoAsset.width > 0 && logoAsset.height > 0 ? logoAsset.width / logoAsset.height : 1;
    let drawW = 22;
    let drawH = drawW / ratio;
    if (drawH > 22) {
      drawH = 22;
      drawW = drawH * ratio;
    }
    doc.addImage(
      logoAsset.dataUrl,
      logoAsset.format,
      marginX + (22 - drawW) / 2,
      logoStartY + 1 + (22 - drawH) / 2,
      drawW,
      drawH
    );
  }

  let kopY = logoStartY + 3.5;
  doc.setTextColor(kop.brandRgb[0], kop.brandRgb[1], kop.brandRgb[2]);
  doc.setFont(kop.pdfFont, 'bold');
  doc.setFontSize(10.5);
  doc.text(kop.tingkatPimpinan, kopRightX, kopY, { align: 'right' });
  kopY += 5;

  doc.setFontSize(13.5);
  doc.text(kop.organisasiNama, kopRightX, kopY, { align: 'right' });
  kopY += 5.2;

  doc.setFontSize(10.5);
  doc.text(kop.namaWilayah, kopRightX, kopY, { align: 'right' });
  kopY += 4.2;

  doc.setFont(kop.pdfFont, 'normal');
  doc.setTextColor(55, 65, 81);
  doc.setFontSize(8.2);
  const addrLines = doc.splitTextToSize(kop.alamatSekretariat, kopTextMaxWidth) as string[];
  addrLines.forEach((wl) => {
    doc.text(wl, kopRightX, kopY, { align: 'right' });
    kopY += 3.5;
  });

  let y = Math.max(kopY, logoStartY + 25) + 1.5;
  doc.setDrawColor(kop.brandRgb[0], kop.brandRgb[1], kop.brandRgb[2]);
  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.25);
  doc.line(marginX, y + 1.1, pageWidth - marginX, y + 1.1);
  y += 8;

  // Document Title Block
  doc.setTextColor(17, 24, 39);
  doc.setFontSize(13);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('LAPORAN PERTANGGUNGJAWABAN (LPJ)', pageWidth / 2, y, { align: 'center' });
  y += 5;
  doc.setFontSize(9.2);
  doc.setFont(kop.pdfFont, 'normal');
  doc.text(
    `SK Nomor: ${safeRenderText(ws.nomor_sk)}  |  Masa Khidmat: ${toReadableDateString(ws.tgl_mulai_sk)} s.d. ${toReadableDateString(ws.tgl_berakhir_sk)}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 7;

  // 1. Struktur Pengurus & Tupoksi
  doc.setFontSize(11);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('BAB I. STRUKTUR KEPENGURUSAN & TUPOKSI', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['No', 'Unit / Bidang', 'Jabatan', 'Nama Pengurus', 'NIA', 'Tupoksi']],
    body: payload.activeMembers.map((m, idx) => [
      String(idx + 1),
      safeRenderText(m.unit_bidang),
      safeRenderText(m.jabatan),
      safeRenderText(m.nama),
      safeRenderText(m.nia, '-'),
      safeRenderText(m.tupoksi, '-'),
    ]),
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  if (payload.archivedMembers.length > 0) {
    doc.setFontSize(9.5);
    doc.setFont(kop.pdfFont, 'bold');
    doc.text('Riwayat Reshuffle / PAW Kepengurusan Sebelumnya', 14, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      head: [['SK v', 'Unit / Jabatan', 'Nama', 'Catatan Reshuffle']],
      body: payload.archivedMembers.map((m) => [
        `v${m.sk_version || 1}`,
        `${safeRenderText(m.unit_bidang)} — ${safeRenderText(m.jabatan)}`,
        safeRenderText(m.nama),
        safeRenderText(m.reshuffle_note, 'Pergantian antar waktu'),
      ]),
      styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [71, 85, 105] },
    });
    y = (doc as any).lastAutoTable.finalY + 8;
  }

  // 2. Log Kebijakan Pimpinan
  doc.setFontSize(11);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('BAB II. LOG KEBIJAKAN PIMPINAN', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Tanggal', 'No. Keputusan', 'Forum Rapat', 'Judul & Isi Kebijakan', 'Status']],
    body:
      payload.policies.length > 0
        ? payload.policies.map((p) => [
            toReadableDateString(p.tanggal),
            safeRenderText(p.nomor_keputusan),
            safeRenderText(p.forum_rapat),
            `${safeRenderText(p.judul)}\n${safeRenderText(p.isi_kebijakan)}`,
            safeRenderText(p.status, 'Aktif'),
          ])
        : [['-', '-', '-', 'Belum ada log kebijakan yang dicatat.', '-']],
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  // 3. Realisasi Program Kerja Per Bidang
  doc.setFontSize(11);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('BAB III. REALISASI PROGRAM KERJA PER BIDANG', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Bidang', 'Nama Program', 'Target Output', 'Anggaran', 'Status', 'Alasan Perubahan / Kendala Teknis']],
    body:
      payload.programs.length > 0
        ? payload.programs.map((p) => [
            safeRenderText(p.unit_bidang),
            safeRenderText(p.nama_program),
            safeRenderText(p.target_output),
            formatRupiah(Number(p.realisasi_biaya ?? p.estimasi_biaya ?? 0)),
            safeRenderText(p.status_realisasi),
            [p.alasan_perubahan, p.kendala_teknis].filter(Boolean).join(' | ') || '-',
          ])
        : [['-', 'Belum ada program kerja', '-', '-', '-', '-']],
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  // 4. Rekap Kehadiran & Persuratan
  doc.setFontSize(11);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('BAB IV. REKAP KEHADIRAN AGENDA & ARSIP PERSURATAN', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Tanggal', 'Agenda Kegiatan', 'Bidang', 'Total Hadir', 'QR', 'GPS/Radius']],
    body:
      payload.attendanceSummaries.length > 0
        ? payload.attendanceSummaries.map((a) => [
            toReadableDateString(a.agendaDate),
            safeRenderText(a.agendaTitle),
            safeRenderText(a.unitBidang),
            String(a.totalAttendees),
            String(a.qrCount),
            String(a.locationCount),
          ])
        : [['-', 'Belum ada rekap presensi kegiatan pada ruang kerja ini.', '-', '0', '0', '0']],
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 6;

  autoTable(doc, {
    startY: y,
    head: [['Tanggal', 'Nomor Surat', 'Perihal', 'Tujuan / Penerima', 'Status']],
    body:
      payload.letters.length > 0
        ? payload.letters.map((l) => [
            toReadableDateString(l.tanggal),
            safeRenderText(l.nomorSurat),
            safeRenderText(l.perihal),
            safeRenderText(l.tujuan),
            safeRenderText(l.status, 'Tercatat'),
          ])
        : [['-', '-', 'Belum ada surat keluar tertaut ruang kerja ini.', '-', '-']],
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  // 5. Laporan Keuangan
  doc.setFontSize(11);
  doc.setFont(kop.pdfFont, 'bold');
  doc.text('BAB V. LAPORAN KEUANGAN & KAS PIMPINAN', 14, y);
  y += 5;
  doc.setFontSize(8.5);
  doc.setFont(kop.pdfFont, 'normal');
  doc.text(
    `Total Pemasukan: ${formatRupiah(payload.finance.totalMasuk)}   |   Total Pengeluaran: ${formatRupiah(payload.finance.totalKeluar)}   |   Saldo Akhir: ${formatRupiah(payload.finance.saldoAkhir)}`,
    14,
    y
  );
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Tanggal', 'Uraian Transaksi', 'Bidang', 'Jenis', 'Nominal']],
    body:
      payload.finance.transactions.length > 0
        ? payload.finance.transactions.map((t) => [
            toReadableDateString(t.tanggal),
            safeRenderText(t.uraian),
            safeRenderText(t.bidang, 'Umum'),
            t.jenis === 'masuk' ? 'Pemasukan' : 'Pengeluaran',
            formatRupiah(t.nominal),
          ])
        : [['-', 'Belum ada transaksi kas pada ruang kerja ini.', '-', '-', 'Rp0']],
    styles: { font: kop.pdfFont, fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: kop.brandRgb },
  });

  y = (doc as any).lastAutoTable.finalY + 8;
  if (y > 270) {
    doc.addPage();
    y = 20;
  }
  doc.setFontSize(8);
  doc.setFont(kop.pdfFont, 'normal');
  doc.text(
    `Dikompilasi otomatis melalui Caruban CORE pada ${toReadableDateString(payload.generatedAt)} oleh ${payload.generatedByName}`,
    14,
    y
  );

  const safeSlug = ws.nama_lembaga.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  doc.save(`LPJ_${safeSlug || 'Pimpinan'}.pdf`);
}

function escapeXml(str: unknown): string {
  return safeRenderText(str, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function docxParagraph(
  text: string,
  opts: {
    bold?: boolean;
    sizeHalfPt?: number;
    center?: boolean;
    right?: boolean;
    colorHex?: string;
    fontName?: string;
    afterSpacing?: number;
    bottomBorderColor?: string;
  } = {}
): string {
  const jc = opts.center ? '<w:jc w:val="center"/>' : opts.right ? '<w:jc w:val="right"/>' : '';
  const bold = opts.bold ? '<w:b/>' : '';
  const color = opts.colorHex ? `<w:color w:val="${opts.colorHex}"/>` : '';
  const font = opts.fontName || 'Times New Roman';
  const szVal = opts.sizeHalfPt || 22;
  const sz = `<w:sz w:val="${szVal}"/><w:szCs w:val="${szVal}"/>`;
  const border = opts.bottomBorderColor
    ? `<w:pBdr><w:bottom w:val="double" w:sz="12" w:space="4" w:color="${opts.bottomBorderColor}"/></w:pBdr>`
    : '';
  const spacing = `<w:spacing w:after="${opts.afterSpacing ?? 100}"/>`;
  return `<w:p><w:pPr>${jc}${border}${spacing}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>${bold}${color}${sz}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function docxTable(headers: string[], rows: string[][], fontName = 'Arial'): string {
  const headerXml = `<w:tr>${headers
    .map(
      (h) =>
        `<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="E6F4EA"/></w:tcPr><w:p><w:r><w:rPr><w:rFonts w:ascii="${fontName}" w:hAnsi="${fontName}"/><w:b/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(h)}</w:t></w:r></w:p></w:tc>`
    )
    .join('')}</w:tr>`;

  const bodyXml = rows
    .map(
      (r) =>
        `<w:tr>${r
          .map(
            (cell) =>
              `<w:tc><w:p><w:r><w:rPr><w:rFonts w:ascii="${fontName}" w:hAnsi="${fontName}"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
          )
          .join('')}</w:tr>`
    )
    .join('');

  return `<w:tbl><w:tblPr><w:tblW w:w="9500" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:left w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:right w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${headerXml}${bodyXml}</w:tbl><w:p/>`;
}

export async function exportLpjToDocx(payload: LpjCompilationPayload): Promise<void> {
  const ws = payload.workspace;
  const kop = resolveWorkspaceKopSpec(ws);
  const docxColorHex = kop.brandHex.replace('#', '').toUpperCase();

  const bodyParts: string[] = [
    docxParagraph(kop.tingkatPimpinan, {
      bold: true,
      sizeHalfPt: 24,
      right: true,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
      afterSpacing: 20,
    }),
    docxParagraph(kop.organisasiNama, {
      bold: true,
      sizeHalfPt: 30,
      right: true,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
      afterSpacing: 20,
    }),
    docxParagraph(kop.namaWilayah, {
      bold: true,
      sizeHalfPt: 24,
      right: true,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
      afterSpacing: 40,
    }),
    docxParagraph(kop.alamatSekretariat, {
      sizeHalfPt: 18,
      right: true,
      colorHex: '374151',
      fontName: kop.docxFont,
      afterSpacing: 160,
      bottomBorderColor: docxColorHex,
    }),
    docxParagraph('LAPORAN PERTANGGUNGJAWABAN (LPJ)', {
      bold: true,
      sizeHalfPt: 28,
      center: true,
      fontName: kop.docxFont,
      afterSpacing: 40,
    }),
    docxParagraph(
      `SK Nomor: ${safeRenderText(ws.nomor_sk)} | Masa Khidmat: ${toReadableDateString(ws.tgl_mulai_sk)} s.d. ${toReadableDateString(ws.tgl_berakhir_sk)}`,
      { sizeHalfPt: 20, center: true, fontName: kop.docxFont, afterSpacing: 160 }
    ),
    docxParagraph('BAB I. STRUKTUR KEPENGURUSAN & TUPOKSI', {
      bold: true,
      sizeHalfPt: 24,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
    }),
    docxTable(
      ['No', 'Unit / Bidang', 'Jabatan', 'Nama', 'NIA', 'Tupoksi'],
      payload.activeMembers.length > 0
        ? payload.activeMembers.map((m, idx) => [
            String(idx + 1),
            safeRenderText(m.unit_bidang),
            safeRenderText(m.jabatan),
            safeRenderText(m.nama),
            safeRenderText(m.nia, '-'),
            safeRenderText(m.tupoksi, '-'),
          ])
        : [['1', '-', '-', 'Belum ada data pengurus', '-', '-']],
      kop.docxFont
    ),
  ];

  if (payload.archivedMembers.length > 0) {
    bodyParts.push(
      docxParagraph('Riwayat Reshuffle / PAW Kepengurusan', {
        bold: true,
        sizeHalfPt: 22,
        fontName: kop.docxFont,
      }),
      docxTable(
        ['Versi SK', 'Bidang & Jabatan', 'Nama Pengurus', 'Catatan Reshuffle'],
        payload.archivedMembers.map((m) => [
          `v${m.sk_version || 1}`,
          `${safeRenderText(m.unit_bidang)} - ${safeRenderText(m.jabatan)}`,
          safeRenderText(m.nama),
          safeRenderText(m.reshuffle_note, 'Pergantian antar waktu'),
        ]),
        kop.docxFont
      )
    );
  }

  bodyParts.push(
    docxParagraph('BAB II. LOG KEBIJAKAN PIMPINAN', {
      bold: true,
      sizeHalfPt: 24,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
    }),
    docxTable(
      ['Tanggal', 'Nomor Keputusan', 'Forum Rapat', 'Judul & Isi Kebijakan', 'Status'],
      payload.policies.length > 0
        ? payload.policies.map((p) => [
            toReadableDateString(p.tanggal),
            safeRenderText(p.nomor_keputusan),
            safeRenderText(p.forum_rapat),
            `${safeRenderText(p.judul)} — ${safeRenderText(p.isi_kebijakan)}`,
            safeRenderText(p.status, 'Aktif'),
          ])
        : [['-', '-', '-', 'Belum ada kebijakan tercatat', '-']],
      kop.docxFont
    ),
    docxParagraph('BAB III. REALISASI PROGRAM KERJA PER BIDANG', {
      bold: true,
      sizeHalfPt: 24,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
    }),
    docxTable(
      ['Bidang', 'Nama Program', 'Target Output', 'Anggaran', 'Status Realisasi', 'Alasan / Kendala Teknis'],
      payload.programs.length > 0
        ? payload.programs.map((p) => [
            safeRenderText(p.unit_bidang),
            safeRenderText(p.nama_program),
            safeRenderText(p.target_output),
            formatRupiah(Number(p.realisasi_biaya ?? p.estimasi_biaya ?? 0)),
            safeRenderText(p.status_realisasi),
            [p.alasan_perubahan, p.kendala_teknis].filter(Boolean).join(' | ') || '-',
          ])
        : [['-', 'Belum ada program kerja', '-', 'Rp0', '-', '-']],
      kop.docxFont
    ),
    docxParagraph('BAB IV. REKAP KEHADIRAN AGENDA & ARSIP PERSURATAN', {
      bold: true,
      sizeHalfPt: 24,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
    }),
    docxTable(
      ['Tanggal', 'Agenda Kegiatan', 'Bidang', 'Total Hadir', 'QR', 'Lokasi/GPS'],
      payload.attendanceSummaries.length > 0
        ? payload.attendanceSummaries.map((a) => [
            toReadableDateString(a.agendaDate),
            safeRenderText(a.agendaTitle),
            safeRenderText(a.unitBidang),
            String(a.totalAttendees),
            String(a.qrCount),
            String(a.locationCount),
          ])
        : [['-', 'Belum ada agenda / rekap presensi', '-', '0', '0', '0']],
      kop.docxFont
    ),
    docxTable(
      ['Tanggal', 'Nomor Surat', 'Perihal', 'Tujuan', 'Status'],
      payload.letters.length > 0
        ? payload.letters.map((l) => [
            toReadableDateString(l.tanggal),
            safeRenderText(l.nomorSurat),
            safeRenderText(l.perihal),
            safeRenderText(l.tujuan),
            safeRenderText(l.status, 'Tercatat'),
          ])
        : [['-', '-', 'Belum ada arsip surat keluar', '-', '-']],
      kop.docxFont
    ),
    docxParagraph('BAB V. LAPORAN KEUANGAN & KAS PIMPINAN', {
      bold: true,
      sizeHalfPt: 24,
      colorHex: docxColorHex,
      fontName: kop.docxFont,
    }),
    docxParagraph(
      `Ringkasan Kas — Pemasukan: ${formatRupiah(payload.finance.totalMasuk)} | Pengeluaran: ${formatRupiah(payload.finance.totalKeluar)} | Saldo Akhir: ${formatRupiah(payload.finance.saldoAkhir)}`,
      { bold: true, sizeHalfPt: 20, fontName: kop.docxFont }
    ),
    docxTable(
      ['Tanggal', 'Uraian', 'Bidang', 'Jenis', 'Nominal'],
      payload.finance.transactions.length > 0
        ? payload.finance.transactions.map((t) => [
            toReadableDateString(t.tanggal),
            safeRenderText(t.uraian),
            safeRenderText(t.bidang, 'Umum'),
            t.jenis === 'masuk' ? 'Pemasukan' : 'Pengeluaran',
            formatRupiah(t.nominal),
          ])
        : [['-', 'Belum ada transaksi kas', '-', '-', 'Rp0']],
      kop.docxFont
    ),
    docxParagraph(
      `Disusun melalui Sistem Ruang Kerja Pimpinan Caruban CORE pada ${toReadableDateString(payload.generatedAt)} oleh ${payload.generatedByName}.`,
      { sizeHalfPt: 18, fontName: kop.docxFont }
    )
  );

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.folder('_rels')?.file('.rels', relsXml);
  zip.folder('word')?.file('document.xml', documentXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeSlug = ws.nama_lembaga.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  a.href = url;
  a.download = `LPJ_${safeSlug || 'Pimpinan'}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
