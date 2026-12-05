/**
 * Utilitas normalisasi nomor WhatsApp (format Indonesia 628xxx),
 * pembuatan tautan wa.me yang aman, serta generator template pesan WhatsApp resmi.
 */

export function normalizeWhatsAppNumber(raw?: string | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return '';

  // Handle prefixes like 6208... -> 628...
  if (digits.startsWith('620')) {
    digits = `62${digits.slice(3)}`;
  } else if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    digits = `62${digits}`;
  }

  if (digits.length < 9 || digits.length > 15) {
    return '';
  }

  return digits;
}

export function isValidWhatsAppNumber(raw?: string | null): boolean {
  return normalizeWhatsAppNumber(raw).length >= 9;
}

export function formatWhatsAppDisplay(raw?: string | null): string {
  const normalized = normalizeWhatsAppNumber(raw);
  if (!normalized) return raw ? String(raw) : '';
  if (normalized.startsWith('62') && normalized.length >= 10) {
    return `+62 ${normalized.slice(2, 5)}-${normalized.slice(5, 9)}-${normalized.slice(9)}`.replace(/-$/, '');
  }
  return `+${normalized}`;
}

export function buildWhatsAppLink(phone?: string | null, message?: string): string {
  const normalized = normalizeWhatsAppNumber(phone);
  if (!normalized) return '';
  const trimmedMsg = (message || '').trim();
  if (!trimmedMsg) return `https://wa.me/${normalized}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(trimmedMsg)}`;
}

export function buildSuratReviewWhatsAppMessage(params: {
  status: 'Diterima' | 'Ditolak' | 'Revisi';
  nomorSurat: string;
  perihal: string;
  namaPengirim?: string;
  alasan: string;
}): string {
  const statusLabel =
    params.status === 'Diterima'
      ? 'DISETUJUI / DITERIMA'
      : params.status === 'Revisi'
        ? 'PERLU REVISI'
        : 'DITOLAK';

  return [
    '*CARUBAN CORE — PC IPNU & IPPNU KAB. CIREBON*',
    `Assalamu'alaikum Wr. Wb.${params.namaPengirim ? ` Rekan/Rekanita ${params.namaPengirim}` : ''},`,
    '',
    `Berikut pemberitahuan peninjauan surat masuk Anda:`,
    `• *Nomor Surat*: ${params.nomorSurat || '-'}`,
    `• *Perihal*: ${params.perihal || '-'}`,
    `• *Status*: *${statusLabel}*`,
    `• *Catatan Sekretariat*: ${params.alasan || 'Sesuai Pedoman Administrasi PP IPNU-IPPNU'}`,
    '',
    'Silakan periksa detail status melalui aplikasi Caruban Core pada menu *Surat Masuk*.',
    "Wallahul muwaffiq ila aqwamith tharieq. Wassalamu'alaikum Wr. Wb.",
  ].join('\n');
}

export function buildVisitasiWhatsAppMessage(params: {
  targetLembaga: string;
  tanggalVisitasi: string;
  waktu: string;
  zona: string;
  status: string;
  timVisitasi?: string[];
  rekomendasi?: string;
}): string {
  const tim = Array.isArray(params.timVisitasi) && params.timVisitasi.length > 0
    ? params.timVisitasi.join(', ')
    : 'Tim Delegasi PC IPNU-IPPNU';

  return [
    '*PEMBERITAHUAN VISITASI — CARUBAN CORE*',
    `Assalamu'alaikum Wr. Wb.,`,
    '',
    `Informasi jadwal supervisi & visitasi kelembagaan:`,
    `• *Lembaga Sasaran*: ${params.targetLembaga}`,
    `• *Tanggal & Waktu*: ${params.tanggalVisitasi} pukul ${params.waktu || '09:00'} WIB`,
    `• *Zona Pembinaan*: ${params.zona || '-'}`,
    `• *Status*: ${params.status}`,
    `• *Tim Visitasi*: ${tim}`,
    ...(params.rekomendasi ? [`• *Catatan/Rekomendasi*: ${params.rekomendasi}`] : []),
    '',
    'Mohon persiapan berkas administrasi dan kehadiran pengurus terkait.',
  ].join('\n');
}

export function buildCoreEvaluationWhatsAppMessage(params: {
  entityName: string;
  period: string;
  status: string;
  finalScore?: number;
  grade?: string;
  catatanBimbingan?: string;
}): string {
  return [
    '*EKOSISTEM CORE PK — PC IPNU & IPPNU KAB. CIREBON*',
    `Assalamu'alaikum Wr. Wb.,`,
    '',
    `Pembaruan status evaluasi & akreditasi CORE Pimpinan Komisariat:`,
    `• *Pimpinan Komisariat*: ${params.entityName}`,
    `• *Periode*: ${params.period}`,
    `• *Status Evaluasi*: *${params.status}*`,
    ...(typeof params.finalScore === 'number'
      ? [`• *Skor / Grade*: ${params.finalScore} (Grade ${params.grade || '-'})`]
      : []),
    ...(params.catatanBimbingan ? [`• *Catatan Pembimbing*: ${params.catatanBimbingan}`] : []),
    '',
    'Silakan cek rincian tindak lanjut di menu *Ekosistem CORE PK* pada Caruban Core.',
  ].join('\n');
}

export function buildAccountVerificationWhatsAppMessage(params: {
  displayName: string;
  role: string;
  banom?: string;
  tingkatanPimpinan?: string;
  asalPimpinan?: string;
  nia?: string;
}): string {
  return [
    '*VERIFIKASI AKUN — CARUBAN CORE*',
    `Assalamu'alaikum Wr. Wb. Rekan/Rekanita *${params.displayName || 'Pengguna'}*,`,
    '',
    'Akun Caruban Core Anda telah diperbarui / diverifikasi oleh Administrator:',
    `• *Hak Akses (Role)*: *${params.role}*`,
    ...(params.banom || params.tingkatanPimpinan || params.asalPimpinan
      ? [`• *Identitas Pimpinan*: ${[params.banom, params.tingkatanPimpinan, params.asalPimpinan].filter(Boolean).join(' · ')}`]
      : []),
    ...(params.nia ? [`• *NIA Terhubung*: ${params.nia}`] : []),
    '',
    'Anda kini dapat masuk kembali atau menyegarkan aplikasi untuk mengakses fitur sesuai wewenang.',
  ].join('\n');
}

export function buildAgendaWhatsAppMessage(params: {
  title: string;
  date: string;
  timeRange: string;
  location: string;
  organizer: string;
  category: string;
}): string {
  return [
    '*UNDANGAN & AGENDA KEGIATAN — CARUBAN CORE*',
    `Assalamu'alaikum Wr. Wb.,`,
    '',
    `📌 *${params.title}*`,
    `🏷️ Kategori: ${params.category}`,
    `🗓️ Tanggal: ${params.date}`,
    `⏰ Waktu: ${params.timeRange} WIB`,
    `📍 Lokasi: ${params.location}`,
    `🏛️ Penyelenggara: ${params.organizer}`,
    '',
    'Silakan konfirmasi kehadiran dan scan QR presensi melalui aplikasi Caruban Core.',
  ].join('\n');
}
