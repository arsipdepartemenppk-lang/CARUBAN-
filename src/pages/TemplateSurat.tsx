import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  FileText, Plus, Trash2, Edit3, Printer, Download, Copy, Check, Eye, 
  Shield, Search, Send, ChevronRight, ChevronLeft, ChevronDown, Star,
  FileCheck, BookOpen, X, PenTool, AlertTriangle, CheckCircle2, Lock, ShieldCheck, History, Upload,
  MapPin, Mail, Phone, Globe
} from 'lucide-react';
import { collection, addDoc, deleteDoc, doc, limit, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { useToast } from '../components/Toast';
import { useFavorites } from '../hooks/useFavorites';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { LOGO_IPNU, LOGO_IPPNU } from '../utils/pdfUtils';
import { downloadOfficialLetterPdf, resolveKopContactEntries, type KopContactKind } from '../utils/letterPdfExport';
import { resolveOfficialPaperSpec } from '../utils/letterPaperRules';
import { buildFavoriteRoute } from '../utils/favoriteNavigation';
import {
  ATTACHMENT_KIND_OPTIONS,
  createDefaultAttachmentSheet,
  inferAttachmentPresetForTemplate,
  toRomanNumeral,
  type AttachmentLayoutKind,
  type LetterAttachmentSheet,
} from '../types/letterAttachment';
import {
  isTemplateAuthorizedForRole,
  isTemplateAllowedForTier,
  filterLetterTemplates,
  pickBestDefaultTemplate,
} from '../utils/templateFilterUtils';
import { processUploadedSignatureFile } from '../utils/signatureImageUtils';
import { SignaturePadModal } from '../components/SignaturePadModal';
import { PDFPreviewModal } from '../components/PDFPreviewModal';
import { AuditTrailModal } from '../components/AuditTrailModal';
import { addLetterAuditLog } from '../services/auditLogService';
import { sendAdminNotification } from '../utils/adminNotificationService';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  isAdminOrDeveloper,
  canCreateLetterTemplate,
  getAllowedOrgTiers,
  getDefaultOrgTier,
  type OrgTier,
} from '../utils/rbac';
import { 
  KECAMATAN_CIREBON, 
  DESA_PER_KECAMATAN, 
  SEKOLAH_PER_KECAMATAN, 
  getAllDesaList, 
  getAllSekolahList,
  SchoolEntry 
} from '../data/cirebonWilayahData';

import {
  OFFICIAL_LETTER_CLASSIFICATIONS,
  CLASSIFICATION_D_OFFICIAL_NOTE,
  OFFICIAL_SPECIAL_INDEX_CODES,
  resolveSpecialCodeForOrg,
  inferSpecialCodeFromTemplate,
  buildOfficialLetterNumber,
  type LetterClassificationCode,
  type LetterCodeMode,
} from '../utils/letterNumbering';
import {
  computeDefaultMasaKhidmatPeriod,
  deriveMasaKhidmatFromDates,
  resolveEffectiveWorkspaceSkDates,
} from '../utils/pedomanIpnuIppnu';

export interface LetterTemplate {
  id: string;
  name: string;
  type: string;
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  isUniversalOrg?: boolean; // True if template adapts dynamically to IPNU / IPPNU / BERSAMA selection
  category: 'Internal' | 'Eksternal' | 'NU_Banom' | 'Kepanitiaan' | 'Dokumen' | 'SK' | 'Mandat';
  indeks: '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08';
  kodeIndeksKhusus?: string;
  subject?: string;
  body: string;
  requiresSKAuthority?: boolean; // True if template is SK issuing (only PC/Admin)
  targetRole?: 'PR' | 'PK' | 'PAC' | 'PC' | 'ALL';
  tingkat?: OrgTier;
  tingkatWewenang?: ('PC' | 'PAC' | 'PR' | 'PK')[]; // strict allowed tiers for authority
  isRapat?: boolean; // Marker for meeting templates from Cabang to Ranting & Sekolah
  keteranganWewenang?: string; // Guidance note for hierarchy rule
  createdBy?: string;
  createdAt?: string;
}

const DEFAULT_TEMPLATES: Omit<LetterTemplate, 'id'>[] = [
  // ==========================================
  // KATEGORI 1: SURAT INTERNAL ORGANISASI (KODE INDEKS: A)
  // ==========================================
  {
    name: 'Surat Keputusan (SK) Pengesahan Kepengurusan',
    type: 'Keputusan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '01',
    requiresSKAuthority: true,
    targetRole: 'PC',
    tingkatWewenang: ['PC'],
    keteranganWewenang: 'Kewenangan mutlak Pimpinan Cabang (PC). PAC, PR, dan PK tidak berwenang menerbitkan SK Pengesahan.',
    subject: 'PENGESAHAN KEPENGURUSAN PAC/PK/PR [ORG_SINGKAT]',
    body: `SURAT KEPUTUSAN
Nomor: [NOMOR_LENGKAP]

Tentang:
PENGESAHAN KEPENGURUSAN [PENERIMA_TUJUAN]
MASA KHIDMAT [MASA_KHIDMAT]

Bismillahirrohmanirrohim

[TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH], setelah:

MEMPERHATIKAN : Hasil Konferensi / Rapat Anggota [PENERIMA_TUJUAN] tanggal [HARI_TANGGAL].
MENIMBANG     : Bahwa demi kelancaran dan ketertiban roda organisasi, maka dipandang perlu untuk mengesahkan Susunan Pengurus [PENERIMA_TUJUAN] Masa Khidmat [MASA_KHIDMAT].
MENGINGAT     : 1. Peraturan Dasar (PD) dan Peraturan Rumah Tangga (PRT) [ORG_SINGKAT].
                2. Peraturan Organisasi (PO) [ORG_SINGKAT] tentang Tata Cara Pengesahan Kepengurusan.

MEMUTUSKAN

MENETAPKAN :
Pertama    : Mengesahkan Susunan Pengurus [PENERIMA_TUJUAN] Masa Khidmat [MASA_KHIDMAT] sebagaimana terlampir.
Kedua      : Mengamanatkan kepada Pengurus untuk melaksanakan tugas-tugas organisasi dengan penuh rasa tanggung jawab demi kejayaan [ORG_SINGKAT].
Ketiga     : Surat Keputusan ini berlaku sejak tanggal ditetapkan sampai berakhirnya masa khidmat, dan apabila terdapat kekeliruan di kemudian hari akan diadakan perbaikan sebagaimana mestinya.`,
  },
  {
    name: 'Surat Rekomendasi Pengesahan (SRP) Kepengurusan',
    type: 'Rekomendasi',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '06',
    tingkatWewenang: ['PAC', 'PR', 'PK'],
    keteranganWewenang: 'Diterbitkan oleh PK/PR ditujukan ke PAC, atau oleh PAC ditujukan ke PC untuk permohonan SK.',
    subject: 'PERMOHONAN REKOMENDASI PENGESAHAN KEPENGURUSAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim
Salam silaturrahim teriring doa kami sampaikan, semoga Bapak/Ibu/[SAPAAN] senantiasa dalam naungan rahmat dan hidayah Allah SWT serta sukses dalam menjalankan aktivitas sehari-hari. Aamiin.

Sehubungan dengan telah selesainya pelaksanaan Rapat Anggota / Konferensi [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] serta tersusunnya jajaran kepengurusan baru Masa Khidmat [MASA_KHIDMAT], maka dengan ini kami mengajukan Permohonan Rekomendasi Pengesahan Kepengurusan kepada Pimpinan di atasnya.

Sebagai bahan pertimbangan, bersama ini kami lampirkan:
1. Berita Acara Pemilihan Ketua & Rapat Formatur
2. Susunan Pengurus Lengkap Masa Khidmat [MASA_KHIDMAT]
3. Surat Pernyataan Kesediaan Berkhidmah

Demikian surat permohonan rekomendasi ini kami buat, atas perhatian dan pertimbangannya kami sampaikan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Pengantar Berkas LPJ / Administrasi',
    type: 'Pengantar',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '05',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT PENGANTAR PENYERAHAN BERKAS LPJ / ADMINISTRASI',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Dengan hormat, bersama ini kami sampaikan berkas Laporan Pertanggungjawaban (LPJ) / Dokumen Administrasi Resmi dari [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] untuk dipergunakan sebagaimana mestinya:

No | Jenis Berkas / Dokumen | Jumlah | Keterangan
1. | Berkas LPJ Kegiatan [AGENDA] | 1 Eksemplar | Asli & Terverifikasi
2. | Lampiran Berita Acara & Lampiran Keuangan | 1 Berkas | Lengkap

Demikian surat pengantar ini kami sampaikan, atas perhatian dan penerimaannya kami haturkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Instruksi Organisasi (Turba / Program)',
    type: 'Instruksi',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '05',
    targetRole: 'PAC',
    tingkatWewenang: ['PC', 'PAC'],
    keteranganWewenang: 'Hanya PC (ke PAC/PR/PK) dan PAC (ke PR/PK) yang berwenang mengeluarkan instruksi struktural.',
    subject: 'SURAT INSTRUKSI PELAKSANAAN PROGRAM / TURBA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. Seluruh Pimpinan [TINGKAT_PIMPINAN] [ORG_SINGKAT] Se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim teriring doa kami sampaikan, semoga [SAPAAN_JAMAK] senantiasa dalam naungan taufiq dan hidayah Allah SWT.

Berdasarkan hasil Keputusan Rapat Pleno [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], maka dengan ini kami menginstruksikan kepada seluruh jajaran pimpinan di bawahnya untuk:

1. Melaksanakan agenda [AGENDA] serentak pada tanggal [HARI_TANGGAL].
2. Memasang atribut dan bendera [ORG_SINGKAT] di wilayah masing-masing.
3. Melaporkan hasil pelaksanaan program kepada sekretariat pimpinan paling lambat 3 hari pasca kegiatan.

Demikian surat instruksi ini disampaikan untuk dilaksanakan dengan penuh rasa tanggung jawab.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Edaran Internal Organisasi',
    type: 'Edaran',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '05',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT EDARAN PENATAAN ADMINISTRASI & ANGGOTA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. Pengurus & Kader [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Diberitahukan kepada seluruh jajaran pengurus dan anggota [ORG_SINGKAT] [NAMA_WILAYAH], dalam rangka peningkatan ketertiban administrasi dan pemutakhiran data anggota Caruban CORE, bersama ini disampaikan beberapa poin penting:

1. Seluruh kader wajib melakukan registrasi ulang NIA melalui aplikasi Caruban CORE.
2. Pelaksanaan pendaftaran peserta Makesta/Lakmud dilakukan secara digital melalui fitur pendaftaran terpadu.
3. Edaran ini berlaku sejak tanggal diterbitkan.

Demikian edaran ini disampaikan untuk dipedomani bersama.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Tugas Lapangan / Pendampingan (ST)',
    type: 'Tugas',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '02',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT TUGAS PENDAMPINGAN LAPANGAN',
    body: `SURAT TUGAS
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Pimpinan [TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH], dengan ini menugaskan kepada:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Jabatan : [JABATAN]

Untuk melaksanakan Tugas Lapangan / Pendampingan Organisasi dalam rangka [AGENDA] yang diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]

Demikian surat tugas ini diberikan agar dilaksanakan dengan sungguh-sungguh dan melaporkan hasilnya setelah tugas selesai.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },
  {
    name: 'Surat Mandat Delegasi Resmi (SM - IPNU)',
    type: 'Mandat',
    organisasi: 'IPNU',
    category: 'Internal',
    indeks: '02',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT MANDAT DELEGASI RESMI',
    body: `SURAT MANDAT
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Pimpinan [TINGKAT_PIMPINAN] Ikatan Pelajar Nahdlatul Ulama [NAMA_WILAYAH], dengan ini memberikan mandat penuh kepada:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Jabatan : [JABATAN]
Alamat  : [ALAMAT_TUJUAN]

Untuk bertindak sebagai Utusan / Delegasi Resmi dalam rangka mengikuti kegiatan [AGENDA] yang diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]

Demikian surat mandat ini diberikan agar dapat dilaksanakan dengan penuh dedikasi dan tanggung jawab demi kejayaan Islam Ahlussunnah wal Jama'ah dan kemajuan organisasi IPNU.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },
  {
    name: 'Surat Mandat Delegasi Resmi (SM - IPPNU)',
    type: 'Mandat',
    organisasi: 'IPPNU',
    category: 'Internal',
    indeks: '02',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT MANDAT DELEGASI RESMI',
    body: `SURAT MANDAT
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Pimpinan [TINGKAT_PIMPINAN] Ikatan Pelajar Putri Nahdlatul Ulama [NAMA_WILAYAH], dengan ini memberikan mandat kehormatan kepada:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Jabatan : [JABATAN]
Alamat  : [ALAMAT_TUJUAN]

Untuk bertindak sebagai Utusan / Delegasi Resmi dalam rangka mengikuti kegiatan [AGENDA] yang diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]

Demikian surat mandat ini diberikan untuk dipergunakan sebagaimana mestinya dan dilaksanakan dengan sungguh-sungguh.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },
  {
    name: 'Surat Keterangan Aktif Organisasi (SKt)',
    type: 'Keterangan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '07',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    subject: 'SURAT KETERANGAN AKTIF ORGANISASI',
    body: `SURAT KETERANGAN AKTIF
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Yang bertanda tangan di bawah ini Pimpinan [TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH], menerangkan dengan sesungguhnya bahwa:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Jabatan : [JABATAN]
Alamat  : [ALAMAT_TUJUAN]

Adalah benar-benar kader / pengurus aktif pada jajaran kepengurusan [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat [MASA_KHIDMAT], memiliki rekam jejak loyalitas yang baik, serta berdedikasi tinggi terhadap persyarikatan Nahdlatul Ulama.

Surat keterangan ini diterbitkan dengan sebenarnya untuk dipergunakan sebagai kelengkapan administrasi [AGENDA].

Demikian surat keterangan ini kami buat agar dapat dipergunakan sebagaimana mestinya.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },
  {
    name: 'Surat Peringatan Disiplin Organisasi (SP 1, SP 2, SP 3)',
    type: 'Peringatan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '05',
    targetRole: 'PAC',
    tingkatWewenang: ['PC', 'PAC'],
    keteranganWewenang: 'Penegakan disiplin organisasi hanya wewenang PC dan PAC.',
    subject: 'SURAT PERINGATAN DISIPLIN ORGANISASI (SP-1)',
    body: `SURAT PERINGATAN (SP-1)
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Pimpinan [TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH], setelah mengevaluasi kinerja dan kedisiplinan organisasi, dengan ini memberikan Surat Peringatan Pertama (SP-1) kepada:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Jabatan : [JABATAN]

Atas pelanggaran disiplin organisasi berupa ketidakhadiran rapat pleno dan penelantaran program kerja tanpa alasan yang sah selama 3 bulan berturut-turut.

Diharapkan yang bersangkutan segera melakukan klarifikasi dan mengaktifkan kembali peran organisasi dalam kurun waktu 14 hari sejak surat ini diterbitkan.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },
  {
    name: 'Surat Keterangan Domisili Kesekretariatan',
    type: 'Keterangan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '07',
    tingkatWewenang: ['PC', 'PAC', 'PR'],
    keteranganWewenang: 'Diterbitkan oleh pengurus teritorial (PC, PAC, atau PR) yang memiliki sekretariat wilayah.',
    subject: 'SURAT KETERANGAN DOMISILI KESEKRETARIATAN',
    body: `SURAT KETERANGAN DOMISILI
Nomor: [NOMOR_LENGKAP]

Bismillahirrohmanirrohim

Yang bertanda tangan di bawah ini Pimpinan [TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH], menerangkan bahwa:

Nama Organisasi : [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]
Alamat Kantor   : [ALAMAT_SEKRETARIAT]
Status Bangunan : Gedung Sekretariat Bersama NU

Adalah benar berkedudukan dan beraktivitas secara aktif di alamat tersebut di atas. Surat keterangan domisili ini dibuat untuk keperluan administrasi perbankan / verifikasi instansi pemerintah.

Demikian surat keterangan ini kami buat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.

Wallahul muwaffiq ilaa aqwamith thariq`,
  },

  // ==========================================
  // KATEGORI 2: SURAT UMUM / EKSTERNAL (KODE INDEKS: B)
  // ==========================================
  {
    name: 'Surat Undangan Tokoh / Instansi Eksternal',
    type: 'Undangan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '03',
    subject: 'SURAT UNDANGAN KEGIATAN RESMI',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim teriring doa kami sampaikan, semoga Bapak/Ibu/Kiai senantiasa dalam keadaan sehat wal afiat serta sukses dalam mengemban amanah sehari-hari. Aamiin.

Sehubungan dengan akan dilaksanakannya kegiatan [PERIHAL] oleh [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], maka dengan ini kami bermaksud mengundang Bapak/Ibu/Kiai untuk berkenan hadir pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : [AGENDA]

Kehadiran Bapak/Ibu/Kiai merupakan kehormatan dan kebahagiaan yang sangat besar bagi kami seluruh pelajar NU.

Demikian undangan ini kami sampaikan, atas perhatian dan kesediaannya dihaturkan banyak terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Audiensi',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN AUDIENSI SILATURRAHIM',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim kami sampaikan, semoga Bapak/Ibu pimpinan instansi senantiasa dalam lindungan Allah SWT serta diberi kemudahan dalam menjalankan tugas pelayanan masyarakat.

Dalam rangka mempererat tali silaturrahim serta menyampaikan wawasan program kerja kepemudaan pelajar NU, kami Pengurus [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] mengajukan permohonan waktu audiensi bersama Bapak/Ibu pimpinan pada:

Hari/Tanggal : [HARI_TANGGAL] (disesuaikan dengan agenda Bapak/Ibu)
Tempat       : Kantor / Ruang Kerja [PENERIMA_TUJUAN]

Demikian permohonan audiensi ini kami sampaikan. Atas penerimaan dan perkenan waktunya kami ucapkan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Sambutan / Membuka Acara',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN SAMBUTAN DAN MEMBUKA ACARA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim teriring doa kami sampaikan, semoga Bapak/Ibu senantiasa dalam lindungan Allah SWT.

Sehubungan dengan akan digelarnya Pembukaan Acara [AGENDA] oleh [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], kami memohon dengan sangat kesediaan Bapak/Ibu untuk memberikan kata sambutan sekaligus meresmikan/membuka kegiatan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB
Tempat       : [TEMPAT]

Demikian surat permohonan ini kami buat, besar harapan kami Bapak/Ibu berkenan mengabulkan permohonan ini.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Balasan / Konfirmasi Kesediaan',
    type: 'Balasan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '05',
    subject: 'SURAT KONFIRMASI KESEDIAAN MENGHADIRI UNDANGAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Memenuhi surat undangan Saudara Nomor: [NOMOR_AGENDA] perihal [PERIHAL], dengan ini kami menyampaikan bahwa Pimpinan [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] MENYATAKAN BERSEDIA hadir dan menugaskan delegasi resmi pada acara tersebut.

Demikian konfirmasi ini kami sampaikan untuk dipergunakan sebagaimana mestinya.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Peminjaman Tempat / Gedung',
    type: 'Peminjaman',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN PEMINJAMAN GEDUNG / TEMPAT KEGIATAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim kami sampaikan, semoga Bapak/Ibu senantiasa dalam keadaan sehat dan penuh berkah.

Sehubungan dengan akan dilaksanakannya agenda [AGENDA] [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], bersama ini kami memohon izin untuk menggunakan sarana / gedung [TEMPAT] pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Penggunaan   : [AGENDA]

Kami berjanji akan menjaga kebersihan dan ketertiban fasilitas selama kegiatan berlangsung. Atas perkenan izin Bapak/Ibu kami haturkan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Peminjaman Barang & Fasilitas',
    type: 'Peminjaman',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN PEMINJAMAN SARANA & PRASARANA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Semoga Bapak/Ibu senantiasa dalam naungan taufiq Allah SWT.

Demi mendukung kelancaran kegiatan [AGENDA] yang diselenggarakan oleh [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], kami memohon pinjam sarana berupa:

1. Sound System & Wireless Mic
2. LCD Proyektor & Layar
3. Karpet / Tikar

Barang tersebut akan dipergunakan pada [HARI_TANGGAL] di [TEMPAT]. Demikian surat peminjaman ini dibuat, atas bantuan dan kedermawanan Bapak/Ibu kami sampaikan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Bantuan Dana (Donatur/Alumni)',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN BANTUAN DANA KEGIATAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Proposal
Perihal: [PERIHAL]

Yth. Bapak/Ibu/[SAPAAN] Alumni & Donatur [ORG_SINGKAT]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim teriring doa kami sampaikan, semoga Bapak/Ibu/Donatur senantiasa dilimpahkan rezeki yang berkah oleh Allah SWT.

Dalam rangka mensukseskan agenda [AGENDA] [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] dengan estimasi anggaran sebagaimana tercantum dalam proposal, kami mengetuk hati Bapak/Ibu/Donatur untuk berkenan memberikan bantuan dana donasi.

Donasi dapat disalurkan langsung atau melalui Rekening Resmi Organisasi. Atas partisipasi dan infaq terbaik Bapak/Ibu, kami ucapkan jazakumullah khairan katsiran.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Kerjasama & Sponsorship',
    type: 'Kerjasama',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN KERJASAMA MITRA SPONSORSHIP',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Proposal Sponsorship
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Dengan hormat, [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan kegiatan [AGENDA] yang melibatkan pelajar se-[NAMA_WILAYAH] pada [HARI_TANGGAL].

Sehubungan dengan hal tersebut, kami menawarkan kerjasama promosi dan sponsorship yang saling menguntungkan sebagaimana terlampir dalam proposal.

Demikian penawaran kerjasama ini kami sampaikan, besar harapan kami dapat terjalin kemitraan yang strategis.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Pemberitahuan Kegiatan Resmi',
    type: 'Pemberitahuan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '05',
    subject: 'PEMBERITAHUAN PELAKSANAAN KEGIATAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Diberitahukan dengan hormat bahwa [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan kegiatan [AGENDA] pada:

Hari/Tanggal   : [HARI_TANGGAL]
Waktu          : [WAKTU] WIB
Tempat         : [TEMPAT]
Jumlah Peserta : Sesuai daftar peserta terlampir

Surat ini disampaikan sebagai pemberitahuan resmi demi kelancaran dan keamanan bersama di lingkungan setempat.

Demikian pemberitahuan ini kami sampaikan, atas perhatian Bapak/Ibu kami ucapkan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Pengamanan (Banser / Kepolisian)',
    type: 'Pengamanan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    subject: 'PERMOHONAN BANTUAN PENGAMANAN (BANSER / KEPOLISIAN)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Dalam rangka menjaga ketertiban, keamanan, dan lalu lintas selama agenda [AGENDA] [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH], kami memohon bantuan personel pengamanan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Lokasi       : [TEMPAT]

Demikian surat permohonan ini kami sampaikan, atas kerjasama dan pengawalannya dihaturkan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },

  // ==========================================
  // KATEGORI 2B: SURAT LINGKUNGAN NU, BANOM & LEMBAGA NU (KODE INDEKS: C)
  // ==========================================
  {
    name: 'Permohonan Rekomendasi & Restu Pelantikan (PCNU / MWCNU / PRNU)',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'NU_Banom',
    indeks: '04',
    tingkatWewenang: ['PC', 'PAC', 'PR'],
    keteranganWewenang: 'Klasifikasi C ditujukan kepada pengurus NU (PCNU/MWCNU/PRNU) atau Lembaga/Banom NU.',
    subject: 'PERMOHONAN DOA RESTU & REKOMENDASI PELANTIKAN',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Susunan Pengurus
Perihal: [PERIHAL]

Kepada Yth.
[PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturahmi kami sampaikan, semoga Bapak/Ibu senantiasa dalam lindungan Allah SWT dan sukses dalam mengemban amanah Jam'iyyah Nahdlatul Ulama.

Sehubungan dengan telah selesainya Konferensi/Rapat Anggota dan tersusunnya kepengurusan [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat [MASA_KHIDMAT], maka dengan ini kami memohon doa restu, arahan, serta surat rekomendasi/pengantar pelantikan yang akan dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : [AGENDA]

Demikian permohonan ini kami sampaikan. Atas perhatian, bimbingan, dan dukungan Bapak/Ibu kami ucapkan terima kasih.

Wallahul Muwaffiq Ila Aqwamith Thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Koordinasi & Silaturahmi Banom / Lembaga NU',
    type: 'Undangan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'NU_Banom',
    indeks: '03',
    isRapat: true,
    keteranganWewenang: 'Klasifikasi C untuk undangan lintas Banom NU (GP Ansor, Fatayat, Muslimat, PMII, Pagar Nusa) & Lembaga NU.',
    subject: 'UNDANGAN KOORDINASI & SILATURAHMI BANOM NU',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Kepada Yth.
[PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Teriring doa semoga segenap pimpinan dan kader senantiasa diberikan kesehatan serta keberkahan dalam berkhidmat di Jam'iyyah Nahdlatul Ulama.

Dalam rangka memperkuat sinergi gerakan pelajar dan kaderisasi di lingkungan Nahdlatul Ulama, [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] bermaksud mengundang Bapak/Ibu/Sahabat/Rekan untuk menghadiri rapat koordinasi yang insyaAllah dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : [AGENDA]

Demikian undangan ini kami sampaikan. Besar harapan kami atas kehadiran dan partisipasi aktifnya. Atas perhatiannya diucapkan terima kasih.

Wallahul Muwaffiq Ila Aqwamith Thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Permohonan Pembina & Pengarahan (Syuriyah / Tanfidziyah NU)',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'NU_Banom',
    indeks: '04',
    keteranganWewenang: 'Klasifikasi C ditujukan kepada jajaran Syuriyah/Tanfidziyah NU atau LP Ma\'arif NU.',
    subject: 'PERMOHONAN PENGARAHAN & SAMBUTAN KEGIATAN KADERISASI',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Kepada Yth.
[PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Dengan memohon ridho Allah SWT, [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan kegiatan [AGENDA]. Guna meneguhkan khidmah ke-NU-an para pelajar dan kader, kami memohon kesediaan Bapak/Kiai untuk memberikan pengarahan/sambutan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]

Demikian surat permohonan ini kami haturkan. Atas perkenan dan bimbingan Bapak/Kiai kami ucapkan jazakumullah ahsanal jaza.

Wallahul Muwaffiq Ila Aqwamith Thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },

  // ==========================================
  // KATEGORI 3: SURAT KEPANITIAAN (KODE INDEKS KHUSUS PANITIA)
  // ==========================================
  {
    name: 'Surat Permohonan Pemateri / Fasilitator (Panitia Kaderisasi)',
    type: 'Panitia',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Kepanitiaan',
    indeks: '04',
    subject: 'PERMOHONAN PEMATERI / NARASUMBER KADERISASI',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Manual Acara & TOR
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Salam silaturrahim teriring doa kami sampaikan, semoga Bapak/Ibu/[SAPAAN] senantiasa dalam lindungan Allah SWT.

Sehubungan dengan akan dilaksanakannya Pelatihan Kaderisasi [AGENDA] Panitia Pelaksana [ORG_SINGKAT] [NAMA_WILAYAH], kami memohon kesediaan Bapak/Ibu/[SAPAAN] untuk menjadi Pemateri / Fasilitator pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB
Materi       : Sesuai Kerangka Acuan (TOR) terlampir
Tempat       : [TEMPAT]

Demikian surat permohonan ini kami sampaikan. Atas kesediaan dan ilmunya kami ucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Delegasi Peserta Kaderisasi (Makesta/Lakmud)',
    type: 'Panitia',
    organisasi: 'BERSAMA',
    category: 'Kepanitiaan',
    indeks: '03',
    tingkatWewenang: ['PC', 'PAC'],
    keteranganWewenang: 'Diterbitkan oleh PC atau PAC untuk mengundang delegasi peserta kaderisasi dari PK/PR.',
    subject: 'PERMOHONAN DELEGASI PESERTA MAKESTA / LAKMUD',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Formulir Pendaftaran
Perihal: [PERIHAL]

Yth. Ketua PK / PR / PAC IPNU & IPPNU Se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Dalam rangka pengkaderan anggota baru, Panitia Pelaksana [AGENDA] mengundang seluruh Pimpinan di bawahnya untuk mengirimkan delegasi peserta pada:

Hari/Tanggal : [HARI_TANGGAL]
Tempat       : [TEMPAT]
Kontribusi   : Sesuai ketentuan panitia

Pendaftaran peserta dilakukan melalui sistem registrasi terpadu Caruban CORE.

Demikian permohonan delegasi ini kami sampaikan, atas perhatian dan pengiriman kadernya diucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Undangan Peserta / Tamu Panitia',
    type: 'Panitia',
    organisasi: 'BERSAMA',
    isUniversalOrg: true,
    category: 'Kepanitiaan',
    indeks: '03',
    subject: 'UNDANGAN PEMBUKAAN / KEGIATAN PANITIA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Panitia Pelaksana [AGENDA] [ORG_SINGKAT] [NAMA_WILAYAH] mengundang dengan hormat kehadiran Bapak/Ibu/[SAPAAN] pada acara pembukaan yang dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB
Tempat       : [TEMPAT]

Kehadiran Bapak/Ibu/[SAPAAN_JAMAK] merupakan kehormatan bagi panitia.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Dana Proposal Panitia',
    type: 'Panitia',
    organisasi: 'BERSAMA',
    isUniversalOrg: true,
    category: 'Kepanitiaan',
    indeks: '04',
    subject: 'PERMOHONAN BANTUAN DANA PROPOSAL PANITIA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Proposal
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Dengan hormat, Panitia Pelaksana [AGENDA] [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan kegiatan kaderisasi pada [HARI_TANGGAL].

Demi kelancaran penyelenggaraan acara dan perlengkapan peserta, kami memohon bantuan infaq/donasi Bapak/Ibu/Donatur sebagaimana terlampir dalam proposal.

Atas bantuan yang diberikan, kami berdoa semoga Allah melipatgandakan rezeki Bapak/Ibu.

Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Keputusan (SK) Panitia (Kelulusan Peserta)',
    type: 'Panitia',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Kepanitiaan',
    indeks: '01',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    keteranganWewenang: 'Diterbitkan oleh Panitia Pelaksana kegiatan di semua tingkatan (PC, PAC, PR, atau PK).',
    subject: 'SK PANITIA TENTANG KELULUSAN PESERTA KADERISASI',
    body: `SURAT KEPUTUSAN PANITIA PELAKSANA
Nomor: [NOMOR_LENGKAP]

Tentang:
KELULUSAN PESERTA [AGENDA]
[TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]

MEMPERHATIKAN : Hasil penilaian presensi, ujian post-test, dan kedisiplinan peserta selama kegiatan [AGENDA].
MENETAPKAN    :
Pertama       : Menyatakan nama-nama terlampir LULUS dan sah sebagai kader [ORG_SINGKAT].
Kedua         : Keputusan ini berlaku sejak tanggal ditetapkan dan apabila terdapat kekeliruan di kemudian hari akan diadakan perbaikan sebagaimana mestinya.`,
  },

  // ==========================================
  // KATEGORI 4: LEMBAR DOKUMEN & BERITA ACARA
  // ==========================================
  {
    name: 'Berita Acara Rapat Formatur (Penyusunan Pengurus)',
    type: 'Dokumen',
    organisasi: 'BERSAMA',
    isUniversalOrg: true,
    category: 'Dokumen',
    indeks: '07',
    subject: 'BERITA ACARA RAPAT FORMATUR PENYUSUNAN PENGURUS',
    body: `BERITA ACARA RAPAT FORMATUR
[TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]

Pada hari ini [HARI_TANGGAL] bertempat di [TEMPAT], Tim Formatur Hasil Konferensi / Rapat Anggota telah menyelenggarakan Rapat Penyusunan Kepengurusan Baru Masa Khidmat [MASA_KHIDMAT].

Rapat Formatur menghasilkan kesepakatan susunan pengurus harian sebagai berikut:

1. Ketua      : [PENERIMA_TUJUAN]
2. Sekretaris : [NAMA_SEKRETARIS]
3. Bendahara  : [NAMA BENDAHARA]

Demikian Berita Acara Rapat Formatur ini dibuat dengan sebenar-benarnya untuk dipergunakan sebagai syarat penerbitan Surat Keputusan (SK).

Ditetapkan di : [KOTA]
Pada Tanggal  : [TANGGAL_HIJRIYAH] / [TANGGAL_MASEHI]

Tim Formatur:
1. Ketua Terpilih (Ketua Tim)  : ( .................... )
2. Demisioner                  : ( .................... )
3. Anggota Formatur            : ( .................... )`,
  },
  {
    name: 'Berita Acara Serah Terima Jabatan (Sertijab)',
    type: 'Dokumen',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Dokumen',
    indeks: '07',
    subject: 'BERITA ACARA SERAH TERIMA JABATAN (SERTIJAB)',
    body: `BERITA ACARA SERAH TERIMA JABATAN
[TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]

Pada hari ini [HARI_TANGGAL], kami yang bertanda tangan di bawah ini:

I.  Nama : [PENERIMA_TUJUAN] (Ketua Demisioner), selanjutnya disebut PIHAK PERTAMA.
II. Nama : [NAMA_KETUA] (Ketua Terpilih Masa Khidmat [MASA_KHIDMAT]), selanjutnya disebut PIHAK KEDUA.

PIHAK PERTAMA menyerahkan secara resmi seluruh wewenang kepemimpinan, berkas inventaris kantor, dan kas organisasi kepada PIHAK KEDUA.

Demikian Berita Acara Sertijab ini dibuat dalam keadaan sadar dan tanpa paksaan.

[KOTA], [TANGGAL_MASEHI]

PIHAK PERTAMA (Demisioner)          PIHAK KEDUA (Ketua Terpilih)

( .............................. )   ( .............................. )`,
  },
  {
    name: 'Berita Acara Pemilihan Ketua (Rapat Anggota / Konferensi)',
    type: 'Dokumen',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Dokumen',
    indeks: '07',
    subject: 'BERITA ACARA PEMILIHAN KETUA TERPILIH',
    body: `BERITA ACARA PEMILIHAN KETUA
KONFERENSI / RAPAT ANGGOTA [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]

Pada hari ini [HARI_TANGGAL], dalam Sidang Pleno Pemilihan Ketua [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] yang dihadiri oleh peserta utusan sah, diperoleh hasil pemungutan suara:

1. Calon Ketua I  : [PENERIMA_TUJUAN] ( ... Suara )
2. Calon Ketua II : [JABATAN] ( ... Suara )

Dengan demikian, Sidang Pleno menetapkan [SAPAAN] [PENERIMA_TUJUAN] sebagai KETUA TERPILIH [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat [MASA_KHIDMAT].

[KOTA], [TANGGAL_MASEHI]

Pimpinan Sidang Pleno:
Ketua Sidang : ( .................... )
Sekretaris   : ( .................... )`,
  },
  {
    name: 'Lembar Pengesahan Proposal / LPJ',
    type: 'Dokumen',
    organisasi: 'BERSAMA',
    category: 'Dokumen',
    indeks: '07',
    subject: 'LEMBAR PENGESAHAN PROPOSAL / LPJ KEGIATAN',
    body: `LEMBAR PENGESAHAN
[PERIHAL]

Naskah Proposal / Laporan Pertanggungjawaban Kegiatan [AGENDA] ini telah diperiksa dan disahkan oleh Pimpinan Organisasi pada tanggal [HARI_TANGGAL] di [KOTA].

PANITIA PELAKSANA

Ketua Panitia                      Sekretaris Panitia

( .................... )            ( .................... )

MENGETAHUI / MENGESAHKAN

Ketua IPNU [NAMA_WILAYAH]           Ketua IPPNU [NAMA_WILAYAH]

( .................... )            ( .................... )`,
  },

  // ==========================================
  // KATEGORI 5: SURAT RAPAT RESMI (CABANG HINGGA SEKOLAH & RANTING)
  // ==========================================
  {
    name: 'Undangan Rapat Pleno Cabang (PC)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PC'],
    keteranganWewenang: 'Wewenang Pimpinan Cabang (PC) untuk evaluasi program semester bersama PAC se-Kabupaten.',
    subject: 'UNDANGAN RAPAT PLENO PIMPINAN CABANG',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK]:
1. Pengurus Harian PC [ORG_SINGKAT] [NAMA_WILAYAH]
2. Pengurus Departemen, Lembaga, dan Badan PC [ORG_SINGKAT]
3. Ketua Pimpinan Anak Cabang (PAC) se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim teriring doa kami sampaikan, semoga [SAPAAN_JAMAK] senantiasa dalam limpahan taufiq, hidayah, dan inayah Allah SWT serta selalu bersemangat dalam berkhidmah di Nahdlatul Ulama.

Sehubungan dengan agenda evaluasi semester program kerja cabang serta konsolidasi kebijakan strategis organisasi, maka dengan ini Pimpinan Cabang [ORG_PANJANG] [NAMA_WILAYAH] mengundang kehadiran [SAPAAN_JAMAK] pada Rapat Pleno Cabang yang akan diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Evaluasi Kinerja Semester Pengurus Cabang
               2. Laporan Progres Kaderisasi & Database Caruban CORE PAC
               3. Sinkronisasi Program Kerja Semester Mendatang

Mengingat pentingnya agenda tersebut, kami mengharapkan kehadiran tepat waktu dengan mengenakan Seragam Resmi / Batik [ORG_SINGKAT] lengkap dengan atribut organisasi.

Demikian surat undangan ini kami sampaikan, atas perhatian dan kehadirannya kami ucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pengurus Harian PC (Cabang)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PC'],
    keteranganWewenang: 'Wewenang Pengurus Harian Cabang untuk koordinasi taktis dan disposisi persuratan.',
    subject: 'UNDANGAN RAPAT PENGURUS HARIAN PIMPINAN CABANG',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK] Jajaran Pengurus Harian
Pimpinan Cabang [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim kami sampaikan, semoga [SAPAAN_JAMAK] senantiasa diberikan kelancaran dan kemudahan dalam menjalankan amanah organisasi.

Dalam rangka menindaklanjuti disposisi persuratan masuk, pemantapan jadwal visitasi kaderisasi tingkat anak cabang, serta perumusan langkah-langkah strategis pekanan organisasi, kami mengundang kehadiran [SAPAAN_JAMAK] Pengurus Harian pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Disposisi dan Tindak Lanjut Surat Masuk
               2. Penjadwalan Turba & Visitasi Lapangan
               3. Koordinasi Isu Aktual Pendidikan dan Pelajar di Cirebon

Kehadiran [SAPAAN_JAMAK] sangat dinantikan demi kesinambungan khidmah dan ketertiban tata kelola organisasi.

Demikian undangan ini kami sampaikan, atas kerja sama dan kehadirannya dihaturkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Koordinasi Cabang (Rakorcab)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PC'],
    keteranganWewenang: 'Wewenang Pimpinan Cabang untuk konsolidasi dan koordinasi bersama PAC se-Kabupaten.',
    subject: 'UNDANGAN RAPAT KOORDINASI CABANG (RAKORCAB)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Jadwal & Agenda
Perihal: [PERIHAL]

Yth. [SAPAAN] Ketua dan Sekretaris
Pimpinan Anak Cabang (PAC) [ORG_SINGKAT] se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Puji syukur kehadirat Allah SWT atas segala limpahan rahmat-Nya. Shalawat dan salam semoga tercurah kepada Baginda Nabi Muhammad SAW.

Demi memperkokoh soliditas kepengurusan, percepatan verifikasi data anggota Caruban CORE, dan standarisasi pelaksanaan Masa Kesetiaan Anggota (Makesta) di seluruh tingkatan, Pimpinan Cabang [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan Rapat Koordinasi Cabang (Rakorcab) yang insya Allah dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Rapat Koordinasi Cabang (Rakorcab) Konsolidasi Organisasi

Ketentuan Peserta:
1. Setiap PAC mengutus 2 orang delegasi (Ketua dan Sekretaris).
2. Membawa data riil jumlah pimpinan ranting dan komisariat aktif di wilayahnya.
3. Mengenakan [SERAGAM_RESMI].

Demikian surat undangan ini kami sampaikan, atas kehadiran dan kedisiplinannya kami sampaikan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Konferensi Cabang (Konfercab)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PC'],
    keteranganWewenang: 'Forum permusyawaratan tertinggi organisasi tingkat Cabang Kabupaten Cirebon.',
    subject: 'UNDANGAN RESMI KONFERENSI CABANG (KONFERCAB)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Petunjuk Pelaksanaan
Perihal: [PERIHAL]

Yth. Pimpinan Anak Cabang (PAC), Pimpinan Ranting (PR), dan Pimpinan Komisariat (PK) [ORG_SINGKAT]
se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim teriring doa kami haturkan, semoga [SAPAAN_JAMAK] sekalian senantiasa dalam lindungan taufiq Allah SWT dalam menjalankan syiar pelajar Nahdlatul Ulama.

Mengingat berakhirnya Masa Khidmat Kepengurusan [MASA_KHIDMAT] Pimpinan Cabang [ORG_SINGKAT] [NAMA_WILAYAH], serta berdasarkan ketentuan Peraturan Dasar dan Peraturan Rumah Tangga [ORG_SINGKAT], bersama ini kami mengundang utusan resmi Pimpinan di bawahnya untuk menghadiri forum tertinggi organisasi tingkat cabang, yaitu Konferensi Cabang (Konfercab) pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Tema         : "Akselerasi Pelajar NU Menyambut Indonesia Emas Berlandaskan Aswaja"

Peserta Konfercab wajib membawa Surat Mandat Resmi dari tingkatan pimpinan masing-masing dan melakukan verifikasi presensi delegasi melalui sistem digital Caruban CORE.

Demikian surat undangan ini kami sampaikan, atas kehadiran dan partisipasinya kami haturkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pleno Anak Cabang (PAC)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PAC'],
    keteranganWewenang: 'Wewenang Pimpinan Anak Cabang (PAC) bersama PR dan PK se-Kecamatan.',
    subject: 'UNDANGAN RAPAT PLENO PIMPINAN ANAK CABANG',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK]:
1. Pengurus Harian & Departemen PAC [ORG_SINGKAT] [NAMA_WILAYAH]
2. Ketua Pimpinan Ranting (PR) Desa se-[NAMA_WILAYAH]
3. Ketua Pimpinan Komisariat (PK) Sekolah/Pesantren se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Semoga [SAPAAN_JAMAK] senantiasa dalam limpahan taufiq dan ridho Allah SWT serta senantiasa istiqomah dalam menjalankan amanah keorganisasian [ORG_SINGKAT].

Dalam rangka evaluasi program kerja triwulan tingkat kecamatan serta persiapan pelaksanaan Masa Kesetiaan Anggota (Makesta) terpadu di wilayah [NAMA_WILAYAH], kami mengundang kehadiran [SAPAAN_JAMAK] pada Rapat Pleno PAC yang akan diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Rapat Pleno Koordinasi Program & Kaderisasi se-[NAMA_WILAYAH]

Besar harapan kami [SAPAAN_JAMAK] dapat hadir tepat waktu demi keberlangsungan syiar pelajar Nahdlatul Ulama di tingkat kecamatan dan desa.

Demikian surat ini kami sampaikan, atas perhatian dan kehadirannya diucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pengurus Harian PAC (Kecamatan)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PAC'],
    keteranganWewenang: 'Wewenang Pengurus Harian PAC untuk agenda kerja dan verifikasi SRP.',
    subject: 'UNDANGAN RAPAT PENGURUS HARIAN PIMPINAN ANAK CABANG',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK] Pengurus Harian
Pimpinan Anak Cabang [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim kami sampaikan, semoga kita semua selalu dalam rahmat dan perlindungan Allah SWT.

Sehubungan dengan kebutuhan verifikasi administrasi pengesahan pengurus ranting dan komisariat baru, serta penyiapan berkas Surat Rekomendasi Pengesahan (SRP) yang akan diajukan ke Pimpinan Cabang, kami mengundang kehadiran Pengurus Harian PAC pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Pemeriksaan Berkas Rekomendasi Pengesahan (SRP) PR & PK
               2. Penataan Kas & Rencana Rutinan Diba'iyah PAC
               3. Persiapan Audiensi dengan Forkopimcam (Camat, Kapolsek, Danramil)

Demikian undangan ini kami sampaikan, atas kehadirannya dihaturkan jazakumullah khairan katsiran.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Koordinasi Anak Cabang (Rakorancab)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PAC'],
    keteranganWewenang: 'Wewenang PAC untuk koordinasi berkala bersama seluruh PR dan PK se-Kecamatan.',
    subject: 'UNDANGAN RAPAT KOORDINASI ANAK CABANG (RAKORANCAB)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN] Ketua dan Sekretaris PR serta PK [ORG_SINGKAT]
se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim kami sampaikan, semoga [SAPAAN_JAMAK] sekalian senantiasa dalam naungan inayah Allah SWT.

Pimpinan Anak Cabang [ORG_SINGKAT] [NAMA_WILAYAH] akan menyelenggarakan Rapat Koordinasi Anak Cabang (Rakorancab) guna menyelaraskan gerak langkah kaderisasi desa dan sekolah/pesantren, yang akan dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Pemetaan Basis Kaderisasi Pelajar Desa & Sekolah/Pesantren di [NAMA_WILAYAH]

Setiap Ranting dan Komisariat dimohon mengirimkan 2 orang pengurus (Ketua & Sekretaris) dengan membawa laporan tertulis perkembangan anggota di wilayahnya masing-masing.

Demikian surat undangan ini kami sampaikan, atas kehadirannya disampaikan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Konferensi Anak Cabang (Konferancab)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PAC'],
    keteranganWewenang: 'Forum permusyawaratan tertinggi organisasi tingkat Anak Cabang / Kecamatan.',
    subject: 'UNDANGAN KONFERENSI ANAK CABANG (KONFERANCAB)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Tata Tertib & Jadwal
Perihal: [PERIHAL]

Yth. Pimpinan Ranting (PR) dan Pimpinan Komisariat (PK) [ORG_SINGKAT]
se-[NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Berdasarkan amanat Peraturan Rumah Tangga [ORG_SINGKAT] terkait permusyawaratan tertinggi di tingkat kecamatan pasca berakhirnya masa khidmat, Pimpinan Anak Cabang [ORG_SINGKAT] [NAMA_WILAYAH] mengundang utusan resmi seluruh Ranting dan Komisariat untuk menghadiri Konferensi Anak Cabang (Konferancab) pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Laporan Pertanggungjawaban (LPJ) Pengurus PAC
               2. Sidang Komisi Organisasi, Kaderisasi, dan Rekomendasi
               3. Pemilihan Ketua PAC [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat Baru

Setiap pimpinan basis berhak mengutus delegasi sah yang dibuktikan dengan Surat Mandat resmi berstempel organisasi.

Demikian surat ini kami buat, atas kehadiran [SAPAAN_JAMAK] disampaikan banyak terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Anggota Ranting (Forum Tertinggi Desa)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PR'],
    keteranganWewenang: 'Musyawarah tertinggi anggota IPNU-IPPNU di tingkat desa/kelurahan.',
    subject: 'UNDANGAN RAPAT ANGGOTA RANTING [ORG_SINGKAT]',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. Seluruh Anggota dan Kader [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Puji syukur kita panjatkan ke hadirat Allah SWT atas nikmat iman, islam, dan kesehatan. Shalawat serta salam senantiasa terlimpah kepada junjungan kita Nabi Agung Muhammad SAW.

Sehubungan dengan berakhirnya masa kepengurusan Pimpinan Ranting [ORG_SINGKAT] [NAMA_WILAYAH], kami mengundang seluruh anggota pelajar dan pemuda Nahdlatul Ulama di lingkungan desa untuk menghadiri Rapat Anggota Ranting (Permusyawaratan Tertinggi Desa) yang akan diselenggarakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Laporan Pertanggungjawaban (LPJ) Pengurus Ranting
               2. Pemilihan Ketua Pimpinan Ranting [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat [MASA_KHIDMAT]
               3. Pembentukan Tim Formatur Penyusun Pengurus

Kehadiran seluruh [SAPAAN] anggota sangat menentukan masa depan kepemimpinan pelajar NU di desa kita tercinta.

Demikian undangan ini kami sampaikan, atas kehadiran [SAPAAN_JAMAK] diucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pengurus Harian Ranting (PR Desa)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PR'],
    keteranganWewenang: 'Wewenang Pengurus Harian Ranting untuk rutinan Aswaja dan kas desa.',
    subject: 'UNDANGAN RAPAT PENGURUS HARIAN RANTING',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK] Pengurus Harian [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim teriring doa semoga [SAPAAN_JAMAK] pengurus senantiasa dalam keadaan sehat wal afiat dan diberkahi Allah SWT.

Dalam rangka mematangkan rencana rutinan pembacaan Diba'iyah/Barzanji malam Jumat, pengajian Aswaja pemuda desa, serta kegiatan sosial kemasyarakatan, kami mengundang kehadiran [SAPAAN_JAMAK] Pengurus Harian Ranting pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Penataan Jadwal Rutinan Amaliyah Aswaja & Kas Ranting [NAMA_WILAYAH]

Mengingat pentingnya agenda ini untuk menjaga ghirah perjuangan di desa, kami harapkan kehadiran tepat waktu.

Demikian undangan ini kami sampaikan, terima kasih atas perhatian dan kebersamaannya.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pleno Ranting (PR Desa)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PR'],
    keteranganWewenang: 'Rapat evaluasi lengkap pengurus dan anggota ranting desa.',
    subject: 'UNDANGAN RAPAT PLENO RANTING DESA',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. Pengurus Lengkap dan Anggota [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Dengan memohon rahmat dan ridho Allah SWT, Pimpinan Ranting [ORG_SINGKAT] [NAMA_WILAYAH] mengundang seluruh jajaran pengurus dan anggota ranting dalam forum Rapat Pleno Ranting pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Evaluasi Kegiatan Keagamaan dan Kemasyarakatan Desa
               2. Kolaborasi dengan Pengurus Ranting NU & Badan Otonom Desa
               3. Persiapan Peringatan Hari Besar Islam (PHBI)

Kehadiran [SAPAAN_JAMAK] sekalian merupakan bukti nyata khidmah kita kepada agama, nusa, dan bangsa.

Demikian undangan ini kami sampaikan, atas kehadiran dan kerjasamanya kami ucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Anggota Komisariat (MAK / RAK Sekolah)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PK'],
    keteranganWewenang: 'Permusyawaratan tertinggi komisariat sekolah/pesantren/kampus.',
    subject: 'UNDANGAN RAPAT ANGGOTA KOMISARIAT (MAK)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. Seluruh Anggota Pelajar [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim teriring doa kami sampaikan, semoga [SAPAAN_JAMAK] senantiasa diberikan kemudahan dalam menuntut ilmu dan meraih prestasi yang membanggakan.

Sehubungan dengan berakhirnya masa kepengurusan komisariat, kami mengundang seluruh anggota pelajar dan santri untuk hadir pada Rapat Anggota Komisariat (Musyawarah Anggota Komisariat / MAK) yang akan dilaksanakan pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : 1. Penyampaian Laporan Pertanggungjawaban (LPJ) Pengurus Komisariat
               2. Pemilihan Ketua Pimpinan Komisariat [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat Baru
               3. Perumusan Arah Kebijakan Pelajar Aswaja di Lingkungan Lembaga

Partisipasi aktif [SAPAAN_JAMAK] sangat berharga dalam mewujudkan iklim kepemimpinan pelajar yang berakhlak mulia dan demokratis.

Demikian undangan ini kami sampaikan, atas perhatian dan kehadirannya diucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Kerja Komisariat (Rakerkom Sekolah)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PK'],
    keteranganWewenang: 'Penyusunan kalender kerja ekstrakurikuler & Makesta komisariat sekolah/pesantren.',
    subject: 'UNDANGAN RAPAT KERJA KOMISARIAT (RAKERKOM)',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Draft Program Kerja
Perihal: [PERIHAL]

Yth. Pengurus Pimpinan Komisariat [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim kami sampaikan, semoga [SAPAAN_JAMAK] pengurus komisariat senantiasa dalam bimbingan dan pertolongan Allah SWT.

Guna menyusun program kerja ekstrakurikuler kepelajaran, pendalaman akidah Ahlussunnah wal Jama'ah An-Nahdliyah, serta penyiapan kaderisasi Masa Kesetiaan Anggota (Makesta) di lingkungan sekolah/pesantren, kami mengundang kehadiran Pengurus pada Rapat Kerja Komisariat (Rakerkom) pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Pembahasan dan Pengesahan Program Kerja PK [ORG_SINGKAT] [NAMA_WILAYAH]

Setiap koordinator bidang dimohon menyiapkan rencana kegiatan beserta rancangan anggaran biaya.

Demikian undangan ini kami sampaikan, atas kehadirannya dihaturkan banyak terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Undangan Rapat Pengurus Harian PK (Sekolah / Pesantren)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PK'],
    keteranganWewenang: 'Koordinasi teknis pekanan pengurus komisariat sekolah/pesantren.',
    subject: 'UNDANGAN RAPAT PENGURUS HARIAN KOMISARIAT',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: [LAMPIRAN]
Perihal: [PERIHAL]

Yth. [SAPAAN_JAMAK] Pengurus Harian
Pimpinan Komisariat [ORG_SINGKAT] [NAMA_WILAYAH]
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Semoga [SAPAAN_JAMAK] senantiasa diberikan keteguhan iman dan kemudahan dalam menuntut ilmu di madrasah/pesantren kita tercinta.

Dalam rangka evaluasi pekanan kegiatan belajar dan organisasi, serta koordinasi teknis bersama Pembina OSIS / Waka Kesiswaan / Pengasuh Pondok Pesantren, kami mengundang kehadiran Pengurus Harian pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : Koordinasi Pekanan dan Pembagian Tugas Harian Pengurus Komisariat

Diharapkan seluruh pengurus harian dapat hadir tepat waktu tanpa meninggalkan kewajiban belajar.

Demikian undangan ini kami sampaikan, atas kehadiran [SAPAAN_JAMAK] diucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Berita Acara & Notulen Rapat Resmi Organisasi',
    type: 'Dokumen',
    organisasi: 'BERSAMA',
    isUniversalOrg: true,
    category: 'Dokumen',
    indeks: '07',
    isRapat: true,
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    keteranganWewenang: 'Dokumentasi otentik jalannya rapat dan kesepakatan musyawarah resmi di semua tingkatan.',
    subject: 'NOTULEN & BERITA ACARA RAPAT RESMI ORGANISASI',
    body: `BERITA ACARA & NOTULEN RAPAT RESMI
[TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH]

Pada hari ini [HARI_TANGGAL], bertempat di [TEMPAT], telah diselenggarakan Rapat Resmi [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] dengan rincian sebagai berikut:

I. DATA PELAKSANAAN:
1. Jenis Rapat        : [PERIHAL]
2. Waktu Pelaksanaan  : [WAKTU] WIB s/d Selesai
3. Pimpinan Sidang    : [NAMA_KETUA]
4. Notulis Rapat      : [NAMA_SEKRETARIS]
5. Jumlah Kehadiran   : [AGENDA] Peserta Sah (Daftar Hadir Terlampir)

II. HASIL DAN KEPUTUSAN MUSYAWARAH:
1. Seluruh peserta rapat menyetujui laporan pelaksanaan program yang telah berjalan.
2. Menyepakati rencana agenda strategis keorganisasian berikutnya sebagaimana dituangkan dalam jadwal kerja.
3. Mengamanatkan kepada Pengurus Harian untuk menindaklanjuti keputusan rapat ini sesuai ketentuan Pedoman Administrasi yang berlaku.

Demikian Berita Acara dan Notulen Rapat ini dibuat dengan sesungguhnya untuk dipergunakan sebagai dokumen otentik organisasi.

[KOTA], [TANGGAL_MASEHI]

Pimpinan Sidang / Rapat,

Ketua / Pimpinan Sidang             Sekretaris / Notulis Rapat

( .............................. )   ( .............................. )`,
  },
  {
    name: 'Surat Rekomendasi Penerbitan SK PR/PK (PAC ke PC)',
    type: 'Rekomendasi',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '06',
    kodeIndeksKhusus: 'SRP',
    tingkatWewenang: ['PAC'],
    keteranganWewenang: 'Kewenangan khusus Pimpinan Anak Cabang (PAC) menerbitkan rekomendasi pengesahan PR/PK kepada Pimpinan Cabang (PC).',
    subject: 'REKOMENDASI PENERBITAN SK PENGESAHAN PR / PK',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Berkas Pengajuan Pengesahan
Perihal: [PERIHAL]

Yth. Pimpinan Cabang (PC) [ORG_SINGKAT] Kabupaten Cirebon
di Tempat

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Salam silaturrahim kami sampaikan, semoga [SAPAAN_JAMAK] pengurus cabang senantiasa diberi kekuatan dan keberkahan dalam berkhidmat.

Setelah meneliti serta memverifikasi kelengkapan berkas Berita Acara Rapat Anggota dan Susunan Pengurus [PENERIMA_TUJUAN] Masa Khidmat [MASA_KHIDMAT], maka dengan ini [TINGKAT_PIMPINAN] [ORG_SINGKAT] [NAMA_WILAYAH] memberikan REKOMENDASI untuk diterbitkannya Surat Keputusan (SK) Pengesahan Kepengurusan yang dimaksud.

Demikian surat rekomendasi ini kami terbitkan untuk dipergunakan sebagaimana mestinya.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Surat Permohonan Izin Kegiatan & Dispensasi Siswa (PK Sekolah)',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    tingkatWewenang: ['PK'],
    keteranganWewenang: 'Khusus Pimpinan Komisariat (PK) kepada Kepala Sekolah/Madrasah, Waka Kesiswaan, atau Pengasuh Pesantren.',
    subject: 'PERMOHONAN IZIN KEGIATAN & DISPENSASI PELAJAR',
    body: `Nomor: [NOMOR_LENGKAP]
Lampiran: 1 Lembar Daftar Nama Peserta
Perihal: [PERIHAL]

Yth. [PENERIMA_TUJUAN]
[ALAMAT_TUJUAN]

Assalamu'alaikum Warahmatullahi Wabarakatuh
Bismillahirrahmanirrahim

Dengan hormat, dalam rangka pelaksanaan program kerja Pimpinan Komisariat [ORG_SINGKAT] [NAMA_WILAYAH] Masa Khidmat [MASA_KHIDMAT], kami bermaksud memohon izin pelaksanaan kegiatan sekaligus dispensasi jam belajar bagi pengurus/kader pelajar pada:

Hari/Tanggal : [HARI_TANGGAL]
Waktu        : [WAKTU] WIB s/d Selesai
Tempat       : [TEMPAT]
Agenda       : [AGENDA]

Kami berkomitmen menjaga ketertiban, nama baik madrasah/sekolah, serta melaksanakan tugas akademik susulan sesuai ketentuan lembaga.

Demikian surat permohonan ini kami sampaikan, atas perkenan dan dukungan Bapak/Ibu kami ucapkan terima kasih.

Wallahul muwaffiq ilaa aqwamith thariq
Wassalamu'alaikum Warahmatullahi Wabarakatuh`,
  },
  {
    name: 'Sertifikat / Piagam Penghargaan Kaderisasi',
    type: 'Sertifikat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Dokumen',
    indeks: '07',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
    keteranganWewenang: 'Format piagam/sertifikat resmi kaderisasi (ukuran kertas standar A4 Landscape).',
    subject: 'SERTIFIKAT PENGHARGAAN PESERTA KEGIATAN',
    body: `SERTIFIKAT PENGHARGAAN
Nomor: [NOMOR_LENGKAP]

Diberikan kepada:

Nama    : [PENERIMA_TUJUAN]
NIA     : [NIA]
Utusan  : [ALAMAT_TUJUAN]

Atas partisipasi aktif dan dedikasinya sebagai [JABATAN] pada kegiatan [AGENDA] yang diselenggarakan oleh [TINGKAT_PIMPINAN] [ORG_PANJANG] [NAMA_WILAYAH] pada tanggal [HARI_TANGGAL] di [TEMPAT].

Semoga ilmu dan pengalaman berorganisasi yang diperoleh menjadi amal jariyah serta bermanfaat bagi agama, bangsa, dan Nahdlatul Ulama.`,
  }
];

export const TemplateSurat: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, role: userRole, userData } = useFirebase();
  const {
    activeWorkspace,
    capability: workspaceCapability,
    recordWorkspaceAudit,
  } = useWorkspace();
  const { showToast } = useToast();
  const { favorites, isFavorite, toggleFavorite } = useFavorites();
  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<LetterTemplate | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [copied, setCopied] = useState(false);
  const handledOpenTemplateIdRef = useRef<string | null>(null);

  const templateFavoriteCount = React.useMemo(
    () => favorites.filter((f) => f.type === 'template_surat').length,
    [favorites]
  );

  const wsLockedTier: OrgTier | null = React.useMemo(() => {
    if (!workspaceCapability.isWorkspaceMode || !activeWorkspace) return null;
    return (activeWorkspace.tingkatan === 'PAR' ? 'PR' : activeWorkspace.tingkatan) as OrgTier;
  }, [workspaceCapability.isWorkspaceMode, activeWorkspace]);

  // User Authority Level strictly aligned with Firestore users/{uid}.role OR active Ruang Kerja Pimpinan
  const isDeveloperRole = (userRole || '').toLowerCase() === 'developer';
  const canEditOrDeleteTemplates = isAdminOrDeveloper(userRole);
  const canCreateCustomTemplate = isDeveloperRole
    ? true
    : workspaceCapability.isWorkspaceMode
      ? workspaceCapability.canManageLettersLockedTier
      : canCreateLetterTemplate(userRole);

  const userLevel = React.useMemo<'ADMIN' | 'PC' | 'PAC' | 'PK' | 'PR' | 'READONLY'>(() => {
    if (canEditOrDeleteTemplates) return 'ADMIN';
    if (workspaceCapability.isWorkspaceMode && wsLockedTier) {
      if (!workspaceCapability.canManageLettersLockedTier) {
        return 'READONLY';
      }
      return wsLockedTier;
    }
    const roleUpper = (userRole || '').toUpperCase();
    if (roleUpper === 'ADMIN' || roleUpper === 'DEVELOPER') return 'ADMIN';
    if (roleUpper === 'PC') return 'PC';
    if (roleUpper === 'PAC') return 'PAC';
    if (roleUpper === 'PK') return 'PK';
    if (roleUpper === 'PR') return 'PR';
    return 'READONLY';
  }, [userRole, canEditOrDeleteTemplates, workspaceCapability.isWorkspaceMode, workspaceCapability.canManageLettersLockedTier, wsLockedTier]);

  // Allowed Level Presets for current user (strictly locked in Workspace mode, except Admin/Developer)
  const allowedPresets = React.useMemo<OrgTier[]>(() => {
    if (canEditOrDeleteTemplates) {
      return getAllowedOrgTiers(userRole);
    }
    if (workspaceCapability.isWorkspaceMode && wsLockedTier) {
      return workspaceCapability.canManageLettersLockedTier ? [wsLockedTier] : [];
    }
    return getAllowedOrgTiers(userRole);
  }, [userRole, canEditOrDeleteTemplates, workspaceCapability.isWorkspaceMode, workspaceCapability.canManageLettersLockedTier, wsLockedTier]);
  const defaultUserTier = wsLockedTier || getDefaultOrgTier(userRole);

  // Filter states for PR & PK Dropdowns across 40 Kecamatans
  const [selectedKecamatanPr, setSelectedKecamatanPr] = useState<string>('SEMUA');
  const [selectedKecamatanPk, setSelectedKecamatanPk] = useState<string>('SEMUA');
  const [selectedJenjangPk, setSelectedJenjangPk] = useState<'Semua' | 'SLTP' | 'SLTA'>('Semua');

  // Filter category & tier states
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | 'Favorite' | 'Rapat' | 'Internal' | 'Eksternal' | 'NU_Banom' | 'Kepanitiaan' | 'Dokumen'>('Semua');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'PC' | 'PAC' | 'PR' | 'PK'>(() =>
    isAdminOrDeveloper(userRole) ? 'ALL' : getDefaultOrgTier(userRole)
  );
  const [strictHierarchyMode, setStrictHierarchyMode] = useState(true);

  // 1. Organisasi & Template
  const [selectedOrgChoice, setSelectedOrgChoice] = useState<'IPNU' | 'IPPNU' | 'BERSAMA'>('IPNU');

  // Helper parse ISO YYYY-MM-DD safely in local time (avoid UTC off-by-one)
  const parseLocalDate = (dateStr?: string) => {
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return dateStr ? new Date(dateStr) : new Date();
  };

  const formatHijriDate = (dateStr?: string) => {
    const d = parseLocalDate(dateStr);
    if (isNaN(d.getTime())) return '27 Jumadil Awal 1448 H';
    const locales = ['id-ID-u-ca-islamic-umalqura', 'id-ID-u-ca-islamic', 'en-US-u-ca-islamic-umalqura'];
    const hijriMonths = [
      'Muharram', 'Shafar', 'Rabiul Awal', 'Rabiul Akhir',
      'Jumadil Awal', 'Jumadil Akhir', 'Rajab', "Sya'ban",
      'Ramadhan', 'Syawal', "Dzulqa'dah", 'Dzulhijjah'
    ];
    for (const loc of locales) {
      try {
        const parts = new Intl.DateTimeFormat(loc, {
          day: 'numeric',
          month: 'numeric',
          year: 'numeric',
        }).formatToParts(d);
        const day = parts.find(p => p.type === 'day')?.value;
        const monthNum = parseInt(parts.find(p => p.type === 'month')?.value || '', 10);
        const year = parts.find(p => p.type === 'year')?.value?.replace(/\D/g, '');
        if (day && monthNum >= 1 && monthNum <= 12 && year) {
          return `${day} ${hijriMonths[monthNum - 1]} ${year} H`;
        }
      } catch {
        // Fallback to next Islamic calendar locale
      }
    }
    return '27 Jumadil Awal 1448 H';
  };

  // Tingkat Kepengurusan & Wilayah
  const [tingkatPimpinan, setTingkatPimpinan] = useState('PIMPINAN CABANG');
  const [namaWilayah, setNamaWilayah] = useState('KABUPATEN CIREBON');
  const [kodeTingkat, setKodeTingkat] = useState<'PC' | 'PAC' | 'PK' | 'PR'>('PC');
  const [kodeWilayah, setKodeWilayah] = useState('10.20');
  const [masaKhidmat, setMasaKhidmat] = useState(() => computeDefaultMasaKhidmatPeriod('PC'));
  const [periodisasi, setPeriodisasi] = useState('XX');

  // 2. Penomoran & Tanggal
  const [tanggalPenerbitan, setTanggalPenerbitan] = useState(new Date().toISOString().slice(0, 10));
  const [kotaPenerbitan, setKotaPenerbitan] = useState('Cirebon');
  const [tanggalHijriyah, setTanggalHijriyah] = useState(() => formatHijriDate(new Date().toISOString().slice(0, 10)));
  const [hijriManuallyEdited, setHijriManuallyEdited] = useState(false);
  const [nomorUrut, setNomorUrut] = useState('048');
  const [nomorAgenda, setNomorAgenda] = useState('048/AG-PC/2026');
  const [klasifikasi, setKlasifikasi] = useState<LetterClassificationCode>('A');
  const [indeksSurat, setIndeksSurat] = useState('03');
  const [kodeMode, setKodeMode] = useState<LetterCodeMode>('UMUM');
  const [kodeKhusus, setKodeKhusus] = useState('SK');
  const [manualNomorSurat, setManualNomorSurat] = useState('');

  // Panitia Mode Toggle & Fields
  const [isPanitiaMode, setIsPanitiaMode] = useState(false);
  const [namaAcaraPanitia, setNamaAcaraPanitia] = useState('MAKESTA');
  const [namaKetuaPanitia, setNamaKetuaPanitia] = useState('');
  const [namaSekretarisPanitia, setNamaSekretarisPanitia] = useState('');
  const [sigKetuaPanitia, setSigKetuaPanitia] = useState<string | null>(null);
  const [sigSekretarisPanitia, setSigSekretarisPanitia] = useState<string | null>(null);

  // 3. Isi Surat & Lampiran Multi-Halaman
  const [editableBodyText, setEditableBodyText] = useState('');
  const [attachments, setAttachments] = useState<LetterAttachmentSheet[]>([]);
  const [newAttachmentKind, setNewAttachmentKind] = useState<AttachmentLayoutKind>('dokumen_teks');
  const [stempelUrl, setStempelUrl] = useState<string | null>(null);
  const [perihal, setPerihal] = useState('UNDANGAN RAPAT KOORDINASI CABANG (RAKORCAB)');
  const [lampiran, setLampiran] = useState('-');
  const [penerimaTujuan, setPenerimaTujuan] = useState('');
  const [alamatTujuan, setAlamatTujuan] = useState('');
  const [hariTanggalKegiatan, setHariTanggalKegiatan] = useState('');
  const [waktuKegiatan, setWaktuKegiatan] = useState('');
  const [tempatKegiatan, setTempatKegiatan] = useState('');
  const [agendaSurat, setAgendaSurat] = useState('');
  const [niaPihak, setNiaPihak] = useState('');
  const [jabatanPihak, setJabatanPihak] = useState('');

  // 4. Kop & Penandatanganan
  const [alamatSekretariat, setAlamatSekretariat] = useState('Gedung PCNU Kab. Cirebon Jl. R. Dewi Sartika No. 09 Sumber 45611');
  const [noHpKop, setNoHpKop] = useState('');
  const [kontakWebsite, setKontakWebsite] = useState('Email: pcipnucirebon@gmail.com');
  const [isMengetahuiMode, setIsMengetahuiMode] = useState<boolean>(false);
  const [showBersamaSekretaris, setShowBersamaSekretaris] = useState<boolean>(false);
  const [namaKetua, setNamaKetua] = useState('');
  const [niaKetua, setNiaKetua] = useState('');
  const [namaSekretaris, setNamaSekretaris] = useState('');
  const [niaSekretaris, setNiaSekretaris] = useState('');

  // Signatures for IPPNU in Bersama
  const [namaKetuaIppnu, setNamaKetuaIppnu] = useState('');
  const [niaKetuaIppnu, setNiaKetuaIppnu] = useState('');
  const [namaSekretarisIppnu, setNamaSekretarisIppnu] = useState('');
  const [niaSekretarisIppnu, setNiaSekretarisIppnu] = useState('');

  // Digital Signatures Base64 images
  const [sigKetua, setSigKetua] = useState<string | null>(null);
  const [sigSekretaris, setSigSekretaris] = useState<string | null>(null);
  const [sigKetuaIppnu, setSigKetuaIppnu] = useState<string | null>(null);
  const [sigSekretarisIppnu, setSigSekretarisIppnu] = useState<string | null>(null);

  // Modals & Clean Stepper UI state
  const [editorStep, setEditorStep] = useState<1 | 2 | 3 | 4>(1);
  const [showKopAdvanced, setShowKopAdvanced] = useState(false);
  const [showNumberAdvanced, setShowNumberAdvanced] = useState(false);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [pedomanModal, setPedomanModal] = useState<'IPNU' | 'IPPNU' | null>(null);
  const [isPDFPreviewOpen, setIsPDFPreviewOpen] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [signatureModalTarget, setSignatureModalTarget] = useState<'ketua' | 'sekretaris' | 'ketuaIppnu' | 'sekretarisIppnu' | 'ketuaPanitia' | 'sekretarisPanitia' | null>(null);
  const [uploadingSigTarget, setUploadingSigTarget] = useState<'ketua' | 'sekretaris' | 'ketuaIppnu' | 'sekretarisIppnu' | 'ketuaPanitia' | 'sekretarisPanitia' | null>(null);
  const [isSaveTemplateModalOpen, setIsSaveTemplateModalOpen] = useState(false);
  const [isSavingCustomTemplate, setIsSavingCustomTemplate] = useState(false);
  const [customTplForm, setCustomTplForm] = useState<{
    name: string;
    type: string;
    organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
    category: 'Internal' | 'Eksternal' | 'NU_Banom' | 'Kepanitiaan' | 'Dokumen' | 'SK' | 'Mandat';
    indeks: '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08';
    tingkat: OrgTier;
    subject: string;
    body: string;
  }>({
    name: '',
    type: 'Kustom',
    organisasi: 'IPNU',
    category: 'Internal',
    indeks: '03',
    tingkat: defaultUserTier,
    subject: '',
    body: '',
  });

  const printRef = useRef<HTMLDivElement>(null);
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [previewSheetHeight, setPreviewSheetHeight] = useState(1123);

  // Auto-sync Hijriyah date when Masehi date changes (unless manually customized)
  useEffect(() => {
    if (!hijriManuallyEdited) {
      setTanggalHijriyah(formatHijriDate(tanggalPenerbitan));
    }
  }, [tanggalPenerbitan, hijriManuallyEdited]);

  // Preset switch for tingkat kepengurusan (PC, PAC, PK, PR)
  const applyLevelPreset = (lvl: 'PC' | 'PAC' | 'PK' | 'PR') => {
    setTierFilter(lvl);
    setMasaKhidmat(computeDefaultMasaKhidmatPeriod(lvl));
    if (lvl === 'PC') {
      setTingkatPimpinan('PIMPINAN CABANG');
      setNamaWilayah('KABUPATEN CIREBON');
      setKodeTingkat('PC');
      setKodeWilayah('10.20');
      setAlamatSekretariat('Gedung PCNU Kab. Cirebon Jl. R. Dewi Sartika No. 09 Sumber 45611');
      setNoHpKop('');
      setKontakWebsite('Email: pcipnucirebon@gmail.com');
      setNomorAgenda('048/AG-PC/2026');
    } else if (lvl === 'PAC') {
      setTingkatPimpinan('PIMPINAN ANAK CABANG');
      setNamaWilayah('KECAMATAN PALIMANAN');
      setKodeTingkat('PAC');
      setKodeWilayah('10.20.01');
      setAlamatSekretariat('Jl. Raya Palimanan No. 12, Cirebon');
      setNoHpKop('');
      setKontakWebsite('Email: pacipnupalimanan@gmail.com');
      setNomorAgenda('048/AG-PAC/2026');
    } else if (lvl === 'PK') {
      setTingkatPimpinan('PIMPINAN KOMISARIAT');
      setNamaWilayah('MA MA\'ARIF CIREBON');
      setKodeTingkat('PK');
      setKodeWilayah('10.20.01.01');
      setAlamatSekretariat('Kompleks Perguruan Ma\'arif Cirebon');
      setNoHpKop('');
      setKontakWebsite('');
      setNomorAgenda('048/AG-PK/2026');
    } else if (lvl === 'PR') {
      setTingkatPimpinan('PIMPINAN RANTING');
      setNamaWilayah('DESA KEDAWUNG');
      setKodeTingkat('PR');
      setKodeWilayah('10.20.02.01');
      setAlamatSekretariat('Sekretariat Bersama PR IPNU-IPPNU Desa Kedawung');
      setNoHpKop('');
      setKontakWebsite('');
      setNomorAgenda('048/AG-PR/2026');
    }

    if (strictHierarchyMode && templates.length > 0 && selectedTemplate && !isTemplateAllowedForTier(selectedTemplate, lvl)) {
      const replacement = pickBestDefaultTemplate(templates, {
        userLevel,
        allowedPresets,
        activeKodeTingkat: lvl,
        selectedOrgChoice,
      });
      if (replacement) {
        handleSelectTemplate(replacement);
      }
    }
  };

  // Auto-align Preset and tierFilter on initial load, role update, or Workspace switch
  useEffect(() => {
    if (workspaceCapability.isWorkspaceMode && activeWorkspace && wsLockedTier) {
      applyLevelPreset(wsLockedTier);
      const resolvedWsDates = resolveEffectiveWorkspaceSkDates({
        tglMulaiSk: activeWorkspace.tgl_mulai_sk,
        tglBerakhirSk: activeWorkspace.tgl_berakhir_sk,
        tingkatan: activeWorkspace.tingkatan,
      });
      setMasaKhidmat(
        deriveMasaKhidmatFromDates(
          resolvedWsDates.tglMulaiSk || activeWorkspace.tgl_mulai_sk,
          resolvedWsDates.effectiveEndDate || activeWorkspace.tgl_berakhir_sk,
          wsLockedTier
        )
      );
      setSelectedOrgChoice(activeWorkspace.banom);
      setNamaWilayah(activeWorkspace.nama_lembaga.toUpperCase());
      if (activeWorkspace.koordinat_gps?.alamat) {
        setAlamatSekretariat(activeWorkspace.koordinat_gps.alamat);
      }
      setTierFilter(wsLockedTier);
      return;
    }

    const defaultLvl = allowedPresets[0] || 'PR';
    if (userLevel !== 'ADMIN') {
      if (!allowedPresets.includes(kodeTingkat)) {
        applyLevelPreset(defaultLvl);
      } else {
        setTierFilter((prev) => (prev === 'ALL' || !allowedPresets.includes(prev) ? defaultLvl : prev));
      }
    }
  }, [userLevel, allowedPresets, workspaceCapability.isWorkspaceMode, activeWorkspace?.id, wsLockedTier]);

  // Keep selectedTemplate aligned with user tier & authority under strict hierarchy
  useEffect(() => {
    if (templates.length === 0 || !strictHierarchyMode || userLevel === 'READONLY') return;
    const currentValid =
      selectedTemplate &&
      isTemplateAuthorizedForRole(selectedTemplate, userLevel, allowedPresets) &&
      isTemplateAllowedForTier(selectedTemplate, kodeTingkat);
    if (!currentValid) {
      const best = pickBestDefaultTemplate(templates, {
        userLevel,
        allowedPresets,
        activeKodeTingkat: kodeTingkat,
        selectedOrgChoice,
      });
      if (best && best.id !== selectedTemplate?.id) {
        handleSelectTemplate(best);
      }
    }
  }, [templates, userLevel, allowedPresets, kodeTingkat, strictHierarchyMode]);

  useEffect(() => {
    const q = query(collection(db, 'letterTemplates'), orderBy('name', 'asc'), limit(300));
    const unsub = onSnapshot(q, (snapshot) => {
      const dbTemplates = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as LetterTemplate));
      const combined = [
        ...DEFAULT_TEMPLATES.map((t, idx) => ({ id: `default-${idx}`, ...t })),
        ...dbTemplates
      ];
      setTemplates(combined);
      if (!selectedTemplate && combined.length > 0) {
        const best = pickBestDefaultTemplate(combined, {
          userLevel,
          allowedPresets,
          activeKodeTingkat: kodeTingkat,
          selectedOrgChoice,
        });
        if (best) handleSelectTemplate(best);
      }
    }, (err) => {
      console.warn('Load letter templates notice:', err);
      const defaults = DEFAULT_TEMPLATES.map((t, idx) => ({ id: `default-${idx}`, ...t }));
      setTemplates(defaults);
      if (!selectedTemplate && defaults.length > 0) {
        const best = pickBestDefaultTemplate(defaults, {
          userLevel,
          allowedPresets,
          activeKodeTingkat: kodeTingkat,
          selectedOrgChoice,
        });
        if (best) handleSelectTemplate(best);
      }
    });

    return () => unsub();
  }, []);

  // Keep recommended attachment layout aligned with the currently selected template
  useEffect(() => {
    setNewAttachmentKind(inferAttachmentPresetForTemplate(selectedTemplate));
  }, [selectedTemplate?.id]);

  // Sync Lampiran metadata field automatically when adding/removing attachment sheets
  useEffect(() => {
    setLampiran((prev) => {
      const clean = String(prev || '').trim();
      const isAutoCount = clean === '' || clean === '-' || /^\d+\s+Lembar$/i.test(clean);
      if (!isAutoCount) return prev;
      return attachments.length > 0 ? `${attachments.length} Lembar` : '-';
    });
  }, [attachments.length]);

  // Auto-open starred or deep-linked template (?open=<templateId>)
  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId) {
      handledOpenTemplateIdRef.current = null;
      return;
    }
    if (handledOpenTemplateIdRef.current === openId || templates.length === 0) return;
    const found = templates.find((t) => t.id === openId);
    if (!found) return;

    handledOpenTemplateIdRef.current = openId;
    if (isTemplateAuthorizedForRole(found, userLevel, allowedPresets)) {
      if (
        strictHierarchyMode &&
        found.tingkatWewenang &&
        !found.tingkatWewenang.includes(kodeTingkat)
      ) {
        const matchingTier = allowedPresets.find((t) => found.tingkatWewenang?.includes(t));
        if (matchingTier) {
          applyLevelPreset(matchingTier);
        }
      }
      handleSelectTemplate(found);
    } else {
      setSelectedTemplate(found);
      setEditableBodyText(found.body);
      if (found.subject) setPerihal(found.subject);
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('open');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams, templates, userLevel, allowedPresets, kodeTingkat, strictHierarchyMode]);

  const formatMasehiDate = (dateStr: string) => {
    try {
      const d = parseLocalDate(dateStr);
      return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  // Generate Official Pedoman Persuratan Konbes 2024 Numbers via shared helper
  const buildLetterNumber = (
    org: 'IPNU' | 'IPPNU' | 'BERSAMA',
    panitia: boolean,
    acara: string,
    noUrutVal: string,
    tingkatVal: string,
    klasVal: LetterClassificationCode,
    indeksVal: string,
    modeVal: LetterCodeMode,
    khususVal: string,
    periodisasiVal: string,
    tglVal: string
  ) => {
    return buildOfficialLetterNumber({
      organisasi: org,
      isPanitiaMode: panitia,
      namaAcaraPanitia: acara,
      nomorUrut: noUrutVal,
      kodeTingkat: tingkatVal,
      klasifikasi: klasVal,
      indeksSurat: indeksVal,
      codeMode: modeVal,
      kodeKhusus: khususVal,
      periodisasi: periodisasiVal,
      tanggalPenerbitan: tglVal,
    });
  };

  const currentComputedNumber = buildLetterNumber(
    selectedOrgChoice,
    isPanitiaMode,
    namaAcaraPanitia,
    nomorUrut,
    kodeTingkat,
    klasifikasi,
    indeksSurat,
    kodeMode,
    kodeKhusus,
    periodisasi,
    tanggalPenerbitan
  );

  const currentLetterNumber = manualNomorSurat.trim()
    ? manualNomorSurat.trim()
    : currentComputedNumber;

  const orgSingkatLabel = selectedOrgChoice === 'BERSAMA' ? 'IPNU-IPPNU' : selectedOrgChoice;
  const orgPanjangLabel =
    selectedOrgChoice === 'IPPNU'
      ? 'Ikatan Pelajar Putri Nahdlatul Ulama'
      : selectedOrgChoice === 'BERSAMA'
      ? 'Ikatan Pelajar Nahdlatul Ulama dan Ikatan Pelajar Putri Nahdlatul Ulama'
      : 'Ikatan Pelajar Nahdlatul Ulama';

  const getComputedLetterBody = () => {
    if (!selectedTemplate && !editableBodyText) return '';
    let body = editableBodyText || selectedTemplate?.body || '';

    const sapaanTunggal =
      selectedOrgChoice === 'IPPNU' ? 'Rekanita' : selectedOrgChoice === 'BERSAMA' ? 'Rekan/Rekanita' : 'Rekan';
    const sapaanJamak =
      selectedOrgChoice === 'IPPNU' ? 'Rekanita-rekanita' : selectedOrgChoice === 'BERSAMA' ? 'Rekan-rekanita' : 'Rekan-rekan';
    const seragamResmi =
      selectedOrgChoice === 'IPPNU'
        ? 'Jas Resmi IPPNU'
        : selectedOrgChoice === 'BERSAMA'
        ? 'Jas Resmi IPNU-IPPNU'
        : 'Jas Resmi IPNU dan berpeci hitam';
    const resolvedPerihal = (perihal || '').replace(/\[ORG_SINGKAT\]/g, orgSingkatLabel);

    body = body.replace(/\[NOMOR_LENGKAP\]/g, currentLetterNumber);
    body = body.replace(/\[NOMOR_LENGKAP_BERSAMA\]/g, currentLetterNumber);
    body = body.replace(/\[NOMOR_AGENDA\]/g, nomorAgenda);
    body = body.replace(/\[PERIHAL\]/g, resolvedPerihal);
    body = body.replace(/\[LAMPIRAN\]/g, lampiran);
    body = body.replace(/\[PENERIMA_TUJUAN\]/g, penerimaTujuan || '[TUJUAN_SURAT]');
    body = body.replace(/\[ALAMAT_TUJUAN\]/g, alamatTujuan || '[ALAMAT_TUJUAN]');
    body = body.replace(/\[HARI_TANGGAL\]/g, hariTanggalKegiatan || '[HARI_TANGGAL]');
    body = body.replace(/\[WAKTU\]/g, waktuKegiatan || '[WAKTU]');
    body = body.replace(/\[TEMPAT\]/g, tempatKegiatan || '[TEMPAT]');
    body = body.replace(/\[AGENDA\]/g, agendaSurat || '[AGENDA]');
    body = body.replace(/\[NIA\]/g, niaPihak || '[NIA]');
    body = body.replace(/\[JABATAN\]/g, jabatanPihak || '[JABATAN]');
    body = body.replace(/\[TINGKAT_PIMPINAN\]/g, tingkatPimpinan);
    body = body.replace(/\[NAMA_WILAYAH\]/g, namaWilayah);
    body = body.replace(/\[ALAMAT_SEKRETARIAT\]/g, alamatSekretariat);
    body = body.replace(/\[KOTA\]/g, kotaPenerbitan);
    body = body.replace(/\[TANGGAL_MASEHI\]/g, formatMasehiDate(tanggalPenerbitan));
    body = body.replace(/\[TANGGAL_HIJRIYAH\]/g, tanggalHijriyah);
    body = body.replace(
      /\[MASA_KHIDMAT\]/g,
      masaKhidmat || computeDefaultMasaKhidmatPeriod(kodeTingkat)
    );
    body = body.replace(/\[ORG_SINGKAT\]/g, orgSingkatLabel);
    body = body.replace(/\[ORG_PANJANG\]/g, orgPanjangLabel);
    body = body.replace(/\[SAPAAN\]/g, sapaanTunggal);
    body = body.replace(/\[SAPAAN_JAMAK\]/g, sapaanJamak);
    body = body.replace(/\[SERAGAM_RESMI\]/g, seragamResmi);
    body = body.replace(/\[NAMA_KETUA\]/g, namaKetua || '[NAMA_KETUA]');
    body = body.replace(/\[NAMA_SEKRETARIS\]/g, namaSekretaris || '[NAMA_SEKRETARIS]');

    return body;
  };

  const sheetFontClass = selectedOrgChoice === 'IPPNU' ? 'font-serif' : 'font-sans';

  const renderKopContactIcon = (kind: KopContactKind) => {
    const colorClass = selectedOrgChoice === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]';
    const cls = cn('w-[9px] h-[9px] shrink-0', colorClass);
    if (kind === 'address') return <MapPin className={cls} aria-hidden="true" />;
    if (kind === 'phone') return <Phone className={cls} aria-hidden="true" />;
    if (kind === 'email') return <Mail className={cls} aria-hidden="true" />;
    return <Globe className={cls} aria-hidden="true" />;
  };

  const renderKopContactStack = (fontClass: string) => {
    const entries = resolveKopContactEntries({
      alamatSekretariat,
      noHpKop,
      kontakWebsite,
    });

    return (
      <div className={cn("mt-1 flex flex-col items-end text-right gap-0.5", fontClass)}>
        {entries.map((entry, i) => (
          <div
            key={`${entry.kind}-${i}`}
            className="flex items-center justify-end gap-1 max-w-full"
          >
            <span className="text-[9px] leading-tight text-gray-700 break-words text-right">
              {entry.text}
            </span>
            {renderKopContactIcon(entry.kind)}
          </div>
        ))}
      </div>
    );
  };
  const isKeputusanTemplate = Boolean(
    selectedTemplate && (selectedTemplate.type === 'Keputusan' || selectedTemplate.indeks === '01' || selectedTemplate.category === 'SK')
  );
  const isDokumenTemplate = Boolean(selectedTemplate && selectedTemplate.category === 'Dokumen');
  const activePaperSpec = resolveOfficialPaperSpec({
    organisasi: selectedOrgChoice,
    templateName: selectedTemplate?.name,
    templateType: selectedTemplate?.type,
    templateCategory: selectedTemplate?.category,
    templateIndeks: selectedTemplate?.indeks,
    kodeIndeksKhusus: selectedTemplate?.kodeIndeksKhusus || (kodeMode === 'KHUSUS' ? kodeKhusus : undefined),
    isKeputusanTemplate,
    bodyText: editableBodyText || selectedTemplate?.body,
  });
  const paperWidthPx = Math.round(activePaperSpec.widthMm * 3.7795275591);
  const paperHeightPx = Math.round(activePaperSpec.heightMm * 3.7795275591);

  useEffect(() => {
    const updatePreviewMetrics = () => {
      const vp = previewViewportRef.current;
      const sh = printRef.current;
      if (vp) {
        const availW = Math.max(260, vp.clientWidth - 24);
        setPreviewScale(Math.min(1, availW / paperWidthPx));
      }
      if (sh) {
        setPreviewSheetHeight(Math.max(paperHeightPx, sh.scrollHeight));
      }
    };
    updatePreviewMetrics();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePreviewMetrics) : null;
    if (ro && previewViewportRef.current) ro.observe(previewViewportRef.current);
    if (ro && printRef.current) ro.observe(printRef.current);
    window.addEventListener('resize', updatePreviewMetrics);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updatePreviewMetrics);
    };
  }, [paperWidthPx, paperHeightPx, editableBodyText, selectedOrgChoice, alamatSekretariat, noHpKop, kontakWebsite, isPanitiaMode]);

  const rapatTemplatesCount = templates.filter(
    (t) =>
      Boolean(t.isRapat) &&
      (!strictHierarchyMode ||
        userLevel === 'READONLY' ||
        (isTemplateAuthorizedForRole(t, userLevel, allowedPresets) &&
          (tierFilter === 'ALL' ? userLevel === 'ADMIN' || isTemplateAllowedForTier(t, kodeTingkat) : isTemplateAllowedForTier(t, tierFilter))))
  ).length;

  // Render text with typographical formatting aligned with Pedoman Administrasi
  const renderFormattedBody = (rawText: string) => {
    const paragraphs = rawText.split('\n\n');
    return (
      <div
        className={cn(
          "space-y-3 text-gray-900",
          selectedOrgChoice === 'IPPNU' ? "text-[15.5px] leading-[1.42]" : "text-[14.5px] leading-[1.42]",
          sheetFontClass
        )}
      >
        {paragraphs.map((para, idx) => {
          const trimmed = para.trim();
          if (!trimmed) return null;
          const lines = trimmed.split('\n');

          // 1. Centered Document Title block (e.g. SURAT KEPUTUSAN, SURAT MANDAT, SURAT TUGAS, BERITA ACARA, LEMBAR PENGESAHAN)
          const firstLineUpper = lines[0].trim();
          const isDocTitle = /^(SURAT KEPUTUSAN|SURAT TUGAS|SURAT MANDAT|SURAT KETERANGAN|SURAT PERINGATAN|BERITA ACARA|LEMBAR PENGESAHAN)/i.test(firstLineUpper) && firstLineUpper === firstLineUpper.toUpperCase();
          if (isDocTitle) {
            const hasCenteredNomor = lines.length >= 2 && /^nomor\s*:/i.test(lines[1].trim());
            const restLines = hasCenteredNomor ? lines.slice(2) : lines.slice(1);
            return (
              <div key={idx} className={cn("my-3 text-center space-y-0.5 text-gray-900", sheetFontClass)}>
                <h3 className={cn(
                  "text-[14px] font-bold uppercase tracking-wide",
                  /^SURAT\s+/i.test(firstLineUpper) && "underline decoration-1 underline-offset-4"
                )}>
                  {firstLineUpper}
                </h3>
                {hasCenteredNomor ? (
                  <p className="text-[1em] font-semibold">
                    {lines[1].trim()}
                  </p>
                ) : null}
                {restLines.map((rl, rIdx) => (
                  <p key={rIdx} className="text-[1em] font-bold uppercase tracking-wide">
                    {rl.trim()}
                  </p>
                ))}
              </div>
            );
          }

          // 2. Centered SK Sections (Tentang:, MEMUTUSKAN)
          if (/^Tentang\s*:/i.test(firstLineUpper) || firstLineUpper === 'MEMUTUSKAN') {
            return (
              <div key={idx} className={cn("my-2.5 text-center space-y-0.5 text-gray-900", sheetFontClass)}>
                {lines.map((line, lIdx) => (
                  <p
                    key={lIdx}
                    className={cn(
                      "text-[1em]",
                      firstLineUpper === 'MEMUTUSKAN'
                        ? "font-bold uppercase tracking-widest"
                        : lIdx === 0
                        ? "font-semibold"
                        : "font-bold uppercase"
                    )}
                  >
                    {line.trim()}
                  </p>
                ))}
              </div>
            );
          }

          // 3. Pipe-delimited table block (e.g. Surat Pengantar Berkas)
          if (lines.length >= 2 && lines.every(l => l.includes('|'))) {
            const rows = lines.map(l => l.split('|').map(cell => cell.trim()));
            const header = rows[0];
            const bodyRows = rows.slice(1);
            return (
              <div key={idx} className="my-3 overflow-x-auto">
                <table className={cn("w-full border-collapse border border-gray-800 text-[12px]", sheetFontClass)}>
                  <thead>
                    <tr className="bg-gray-100">
                      {header.map((cell, cIdx) => (
                        <th key={cIdx} className="border border-gray-800 px-2.5 py-1.5 text-left font-bold">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {bodyRows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-gray-800 px-2.5 py-1.5 align-top">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          // 4. Header Meta block (Nomor, Lampiran, Perihal / Hal) — ONLY if lines actually START with those labels
          const startsWithMetaField = lines.some(l => /^(nomor|no|lampiran|perihal|hal)\s*:/i.test(l.trim()));
          if (startsWithMetaField) {
            let nomorVal = '';
            let lampiranVal = '';
            let perihalVal = '';
            let hasNomor = false;
            let hasLampiran = false;
            let hasPerihal = false;
            const unhandledLines: string[] = [];

            lines.forEach(line => {
              const tLine = line.trim();
              const match = tLine.match(/^(nomor|no|lampiran|perihal|hal)\s*:\s*(.*)$/i);
              if (match) {
                const label = match[1].toLowerCase();
                const val = match[2].trim();
                if (label === 'nomor' || label === 'no') {
                  hasNomor = true;
                  nomorVal = val;
                } else if (label === 'lampiran') {
                  hasLampiran = true;
                  lampiranVal = val;
                } else if (label === 'perihal' || label === 'hal') {
                  hasPerihal = true;
                  perihalVal = val;
                }
              } else if (tLine) {
                unhandledLines.push(tLine);
              }
            });

            if (hasNomor || hasLampiran || hasPerihal) {
              return (
                <div key={idx} className={cn("my-3 text-[1em] font-normal text-gray-900 space-y-1", sheetFontClass)}>
                  {hasNomor && (
                    <div className="flex items-start">
                      <span className="w-24 font-medium shrink-0">Nomor</span>
                      <span className="mr-2">:</span>
                      <span className="font-semibold text-gray-900 break-all flex-1 whitespace-pre-line">
                        {nomorVal || currentLetterNumber}
                      </span>
                    </div>
                  )}
                  {hasLampiran && (
                    <div className="flex items-start">
                      <span className="w-24 font-medium shrink-0">Lampiran</span>
                      <span className="mr-2">:</span>
                      <span className="font-medium text-gray-900 flex-1">{lampiranVal || lampiran || '-'}</span>
                    </div>
                  )}
                  {hasPerihal && (
                    <div className="flex items-start">
                      <span className="w-24 font-medium shrink-0">Perihal</span>
                      <span className="mr-2">:</span>
                      <span className="font-bold text-gray-900 uppercase flex-1 leading-snug">{perihalVal || perihal}</span>
                    </div>
                  )}
                  {unhandledLines.map((uLine, uIdx) => (
                    <p key={uIdx} className="text-justify leading-relaxed mt-2 whitespace-pre-line">{uLine}</p>
                  ))}
                </div>
              );
            }
          }

          // 5. Recipient block (Yth.)
          if (trimmed.startsWith("Yth.") || trimmed.startsWith("Kepada Yth.")) {
            return (
              <div key={idx} className={cn("my-2.5 space-y-0.5 text-[1em]", sheetFontClass)}>
                {lines.map((line, lIdx) => (
                  <p key={lIdx} className={lIdx === 0 ? "font-semibold text-gray-900" : "text-gray-800 pl-4"}>
                    {line.trim()}
                  </p>
                ))}
              </div>
            );
          }

          // 6. Opening greetings
          if (trimmed.toLowerCase().includes("assalamu'alaikum") || trimmed.toLowerCase().includes("assalamu’alaikum") || firstLineUpper.toLowerCase().startsWith("bismillah")) {
            return (
              <div key={idx} className={cn("space-y-1 my-2", sheetFontClass)}>
                {lines.map((line, lIdx) => {
                  const tLine = line.trim();
                  if (tLine.toLowerCase().includes("assalamu'alaikum") || tLine.toLowerCase().includes("assalamu’alaikum")) {
                    return (
                      <p key={lIdx} className="italic underline font-semibold text-gray-900">
                        {tLine}
                      </p>
                    );
                  }
                  if (tLine.toLowerCase().includes("bismillah")) {
                    return (
                      <p key={lIdx} className="italic font-medium text-gray-800">
                        {tLine}
                      </p>
                    );
                  }
                  return <p key={lIdx} className="text-justify">{tLine}</p>;
                })}
              </div>
            );
          }

          // 7. Closing greetings
          if (trimmed.toLowerCase().includes("wallahul muwaffiq") || trimmed.toLowerCase().includes("wassalamu'alaikum") || trimmed.toLowerCase().includes("wassalamu’alaikum")) {
            return (
              <div key={idx} className={cn("space-y-1 pt-2 my-2", sheetFontClass)}>
                {lines.map((line, lIdx) => {
                  const tLine = line.trim();
                  if (tLine.toLowerCase().includes("wallahul muwaffiq")) {
                    return (
                      <p key={lIdx} className="italic underline font-semibold text-gray-900">
                        {tLine}
                      </p>
                    );
                  }
                  if (tLine.toLowerCase().includes("wassalamu'alaikum") || tLine.toLowerCase().includes("wassalamu’alaikum")) {
                    return (
                      <p key={lIdx} className="italic font-semibold text-gray-900">
                        {tLine}
                      </p>
                    );
                  }
                  return <p key={lIdx}>{tLine}</p>;
                })}
              </div>
            );
          }

          // 8. Two-column Document Signatures block (only match lines with two signature placeholders side by side)
          if (lines.some(l => /\(\s*\.{6,}\s*\)\s{2,}\(\s*\.{6,}\s*\)/.test(l))) {
            return (
              <div key={idx} className={cn("my-4 space-y-6 text-center text-[12px]", sheetFontClass)}>
                {lines.map((line, lIdx) => {
                  const cols = line.trim().split(/\s{3,}/);
                  if (cols.length >= 2) {
                    return (
                      <div key={lIdx} className="grid grid-cols-2 gap-6 text-center">
                        <span className="font-semibold text-gray-900">{cols[0]}</span>
                        <span className="font-semibold text-gray-900">{cols.slice(1).join(' ')}</span>
                      </div>
                    );
                  }
                  return (
                    <p key={lIdx} className="font-bold uppercase tracking-wide text-gray-900">
                      {line.trim()}
                    </p>
                  );
                })}
              </div>
            );
          }

          // 9. Document date line right-aligned inside Berita Acara / Lembar Pengesahan
          if (lines.length === 1 && /^[A-Za-z\s]+,\s+\d+\s+[A-Za-z]+\s+\d{4}/.test(trimmed)) {
            return (
              <div key={idx} className={cn("pt-3 text-right text-[12px] text-gray-900", sheetFontClass)}>
                {trimmed}
              </div>
            );
          }

          // 10. Schedule / Identity / SK Dictum / Execution Data blocks (supports flexible whitespace before ':')
          const detailKeyRegex = /^(hari\/tanggal|waktu|tempat|lokasi|agenda|materi|tema|penggunaan|kontribusi|jumlah peserta|nama|nia|jabatan|alamat|nama organisasi|alamat kantor|status bangunan|ditetapkan di|pada tanggal|memperhatikan|menimbang|mengingat|menetapkan|pertama|kedua|ketiga|keempat|kelima|\d+\.\s*(?:jenis rapat|waktu pelaksanaan|pimpinan sidang|notulis rapat|jumlah kehadiran|ketua|sekretaris|bendahara|ketua terpilih|demisioner|anggota formatur|calon ketua\s*(?:i|ii|1|2))|ketua sidang|sekretaris)\s*:/i;
          if (lines.some(l => detailKeyRegex.test(l.trim()))) {
            const entries: { heading?: string; label?: string; val: string }[] = [];
            lines.forEach(line => {
              const tLine = line.trim();
              if (!tLine) return;
              const colonIdx = tLine.indexOf(':');
              if (colonIdx !== -1 && (detailKeyRegex.test(tLine) || colonIdx < 36)) {
                const label = tLine.slice(0, colonIdx).trim();
                const val = tLine.slice(colonIdx + 1).trim();
                if (!val && /^(MENETAPKAN|Tim Formatur|Pimpinan Sidang Pleno|I\.\s*DATA PELAKSANAAN)$/i.test(label)) {
                  entries.push({ heading: `${label}:`, val: '' });
                } else {
                  entries.push({ label, val });
                }
              } else if (entries.length > 0 && entries[entries.length - 1].label) {
                entries[entries.length - 1].val = entries[entries.length - 1].val
                  ? `${entries[entries.length - 1].val}\n${tLine}`
                  : tLine;
              } else {
                entries.push({ heading: tLine, val: '' });
              }
            });

            const isSKBlock = entries.some(e => /^(MEMPERHATIKAN|MENIMBANG|MENGINGAT|MENETAPKAN|Pertama|Kedua|Ketiga|Ditetapkan di|Pada Tanggal)/i.test(e.label || e.heading || ''));
            return (
              <div key={idx} className={cn(isSKBlock ? "pl-0 space-y-1.5 my-2.5" : "pl-6 space-y-1.5 my-3", sheetFontClass)}>
                {entries.map((entry, eIdx) => {
                  if (entry.heading && !entry.label) {
                    return (
                      <p key={eIdx} className="font-bold text-[1em] text-gray-900">
                        {entry.heading}
                      </p>
                    );
                  }
                  return (
                    <div key={eIdx} className="flex text-[1em] items-start">
                      <span className={cn("font-medium text-gray-800 shrink-0", isSKBlock ? "w-32" : "w-36")}>
                        {entry.label}
                      </span>
                      <span className="mr-2 font-medium text-gray-800">:</span>
                      <span className="flex-1 font-semibold text-gray-900 leading-snug whitespace-pre-line">
                        {entry.val}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          }

          // Standard paragraph
          return (
            <p key={idx} className="text-justify leading-relaxed whitespace-pre-line">
              {trimmed}
            </p>
          );
        })}
      </div>
    );
  };

  // Check if a template is authorized for the logged-in user role
  const isTemplateAllowedForRole = (t: LetterTemplate | null) => {
    return isTemplateAuthorizedForRole(t, userLevel, allowedPresets);
  };

  // Logic Gate for Template Selection
  const handleSelectTemplate = (t: LetterTemplate) => {
    const isAllowed = isTemplateAllowedForRole(t);
    if (!isAllowed) {
      showToast(`Akses Dibatasi: Templat "${t.name}" memerlukan hak akses Pimpinan ${t.tingkatWewenang?.join('/') || 'PC'}. Akun Anda login sebagai ${userLevel}.`, 'error');
      if (strictHierarchyMode && userLevel !== 'READONLY') {
        return;
      }
    }

    // Preserve active org tab if selecting a universal template; switch only for org-locked templates
    const nextOrg: 'IPNU' | 'IPPNU' | 'BERSAMA' = t.isUniversalOrg ? selectedOrgChoice : t.organisasi;
    const nextIndeks = t.indeks || '03';
    const nextKlasifikasi: LetterClassificationCode =
      t.category === 'Eksternal' ? 'B' : t.category === 'NU_Banom' ? 'C' : 'A';
    const nextPanitia = t.category === 'Kepanitiaan';
    const inferred = inferSpecialCodeFromTemplate({
      name: t.name,
      type: t.type,
      category: t.category,
      indeks: nextIndeks,
      kodeIndeksKhusus: t.kodeIndeksKhusus,
      organisasi: nextOrg,
    });
    const nextSpecialCode = resolveSpecialCodeForOrg(inferred.specialCode, nextIndeks, nextOrg);
    const nextNumber = buildLetterNumber(
      nextOrg,
      nextPanitia,
      namaAcaraPanitia,
      nomorUrut,
      kodeTingkat,
      nextKlasifikasi,
      nextIndeks,
      inferred.codeMode,
      nextSpecialCode,
      periodisasi,
      tanggalPenerbitan
    );

    setSelectedTemplate(t);
    setEditableBodyText(t.body);
    if (!t.isUniversalOrg) {
      setSelectedOrgChoice(t.organisasi);
    }
    setIndeksSurat(nextIndeks);
    setKlasifikasi(nextKlasifikasi);
    setKodeMode(inferred.codeMode);
    setKodeKhusus(nextSpecialCode);
    setIsPanitiaMode(nextPanitia);

    if (t.subject) setPerihal(t.subject);

    // Auto-fill target receiver according to Pedoman Administrasi Flow (Logic Gate)
    const orgTag = nextOrg === 'BERSAMA' ? 'IPNU-IPPNU' : nextOrg;
    if (t.name.includes('Rekomendasi Pengesahan')) {
      if (kodeTingkat === 'PK' || kodeTingkat === 'PR') {
        setPenerimaTujuan(`Pimpinan Anak Cabang (PAC) ${orgTag} ` + (namaWilayah.includes('KECAMATAN') ? namaWilayah : 'Kecamatan Palimanan'));
        setAlamatTujuan('di Tempat');
      } else if (kodeTingkat === 'PAC') {
        setPenerimaTujuan(`Pimpinan Cabang (PC) ${orgTag} Kabupaten Cirebon`);
        setAlamatTujuan('Gedung PCNU Kab. Cirebon Jl. R. Dewi Sartika No. 09 Sumber');
      }
    } else if (t.name.includes('SK) Pengesahan') && !penerimaTujuan.trim()) {
      setPenerimaTujuan(`Pimpinan Anak Cabang (PAC) ${orgTag} Kecamatan Palimanan`);
    }

    // Record Audit Trail Log with synchronously resolved number
    addLetterAuditLog({
      letterNumber: nextNumber,
      letterTitle: t.name,
      organisasi: nextOrg,
      action: 'CREATE',
      actionLabel: 'Draf Naskah Dibuat',
      performedBy: userData?.namaLengkap || user?.email?.split('@')[0] || `Pimpinan ${userLevel}`,
      userEmail: user?.email || 'arsipdepartemenppk@gmail.com',
      userLevel,
      details: `Membuat / memilih draf templat surat "${t.name}" (${nextOrg}) Indeks ${nextIndeks}`
    });
  };

  // Check strict hierarchy & role authority violation:
  // 1. Template is not authorized for logged-in user role
  // 2. Template specifies tingkatWewenang and current kodeTingkat is not in it
  // 3. Template requires SK Authority and current kodeTingkat is not 'PC'
  const isAuthorityViolated = Boolean(
    !isDeveloperRole &&
      strictHierarchyMode &&
      selectedTemplate &&
      (!isTemplateAllowedForRole(selectedTemplate) ||
        (selectedTemplate.tingkatWewenang && !selectedTemplate.tingkatWewenang.includes(kodeTingkat)) ||
        (selectedTemplate.requiresSKAuthority && kodeTingkat !== 'PC'))
  );

  const handleSaveCustomTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateCustomTemplate) {
      showToast('Akses ditolak: Role Anda hanya memiliki akses baca untuk template surat.', 'error');
      return;
    }
    if (!canEditOrDeleteTemplates && !allowedPresets.includes(customTplForm.tingkat)) {
      showToast(`Akses ditolak: Tingkatan ${userLevel} hanya dapat membuat template tingkat ${allowedPresets.join(', ')}.`, 'error');
      return;
    }
    if (!canEditOrDeleteTemplates && userLevel !== 'PC' && (customTplForm.category === 'SK' || customTplForm.indeks === '01')) {
      showToast('Akses ditolak: Template Surat Keputusan (SK / Indeks 01) hanya berwenang dibuat oleh tingkat PC atau Admin.', 'error');
      return;
    }
    if (!customTplForm.name.trim() || !customTplForm.body.trim()) {
      showToast('Nama dan isi naskah template wajib diisi.', 'error');
      return;
    }

    setIsSavingCustomTemplate(true);
    try {
      const isSK = customTplForm.category === 'SK' || customTplForm.indeks === '01';
      const createdTplRef = await addDoc(collection(db, 'letterTemplates'), {
        name: customTplForm.name.trim(),
        type: customTplForm.type.trim() || 'Kustom',
        organisasi: customTplForm.organisasi,
        category: customTplForm.category,
        indeks: customTplForm.indeks,
        tingkat: customTplForm.tingkat,
        tingkatWewenang: [customTplForm.tingkat],
        requiresSKAuthority: isSK,
        subject: customTplForm.subject.trim(),
        body: customTplForm.body,
        ...(activeWorkspace?.id ? { workspace_id: activeWorkspace.id } : {}),
        createdBy: user?.uid || 'system',
        createdAt: new Date().toISOString(),
      });
      await recordWorkspaceAudit(
        'LETTER_TEMPLATE_CREATED',
        `Menyimpan template surat "${customTplForm.name.trim()}" (${customTplForm.tingkat}).`,
        'letterTemplates',
        createdTplRef.id
      );
      showToast(`Template surat tingkat ${customTplForm.tingkat} berhasil disimpan ke koleksi.`, 'success');
      setIsSaveTemplateModalOpen(false);
    } catch (err: any) {
      showToast('Gagal menyimpan template surat: ' + (err?.message || 'Error database'), 'error');
    } finally {
      setIsSavingCustomTemplate(false);
    }
  };

  const handleDeleteCustomTemplate = async (templateId: string, templateName: string) => {
    if (!canEditOrDeleteTemplates) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus template database.', 'error');
      return;
    }
    try {
      await deleteDoc(doc(db, 'letterTemplates', templateId));
      showToast(`Template "${templateName}" berhasil dihapus.`, 'success');
      if (selectedTemplate?.id === templateId) {
        setSelectedTemplate(null);
      }
    } catch (err: any) {
      showToast('Gagal menghapus template: ' + (err?.message || 'Error database'), 'error');
    }
  };

  type SignatureSlotTarget = 'ketua' | 'sekretaris' | 'ketuaIppnu' | 'sekretarisIppnu' | 'ketuaPanitia' | 'sekretarisPanitia';

  const applySignatureResult = (
    target: SignatureSlotTarget,
    dataUrl: string,
    viaUpload = false
  ) => {
    const userName = userData?.namaLengkap || user?.email?.split('@')[0] || `Pimpinan ${userLevel}`;
    let actionType: 'SIGN_KETUA' | 'SIGN_SEKRETARIS' | 'SIGN_PANITIA' = 'SIGN_KETUA';
    let actionLabel = viaUpload ? 'Upload TTD Ketua' : 'TTD Digital Ketua';
    let signerName = userName;

    if (target === 'ketua') {
      setSigKetua(dataUrl);
      actionType = 'SIGN_KETUA';
      actionLabel = viaUpload ? 'Upload TTD Ketua' : 'TTD Digital Ketua';
      signerName = namaKetua || userName;
    } else if (target === 'sekretaris') {
      setSigSekretaris(dataUrl);
      actionType = 'SIGN_SEKRETARIS';
      actionLabel = viaUpload ? 'Upload TTD Sekretaris' : 'TTD Digital Sekretaris';
      signerName = namaSekretaris || userName;
    } else if (target === 'ketuaIppnu') {
      setSigKetuaIppnu(dataUrl);
      actionType = 'SIGN_KETUA';
      actionLabel = viaUpload ? 'Upload TTD Ketua IPPNU' : 'TTD Digital Ketua IPPNU';
      signerName = namaKetuaIppnu || userName;
    } else if (target === 'sekretarisIppnu') {
      setSigSekretarisIppnu(dataUrl);
      actionType = 'SIGN_SEKRETARIS';
      actionLabel = viaUpload ? 'Upload TTD Sekretaris IPPNU' : 'TTD Digital Sekretaris IPPNU';
      signerName = namaSekretarisIppnu || userName;
    } else if (target === 'ketuaPanitia') {
      setSigKetuaPanitia(dataUrl);
      actionType = 'SIGN_PANITIA';
      actionLabel = viaUpload ? 'Upload TTD Ketua Panitia' : 'TTD Digital Ketua Panitia';
      signerName = namaKetuaPanitia || userName;
    } else if (target === 'sekretarisPanitia') {
      setSigSekretarisPanitia(dataUrl);
      actionType = 'SIGN_PANITIA';
      actionLabel = viaUpload ? 'Upload TTD Sekretaris Panitia' : 'TTD Digital Sekretaris Panitia';
      signerName = namaSekretarisPanitia || userName;
    }

    addLetterAuditLog({
      letterNumber: currentLetterNumber,
      letterTitle: selectedTemplate?.name || 'Surat Resmi',
      organisasi: selectedOrgChoice,
      action: actionType,
      actionLabel,
      performedBy: signerName,
      userEmail: user?.email || 'arsipdepartemenppk@gmail.com',
      userLevel,
      details: `${viaUpload ? 'Mengunggah gambar' : 'Membubuhkan'} tanda tangan (${actionLabel}) pada dokumen nomor ${currentLetterNumber}`
    });
    void recordWorkspaceAudit(
      `LETTER_${actionType}`,
      `${actionLabel} pada surat nomor ${currentLetterNumber} (${selectedTemplate?.name || 'Surat Resmi'}).`,
      'letter_audit_logs',
      currentLetterNumber
    );

    showToast(
      viaUpload
        ? 'Gambar tanda tangan berhasil diunggah & dicatat ke Audit Trail!'
        : 'Tanda tangan digital berhasil dibubuhkan & dicatat ke Audit Trail!',
      'success'
    );
  };

  const handleDirectSignatureUpload = async (
    target: SignatureSlotTarget,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingSigTarget(target);
    try {
      const processedDataUrl = await processUploadedSignatureFile(file, { removeWhiteBg: true });
      applySignatureResult(target, processedDataUrl, true);
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah gambar tanda tangan', 'error');
    } finally {
      setUploadingSigTarget(null);
    }
  };

  const renderSignatureControls = (
    target: SignatureSlotTarget,
    currentSig: string | null,
    onClear: () => void,
    drawLabel: string,
    buttonToneClass: string
  ) => {
    const isUploadingThis = uploadingSigTarget === target;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSignatureModalTarget(target)}
            className={cn(
              'flex-1 py-1.5 px-2.5 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
              buttonToneClass
            )}
          >
            <PenTool size={12} />
            <span className="truncate">{currentSig ? 'Ubah TTD' : drawLabel}</span>
          </button>

          <label
            title="Upload gambar TTD (PNG/JPG)"
            className="cursor-pointer py-1.5 px-2.5 bg-[var(--bg-app)] hover:bg-emerald-500/10 border border-[var(--border-main)] text-[var(--text-main)] rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition-colors shrink-0"
          >
            <Upload size={12} className="text-emerald-400" />
            <span>{isUploadingThis ? '...' : 'Upload TTD'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              disabled={isUploadingThis}
              onChange={(e) => void handleDirectSignatureUpload(target, e)}
            />
          </label>

          {currentSig && (
            <button
              type="button"
              onClick={onClear}
              className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer shrink-0"
              title="Hapus TTD"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        {currentSig && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white border border-gray-200">
            <img
              src={currentSig}
              alt={`Pratinjau ${drawLabel}`}
              className="h-7 max-w-[140px] object-contain"
            />
            <span className="text-[10px] font-bold text-emerald-700 shrink-0">TTD Terpasang</span>
          </div>
        )}
      </div>
    );
  };

  const handleCopy = async () => {
    if (isAuthorityViolated) {
      showToast(`Peringatan: Dokumen ini melanggar Pedoman Administrasi untuk akun ${userLevel} / tingkat ${kodeTingkat}`, 'error');
    }
    const text = getComputedLetterBody();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      showToast('Teks surat berhasil disalin ke clipboard', 'success');
      setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('Gagal menyalin teks surat', 'error');
    }
  };

  const handlePrint = () => {
    if (isAuthorityViolated) {
      showToast(`Penerbitan diblokir: Akun ${userLevel} / Pimpinan ${kodeTingkat} tidak berwenang menerbitkan "${selectedTemplate?.name}"`, 'error');
      return;
    }

    // Record Audit Trail Log for Print & Export
    addLetterAuditLog({
      letterNumber: currentLetterNumber,
      letterTitle: selectedTemplate?.name || 'Surat Resmi',
      organisasi: selectedOrgChoice,
      action: 'PRINT',
      actionLabel: 'Cetak / Ekspor PDF',
      performedBy: userData?.namaLengkap || user?.email?.split('@')[0] || `Pimpinan ${userLevel}`,
      userEmail: user?.email || 'arsipdepartemenppk@gmail.com',
      userLevel,
      details: `Mencetak / mengekspor dokumen resmi PDF nomor ${currentLetterNumber}`
    });
    void recordWorkspaceAudit(
      'LETTER_PRINTED',
      `Mencetak dokumen resmi nomor ${currentLetterNumber} (${selectedTemplate?.name || 'Surat Resmi'}).`,
      'letter_audit_logs',
      currentLetterNumber
    );

    window.print();
  };

  const handleDownloadPdf = async () => {
    if (isAuthorityViolated) {
      showToast(`Penerbitan diblokir: Akun ${userLevel} / Pimpinan ${kodeTingkat} tidak berwenang mengunduh "${selectedTemplate?.name}"`, 'error');
      return;
    }
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const filename = await downloadOfficialLetterPdf({
        organisasi: selectedOrgChoice,
        isPanitiaMode,
        namaAcaraPanitia,
        tingkatPimpinan,
        namaWilayah,
        alamatSekretariat,
        noHpKop,
        kontakWebsite,
        letterNumber: currentLetterNumber,
        bodyText: getComputedLetterBody(),
        isKeputusanTemplate,
        isDokumenTemplate,
        isMengetahuiMode,
        kotaPenerbitan,
        tanggalHijriyah,
        tanggalMasehiLabel: formatMasehiDate(tanggalPenerbitan),
        namaKetua,
        niaKetua,
        namaSekretaris,
        niaSekretaris,
        namaKetuaIppnu,
        niaKetuaIppnu,
        namaSekretarisIppnu,
        niaSekretarisIppnu,
        showBersamaSekretaris,
        namaKetuaPanitia,
        namaSekretarisPanitia,
        sigKetua,
        sigSekretaris,
        sigKetuaIppnu,
        sigSekretarisIppnu,
        sigKetuaPanitia,
        sigSekretarisPanitia,
        stempelUrl,
        letterTitle: selectedTemplate?.name || 'Surat_Resmi',
        templateName: selectedTemplate?.name,
        templateType: selectedTemplate?.type,
        templateCategory: selectedTemplate?.category,
        templateIndeks: selectedTemplate?.indeks,
        kodeIndeksKhusus: selectedTemplate?.kodeIndeksKhusus || (kodeMode === 'KHUSUS' ? kodeKhusus : undefined),
        attachments,
      });

      addLetterAuditLog({
        letterNumber: currentLetterNumber,
        letterTitle: selectedTemplate?.name || 'Surat Resmi',
        organisasi: selectedOrgChoice,
        action: 'PRINT',
        actionLabel: 'Unduh PDF Resmi',
        performedBy: userData?.namaLengkap || user?.email?.split('@')[0] || `Pimpinan ${userLevel}`,
        userEmail: user?.email || 'arsipdepartemenppk@gmail.com',
        userLevel,
        details: `Mengunduh berkas PDF resmi (${filename}) nomor ${currentLetterNumber}`,
      });
      void recordWorkspaceAudit(
        'LETTER_PDF_DOWNLOADED',
        `Mengunduh PDF surat resmi ${filename} (${currentLetterNumber}).`,
        'letter_audit_logs',
        currentLetterNumber
      );

      showToast(`Berhasil mengunduh ${filename}`, 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat berkas PDF surat.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Filter templates based on Search, Org, Category, Tier, and Strict Hierarchy (no bypass)
  const filteredTemplates = filterLetterTemplates({
    templates,
    searchTerm,
    selectedOrgChoice,
    categoryFilter,
    tierFilter,
    activeKodeTingkat: kodeTingkat,
    userLevel,
    allowedPresets,
    strictHierarchyMode,
    isFavoriteFn: (id) => isFavorite('template_surat', id),
  });

  return (
    <div className="text-[var(--text-main)] space-y-5 max-w-[1440px] mx-auto">
      {/* Clean Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider font-mono text-zinc-500">
            <span>HOME</span>
            <span>/</span>
            <span className="text-emerald-400 font-bold">TEMPLATES</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)]">
            Generator Surat Resmi
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
            <span>{templates.length} draf resmi PC, PAC, PR &amp; PK</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setPedomanModal('IPNU')}
              className="text-emerald-400 hover:text-emerald-300 underline-offset-2 hover:underline font-semibold transition-colors"
            >
              Pedoman IPNU 2024
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setPedomanModal('IPPNU')}
              className="text-teal-400 hover:text-teal-300 underline-offset-2 hover:underline font-semibold transition-colors"
            >
              Pedoman IPPNU 2024
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setIsAuditModalOpen(true)}
              className="inline-flex items-center gap-1 text-zinc-300 hover:text-white underline-offset-2 hover:underline font-semibold transition-colors"
            >
              <History size={13} />
              <span>Log Audit</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copied ? 'Tersalin' : 'Salin Teks'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (isAuthorityViolated) {
                showToast(`Hierarki tidak sah: Pimpinan ${kodeTingkat} tidak berwenang menerbitkan surat ini`, 'error');
                return;
              }
              setIsPDFPreviewOpen(true);
            }}
            disabled={isAuthorityViolated}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0",
              isAuthorityViolated
                ? "bg-zinc-900 border-red-500/40 text-red-300 opacity-60 cursor-not-allowed"
                : "bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:bg-[var(--bg-app)]"
            )}
          >
            <Eye size={14} className="text-emerald-400" />
            <span>Pratinjau</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={isAuthorityViolated || isDownloadingPdf}
            className={cn(
              "inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              isAuthorityViolated
                ? "bg-red-950/80 text-red-300 border border-red-500/50 cursor-not-allowed opacity-80"
                : "bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-sm"
            )}
          >
            {isAuthorityViolated ? (
              <>
                <AlertTriangle size={14} className="text-red-400" />
                <span>Penerbitan Diblokir</span>
              </>
            ) : (
              <>
                <Download size={14} />
                <span>{isDownloadingPdf ? 'Menyiapkan...' : 'Unduh PDF'}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={isAuthorityViolated}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              isAuthorityViolated
                ? "bg-zinc-900 border-red-500/40 text-red-300 opacity-60 cursor-not-allowed"
                : "bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:bg-[var(--bg-app)]"
            )}
          >
            <Printer size={14} />
            <span>Cetak</span>
          </button>
        </div>
      </div>

      {/* Compact Role & Save Template Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
          <ShieldCheck size={15} className="text-emerald-400 shrink-0" />
          <span className="font-bold text-[var(--text-main)]">
            {userLevel === 'ADMIN' ? 'Super Admin' : userLevel === 'READONLY' ? 'Mode Baca' : `Pimpinan ${userLevel}`}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Wewenang: {userLevel === 'ADMIN' ? 'Semua Tingkat (PC/PAC/PK/PR)' : allowedPresets.length > 0 ? allowedPresets.join(', ') : 'Baca Saja'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-emerald-400 font-semibold">
            {tingkatPimpinan} {orgSingkatLabel} {namaWilayah}
          </span>
          {workspaceCapability.isWorkspaceMode && activeWorkspace && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold">
              <Lock size={11} />{' '}
              {workspaceCapability.isDeveloperFullControl
                ? `Mode Developer · Kop Terisi (${activeWorkspace.tingkatan} ${activeWorkspace.banom})`
                : `Kop & Tingkatan Terkunci (${activeWorkspace.tingkatan} ${activeWorkspace.banom})`}
            </span>
          )}
        </div>

        {canCreateCustomTemplate && (
          <button
            type="button"
            onClick={() => {
              const targetTier = allowedPresets.includes(kodeTingkat) ? kodeTingkat : defaultUserTier;
              setCustomTplForm({
                name: selectedTemplate ? `${selectedTemplate.name} (Kustom)` : '',
                type: selectedTemplate?.type || 'Kustom',
                organisasi: selectedOrgChoice,
                category: selectedTemplate?.category === 'SK' && userLevel !== 'ADMIN' && userLevel !== 'PC' ? 'Internal' : (selectedTemplate?.category || 'Internal'),
                indeks: selectedTemplate?.indeks === '01' && userLevel !== 'ADMIN' && userLevel !== 'PC' ? '03' : (selectedTemplate?.indeks || '03'),
                tingkat: targetTier,
                subject: perihal || selectedTemplate?.subject || '',
                body: editableBodyText || selectedTemplate?.body || '',
              });
              setIsSaveTemplateModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 border border-emerald-500/30 font-bold text-[11px] transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <Plus size={14} />
            <span>Simpan Template ({allowedPresets.includes(kodeTingkat) ? kodeTingkat : defaultUserTier})</span>
          </button>
        )}
      </div>

      {/* Hierarchy Guard Banner (only shown on violation) */}
      {isAuthorityViolated && (
        <div className="p-3.5 rounded-2xl bg-red-950/40 border border-red-500/60 text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-red-400 font-black uppercase tracking-wider">
              <AlertTriangle size={15} className="shrink-0" />
              <span>Pelanggaran Hierarki Pedoman Administrasi</span>
            </div>
            <p className="text-[11px] text-red-200/90">
              Tingkat <strong>{kodeTingkat}</strong> tidak berwenang menerbitkan <strong>&quot;{selectedTemplate?.name}&quot;</strong>.
              {selectedTemplate?.keteranganWewenang ? ` ${selectedTemplate.keteranganWewenang}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {selectedTemplate?.requiresSKAuthority && (
              <button
                type="button"
                onClick={() => {
                  const srp = templates.find(t => t.name.includes('Rekomendasi Pengesahan'));
                  if (srp) handleSelectTemplate(srp);
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] whitespace-nowrap"
              >
                Alihkan ke SRP
              </button>
            )}
            {(userLevel === 'ADMIN' || allowedPresets.includes('PC')) && (
              <button
                type="button"
                onClick={() => applyLevelPreset('PC')}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-[11px] border border-zinc-700 whitespace-nowrap"
              >
                Gunakan Tingkat PC
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Two-Column Studio Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Focused 4-Step Letter Studio */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col lg:max-h-[calc(100dvh-2rem)] overflow-hidden">
          {/* 4-Step Segmented Navigation */}
          <div className="p-2.5 bg-[var(--bg-app)] border-b border-[var(--border-main)] grid grid-cols-4 gap-1 shrink-0">
            {[
              { step: 1 as const, label: '1. Draf' },
              { step: 2 as const, label: '2. Kop & No' },
              { step: 3 as const, label: '3. Isi' },
              { step: 4 as const, label: '4. TTD' },
            ].map((item) => (
              <button
                key={item.step}
                type="button"
                onClick={() => setEditorStep(item.step)}
                className={cn(
                  "py-2 px-2 rounded-xl text-[11px] font-bold transition-colors text-center whitespace-nowrap",
                  editorStep === item.step
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)]"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Active Step Body */}
          <div className="p-5 overflow-y-auto custom-scrollbar space-y-4 text-xs flex-1">
            {/* STEP 1: PILIH ORGANISASI & TEMPLATE */}
            {editorStep === 1 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[var(--text-main)]">Pilih Organisasi &amp; Draf Surat</h2>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {filteredTemplates.length} template tersedia · Aktif: {selectedTemplate?.name || '-'}
                    </p>
                  </div>
                </div>

                {/* Organisasi Segmented Control */}
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)]">
                  {(['IPNU', 'IPPNU', 'BERSAMA'] as const).map(org => (
                    <button
                      key={org}
                      type="button"
                      onClick={() => {
                        setSelectedOrgChoice(org);
                        if (kodeMode === 'KHUSUS') {
                          setKodeKhusus(resolveSpecialCodeForOrg(kodeKhusus, indeksSurat, org));
                        }
                      }}
                      className={cn(
                        "py-1.5 px-2 text-xs font-bold rounded-lg transition-colors text-center",
                        selectedOrgChoice === org
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      )}
                    >
                      {org === 'BERSAMA' ? 'Bersama' : org}
                    </button>
                  ))}
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Cari nama atau perihal surat..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl py-2 pl-9 pr-3 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {/* Category Filter */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'Semua', label: 'Semua' },
                    { id: 'Rapat', label: `Rapat (${rapatTemplatesCount})` },
                    { id: 'Internal', label: 'Internal (A)' },
                    { id: 'Eksternal', label: 'Eksternal (B)' },
                    { id: 'NU_Banom', label: 'NU & Banom (C)' },
                    { id: 'Kepanitiaan', label: 'Panitia' },
                    { id: 'Dokumen', label: 'Berita Acara' },
                    { id: 'Favorite', label: `Favorit (${templateFavoriteCount})` },
                  ].map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id as any)}
                      className={cn(
                        "px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap border",
                        categoryFilter === cat.id
                          ? cat.id === 'Favorite'
                            ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
                            : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                          : "bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)]"
                      )}
                    >
                      {cat.id === 'Favorite' && (
                        <Star size={11} className={cn(categoryFilter === 'Favorite' ? 'fill-amber-400 text-amber-400' : 'text-amber-400')} />
                      )}
                      <span>{cat.label}</span>
                    </button>
                  ))}
                </div>

                {/* Tier Filter + Strict Toggle */}
                <div className="space-y-2 pt-1 border-t border-[var(--border-main)]">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)] font-medium">Filter Tingkatan</span>
                    <label className="flex items-center gap-1.5 cursor-pointer text-emerald-400 font-semibold select-none">
                      <input
                        type="checkbox"
                        checked={strictHierarchyMode}
                        onChange={(e) => setStrictHierarchyMode(e.target.checked)}
                        className="accent-emerald-500 rounded"
                      />
                      <span>Ketat Aturan PA</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[
                      { id: 'ALL' as const, label: 'Semua' },
                      { id: 'PC' as const, label: 'PC' },
                      { id: 'PAC' as const, label: 'PAC' },
                      { id: 'PR' as const, label: 'PR' },
                      { id: 'PK' as const, label: 'PK' },
                    ].map(tier => {
                      const tierAllowedForAccount =
                        tier.id === 'ALL' ||
                        userLevel === 'ADMIN' ||
                        userLevel === 'READONLY' ||
                        allowedPresets.includes(tier.id);
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          disabled={!tierAllowedForAccount}
                          onClick={() => {
                            if (!tierAllowedForAccount) {
                              showToast(`Hak akses ${userLevel} hanya berwenang untuk tingkat ${allowedPresets.join(', ')}.`, 'error');
                              return;
                            }
                            if (tier.id !== 'ALL' && allowedPresets.includes(tier.id)) {
                              applyLevelPreset(tier.id);
                            } else {
                              setTierFilter(tier.id);
                            }
                          }}
                          className={cn(
                            "py-1.5 rounded-lg border text-[11px] font-bold text-center transition-colors flex items-center justify-center gap-1",
                            !tierAllowedForAccount
                              ? "bg-zinc-900/60 border-zinc-800 text-zinc-600 cursor-not-allowed opacity-50"
                              : tierFilter === tier.id
                              ? "bg-emerald-600 text-white border-emerald-500"
                              : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                          )}
                        >
                          {!tierAllowedForAccount && <Lock size={10} className="text-amber-500 shrink-0" />}
                          <span>{tier.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Clean Template List (Title-First, Unboxed Metadata) */}
                <div className="space-y-1.5 max-h-[340px] overflow-y-auto custom-scrollbar pr-1">
                  {filteredTemplates.length === 0 ? (
                    <div className="p-6 text-center rounded-2xl border border-dashed border-[var(--border-main)] text-xs text-[var(--text-muted)]">
                      {categoryFilter === 'Favorite'
                        ? 'Belum ada template yang ditandai Favorit.'
                        : 'Tidak ada template yang cocok dengan pencarian.'}
                    </div>
                  ) : filteredTemplates.map(t => {
                    const isRoleAllowed = isTemplateAllowedForRole(t);
                    const isItemViolated = (strictHierarchyMode && t.tingkatWewenang && !t.tingkatWewenang.includes(kodeTingkat)) || !isRoleAllowed;
                    const isCustomDbTemplate = !t.id.startsWith('default-');
                    const starred = isFavorite('template_surat', t.id);
                    const catLabel = t.isRapat
                      ? 'Surat Rapat'
                      : t.category === 'Internal'
                      ? 'Internal (A)'
                      : t.category === 'Eksternal'
                      ? 'Eksternal (B)'
                      : t.category === 'NU_Banom'
                      ? 'NU & Banom (C)'
                      : t.category;
                    const tplCodePreview = inferSpecialCodeFromTemplate({
                      name: t.name,
                      type: t.type,
                      category: t.category,
                      indeks: t.indeks,
                      kodeIndeksKhusus: t.kodeIndeksKhusus,
                      organisasi: selectedOrgChoice,
                    });
                    const officialBadgeCode =
                      tplCodePreview.codeMode === 'KHUSUS'
                        ? resolveSpecialCodeForOrg(tplCodePreview.specialCode, t.indeks, selectedOrgChoice)
                        : t.category === 'Eksternal'
                        ? 'B'
                        : t.category === 'NU_Banom'
                        ? 'C'
                        : 'A';

                    return (
                      <div
                        key={t.id}
                        className={cn(
                          "rounded-xl border transition-colors flex items-stretch",
                          selectedTemplate?.id === t.id
                            ? "bg-emerald-600/12 border-emerald-500/60 text-[var(--text-main)]"
                            : "bg-[var(--bg-app)]/70 border-[var(--border-main)] text-[var(--text-muted)] hover:border-emerald-500/35 hover:text-[var(--text-main)]",
                          isItemViolated && "opacity-65"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectTemplate(t)}
                          className="flex-1 text-left px-3 py-2.5 flex flex-col gap-0.5 min-w-0"
                        >
                          <div className="flex items-center gap-1.5 font-bold text-xs text-[var(--text-main)]">
                            {!isRoleAllowed && <Lock size={12} className="text-red-400 shrink-0" />}
                            <span className="truncate">{t.name}</span>
                          </div>
                          <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                            <span>{catLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-emerald-400 font-semibold">Kode {officialBadgeCode}</span>
                            {t.tingkatWewenang && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{t.tingkatWewenang.join('/')}</span>
                              </>
                            )}
                            {isCustomDbTemplate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-teal-400 font-semibold">Kustom</span>
                              </>
                            )}
                            {(!isRoleAllowed || isItemViolated) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-400 font-semibold">
                                  {t.requiresSKAuthority ? 'Khusus PC' : `Bukan ${kodeTingkat}`}
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const added = await toggleFavorite({
                              itemId: t.id,
                              type: 'template_surat',
                              title: t.name,
                              subtitle: `${t.organisasi} · ${t.type} (Indeks ${t.indeks || '03'})`,
                              route: buildFavoriteRoute('/templates', t.id),
                            });
                            showToast(
                              added ? 'Template ditambahkan ke Favorit' : 'Template dihapus dari Favorit',
                              'success'
                            );
                          }}
                          title={starred ? 'Hapus dari Favorit' : 'Simpan ke Favorit'}
                          aria-label={starred ? 'Hapus dari Favorit' : 'Simpan ke Favorit'}
                          className={cn(
                            "px-2.5 flex items-center justify-center border-l border-[var(--border-main)] transition-colors",
                            !(isCustomDbTemplate && canEditOrDeleteTemplates) && "rounded-r-xl",
                            starred ? "text-amber-400" : "text-zinc-500 hover:text-amber-400"
                          )}
                        >
                          <Star size={14} className={cn(starred && "fill-amber-400")} />
                        </button>
                        {isCustomDbTemplate && canEditOrDeleteTemplates && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomTemplate(t.id, t.name)}
                            title="Hapus template kustom"
                            className="px-2.5 flex items-center justify-center text-rose-400 hover:bg-rose-500/10 rounded-r-xl border-l border-[var(--border-main)] transition-colors"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 2: KOP PIMPINAN & PENOMORAN SURAT */}
            {editorStep === 2 && (
              <div className="space-y-5">
                {/* Bagian Kop & Pimpinan */}
                <div className="space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-[var(--text-main)]">Kop Pimpinan &amp; Wilayah</h2>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Pilih tingkat kepengurusan untuk mengatur Kop Surat secara otomatis.
                    </p>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {(['PC', 'PAC', 'PK', 'PR'] as const).map((lvl) => {
                      const isAllowed = allowedPresets.includes(lvl);
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            if (!isAllowed) {
                              showToast(`Hak Akses Dibatasi: Akun (${userLevel}) tidak berwenang untuk tingkat ${lvl}.`, 'error');
                              return;
                            }
                            applyLevelPreset(lvl);
                          }}
                          className={cn(
                            "py-2 px-2 rounded-xl border text-[11px] font-bold transition-colors flex items-center justify-center gap-1",
                            kodeTingkat === lvl
                              ? "bg-emerald-600 border-emerald-500 text-white"
                              : isAllowed
                              ? "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40"
                              : "bg-zinc-900/60 border-zinc-800 text-zinc-600 cursor-not-allowed opacity-50"
                          )}
                        >
                          {!isAllowed && <Lock size={11} className="text-amber-500 shrink-0" />}
                          <span>{lvl}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick-select Wilayah Cirebon sesuai tingkat */}
                  {kodeTingkat === 'PAC' && (
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Pilih Kecamatan (Kab. Cirebon)
                      </label>
                      <select
                        value={KECAMATAN_CIREBON.find(k => namaWilayah.toUpperCase().includes(k)) || ''}
                        onChange={(e) => {
                          if (e.target.value) {
                            setNamaWilayah(`KECAMATAN ${e.target.value}`);
                            setKodeWilayah(`10.20.${String((KECAMATAN_CIREBON as readonly string[]).indexOf(e.target.value) + 1).padStart(2, '0')}`);
                            setAlamatSekretariat(`Jl. Raya ${e.target.value}, Kab. Cirebon`);
                            setKontakWebsite(`Email: pacipnu.${e.target.value.toLowerCase()}@gmail.com`);
                          }
                        }}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="">-- Pilih Kecamatan --</option>
                        {KECAMATAN_CIREBON.map(k => (
                          <option key={k} value={k}>Kecamatan {k}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {kodeTingkat === 'PR' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Filter Kecamatan</label>
                        <select
                          value={selectedKecamatanPr}
                          onChange={(e) => setSelectedKecamatanPr(e.target.value)}
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none"
                        >
                          <option value="SEMUA">Semua Kecamatan</option>
                          {KECAMATAN_CIREBON.map(k => (
                            <option key={k} value={k}>{k}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Pilih Desa / Kelurahan</label>
                        <select
                          value={
                            selectedKecamatanPr !== 'SEMUA' && DESA_PER_KECAMATAN[selectedKecamatanPr]
                              ? (DESA_PER_KECAMATAN[selectedKecamatanPr].find(d => namaWilayah.toUpperCase() === `DESA ${d.toUpperCase()}`) || '')
                              : (getAllDesaList().find(d => namaWilayah.toUpperCase() === `DESA ${d.desa}`)?.desa || '')
                          }
                          onChange={(e) => {
                            if (e.target.value) {
                              const desaName = e.target.value;
                              setNamaWilayah(`DESA ${desaName.toUpperCase()}`);
                              const kecName = selectedKecamatanPr !== 'SEMUA' ? selectedKecamatanPr : (getAllDesaList().find(d => d.desa === desaName.toUpperCase())?.kecamatan || 'CIREBON');
                              setAlamatSekretariat(`Sekretariat Bersama PR IPNU-IPPNU Desa ${desaName}, Kec. ${kecName}, Kab. Cirebon`);
                            }
                          }}
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none"
                        >
                          <option value="">-- Pilih Desa --</option>
                          {selectedKecamatanPr !== 'SEMUA' && DESA_PER_KECAMATAN[selectedKecamatanPr]
                            ? DESA_PER_KECAMATAN[selectedKecamatanPr].map(d => (
                                <option key={d} value={d}>Desa {d}</option>
                              ))
                            : getAllDesaList().map(item => (
                                <option key={`${item.kecamatan}-${item.desa}`} value={item.desa}>
                                  {item.label}
                                </option>
                              ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {kodeTingkat === 'PK' && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Kecamatan</label>
                          <select
                            value={selectedKecamatanPk}
                            onChange={(e) => setSelectedKecamatanPk(e.target.value)}
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none"
                          >
                            <option value="SEMUA">Semua Kec.</option>
                            {KECAMATAN_CIREBON.map(k => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Jenjang</label>
                          <select
                            value={selectedJenjangPk}
                            onChange={(e) => setSelectedJenjangPk(e.target.value as any)}
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none"
                          >
                            <option value="Semua">Semua</option>
                            <option value="SLTP">SLTP (SMP/MTs)</option>
                            <option value="SLTA">SLTA (SMA/MA/Pesantren)</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Sekolah / Pondok Pesantren</label>
                        <select
                          value={namaWilayah}
                          onChange={(e) => {
                            if (e.target.value) {
                              setNamaWilayah(e.target.value);
                              const allSchools = getAllSekolahList();
                              const found = allSchools.find(s => s.nama === e.target.value);
                              if (found) {
                                setAlamatSekretariat(`Kompleks ${found.nama}, Kec. ${found.kecamatan}, Kab. Cirebon`);
                                setKontakWebsite(`Email: pk.${found.nama.toLowerCase().replace(/[^a-z0-9]/g, '')}@gmail.com`);
                              }
                            }
                          }}
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none"
                        >
                          <option value="">-- Pilih Sekolah / Pesantren --</option>
                          {(() => {
                            let list = selectedKecamatanPk !== 'SEMUA' && SEKOLAH_PER_KECAMATAN[selectedKecamatanPk]
                              ? SEKOLAH_PER_KECAMATAN[selectedKecamatanPk]
                              : getAllSekolahList();
                            if (selectedJenjangPk !== 'Semua') {
                              list = list.filter(s => s.jenjang === selectedJenjangPk);
                            }
                            return list.map((s, idx) => (
                              <option key={`${s.nama}-${idx}`} value={s.nama}>
                                {s.nama} ({s.jenis}) - Kec. {s.kecamatan}
                              </option>
                            ));
                          })()}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Nama Wilayah / Lembaga
                      </label>
                      <input
                        type="text"
                        value={namaWilayah}
                        onChange={(e) => setNamaWilayah(e.target.value.toUpperCase())}
                        placeholder="KABUPATEN CIREBON"
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Masa Khidmat</label>
                      <input
                        type="text"
                        value={masaKhidmat}
                        onChange={(e) => setMasaKhidmat(e.target.value)}
                        placeholder={computeDefaultMasaKhidmatPeriod(kodeTingkat)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Disclosure: Detail Kop & Alamat */}
                  <button
                    type="button"
                    onClick={() => setShowKopAdvanced(!showKopAdvanced)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    <ChevronDown size={14} className={cn("transition-transform", showKopAdvanced && "rotate-180")} />
                    <span>{showKopAdvanced ? 'Sembunyikan detail kop & alamat' : 'Sesuaikan teks kop, kode wilayah & alamat'}</span>
                  </button>

                  {showKopAdvanced && (
                    <div className="space-y-2.5 pt-2 border-t border-[var(--border-main)]">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[10.5px] font-medium text-[var(--text-muted)] block mb-1">Teks Tingkat Pimpinan</label>
                          <input
                            type="text"
                            value={tingkatPimpinan}
                            onChange={(e) => setTingkatPimpinan(e.target.value.toUpperCase())}
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-main)]"
                          />
                        </div>
                        <div>
                          <label className="text-[10.5px] font-medium text-[var(--text-muted)] block mb-1">Kode Wilayah</label>
                          <input
                            type="text"
                            value={kodeWilayah}
                            onChange={(e) => setKodeWilayah(e.target.value)}
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-xs font-mono text-[var(--text-main)]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10.5px] font-medium text-[var(--text-muted)] flex items-center justify-between gap-1.5 mb-1">
                          <span>Alamat Sekretariat</span>
                          <MapPin size={11} className="text-emerald-500 shrink-0" />
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={alamatSekretariat}
                            onChange={(e) => setAlamatSekretariat(e.target.value)}
                            placeholder="Contoh: Gedung PCNU Jl. R. Dewi Sartika No. 09 Sumber"
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-3 pr-8 py-1.5 text-xs text-[var(--text-main)]"
                          />
                          <MapPin size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10.5px] font-medium text-[var(--text-muted)] flex items-center justify-between gap-1.5 mb-1">
                          <span>Email / Website di Kop</span>
                          <Mail size={11} className="text-emerald-500 shrink-0" />
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={kontakWebsite}
                            onChange={(e) => setKontakWebsite(e.target.value)}
                            placeholder="Contoh: Email: pcipnucirebon@gmail.com"
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-3 pr-8 py-1.5 text-xs text-[var(--text-main)]"
                          />
                          <Mail size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10.5px] font-medium text-[var(--text-muted)] flex items-center justify-between gap-1.5 mb-1">
                          <span>No. Telp / HP di Kop</span>
                          <Phone size={11} className="text-emerald-500 shrink-0" />
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={noHpKop}
                            onChange={(e) => setNoHpKop(e.target.value)}
                            placeholder="Contoh: No. HP: 0812-3456-7890"
                            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl pl-3 pr-8 py-1.5 text-xs text-[var(--text-main)]"
                          />
                          <Phone size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Bagian Tanggal & Penomoran */}
                <div className="space-y-3 pt-4 border-t border-[var(--border-main)]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[var(--text-main)]">Tanggal &amp; Nomor Surat</h2>
                  </div>

                  {/* Readout Nomor Surat */}
                  <div className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                    <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">Nomor Surat Aktif</span>
                    <p className="font-mono tabular-nums text-xs font-bold text-emerald-400 break-all mt-0.5">
                      {currentLetterNumber}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Tanggal Surat</label>
                      <input
                        type="date"
                        value={tanggalPenerbitan}
                        onChange={(e) => setTanggalPenerbitan(e.target.value)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Kota Penerbitan</label>
                      <input
                        type="text"
                        value={kotaPenerbitan}
                        onChange={(e) => setKotaPenerbitan(e.target.value)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-semibold text-[var(--text-muted)]">Tanggal Hijriyah</label>
                        <button
                          type="button"
                          onClick={() => {
                            setHijriManuallyEdited(false);
                            setTanggalHijriyah(formatHijriDate(tanggalPenerbitan));
                          }}
                          className="text-[10px] font-bold text-emerald-400 hover:underline"
                        >
                          Auto
                        </button>
                      </div>
                      <input
                        type="text"
                        value={tanggalHijriyah}
                        onChange={(e) => {
                          setHijriManuallyEdited(true);
                          setTanggalHijriyah(e.target.value);
                        }}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Jenis Penomoran Surat
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                        <button
                          type="button"
                          onClick={() => setKodeMode('UMUM')}
                          className={cn(
                            "py-1.5 rounded-lg text-[11px] font-bold transition-colors",
                            kodeMode === 'UMUM'
                              ? "bg-emerald-600 text-white"
                              : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                          )}
                        >
                          Umum (A / B / C)
                        </button>
                        <button
                          type="button"
                          onClick={() => setKodeMode('KHUSUS')}
                          className={cn(
                            "py-1.5 rounded-lg text-[11px] font-bold transition-colors",
                            kodeMode === 'KHUSUS'
                              ? "bg-emerald-600 text-white"
                              : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                          )}
                        >
                          Khusus (SK, SM, SE)
                        </button>
                      </div>
                    </div>
                  </div>

                  {kodeMode === 'UMUM' ? (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block">
                        Klasifikasi Surat Resmi (A / B / C)
                      </label>
                      <select
                        value={klasifikasi}
                        onChange={(e) => setKlasifikasi(e.target.value as LetterClassificationCode)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        {OFFICIAL_LETTER_CLASSIFICATIONS.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                        {OFFICIAL_LETTER_CLASSIFICATIONS.find((c) => c.code === klasifikasi)?.description}
                      </p>
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[10.5px] text-amber-200/90 leading-snug">
                        <strong className="text-amber-300">Catatan Kategori D:</strong> {CLASSIFICATION_D_OFFICIAL_NOTE}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block">
                        Kode Indeks Khusus (Pedoman Konbes 2024)
                      </label>
                      <select
                        value={resolveSpecialCodeForOrg(kodeKhusus, indeksSurat, selectedOrgChoice)}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setKodeKhusus(nextCode);
                          const matched = OFFICIAL_SPECIAL_INDEX_CODES.find((opt) => opt.code === nextCode);
                          if (matched) {
                            setIndeksSurat(matched.legacyNumericIndeks);
                          }
                        }}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        {OFFICIAL_SPECIAL_INDEX_CODES.filter((opt) =>
                          opt.orgs.includes(selectedOrgChoice)
                        ).map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Nomor Urut</label>
                      <input
                        type="text"
                        value={nomorUrut}
                        onChange={(e) => setNomorUrut(e.target.value)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Periodisasi (Romawi)</label>
                      <input
                        type="text"
                        value={periodisasi}
                        onChange={(e) => setPeriodisasi(e.target.value.toUpperCase())}
                        placeholder="XX / XVI / XII"
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                  <p className="text-[10.5px] text-teal-400 leading-snug">
                    {selectedOrgChoice === 'IPPNU'
                      ? 'Rumus PP IPPNU Konbes 2024: [No]/[Tingkat]/[Kode]/7455/[Periodisasi]/[Bulan]/[4-Digit Tahun].'
                      : selectedOrgChoice === 'BERSAMA'
                      ? 'Rumus Surat Bersama: Panitia memakai Pan-[ACARA]/IPNU-IPPNU, SKB memakai SKB/IPNU-IPPNU, umum memakai IPNU-IPPNU/[Periodisasi]/7354-7455.'
                      : 'Rumus PP IPNU Konbes II 2024: [No]/[Tingkat]/[Kode]/[Periodisasi]/7354/[Bulan]/[2-Digit Tahun].'}
                  </p>

                  {/* Mode Panitia */}
                  <label className="flex items-center justify-between py-2 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] cursor-pointer">
                    <span className="text-[11px] font-semibold text-[var(--text-main)]">
                      Mode Surat Kepanitiaan (Pan-{namaAcaraPanitia || 'ACARA'})
                    </span>
                    <input
                      type="checkbox"
                      checked={isPanitiaMode}
                      onChange={(e) => setIsPanitiaMode(e.target.checked)}
                      className="rounded accent-amber-500 w-4 h-4"
                    />
                  </label>

                  {isPanitiaMode && (
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Nama Acara Kepanitiaan</label>
                      <input
                        type="text"
                        value={namaAcaraPanitia}
                        onChange={(e) => setNamaAcaraPanitia(e.target.value.toUpperCase())}
                        placeholder="MAKESTA / LAKMUD"
                        className="w-full bg-[var(--bg-app)] border border-amber-500/40 rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-300"
                      />
                    </div>
                  )}

                  {/* Disclosure: Nomor Manual & Nomor Agenda */}
                  <button
                    type="button"
                    onClick={() => setShowNumberAdvanced(!showNumberAdvanced)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    <ChevronDown size={14} className={cn("transition-transform", showNumberAdvanced && "rotate-180")} />
                    <span>{showNumberAdvanced ? 'Sembunyikan nomor manual & rujukan' : 'Ubah nomor manual atau nomor agenda rujukan'}</span>
                  </button>

                  {showNumberAdvanced && (
                    <div className="space-y-2.5 pt-2 border-t border-[var(--border-main)]">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10.5px] font-medium text-[var(--text-muted)]">Nomor Surat Manual (Opsional)</label>
                          {manualNomorSurat && (
                            <button
                              type="button"
                              onClick={() => setManualNomorSurat('')}
                              className="text-[10px] font-bold text-emerald-400 hover:underline"
                            >
                              Reset Otomatis
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={manualNomorSurat}
                          onChange={(e) => setManualNomorSurat(e.target.value)}
                          placeholder={currentComputedNumber}
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-xs font-mono text-emerald-400"
                        />
                      </div>
                      <div>
                        <label className="text-[10.5px] font-medium text-[var(--text-muted)] block mb-1">Nomor Surat Rujukan (untuk Surat Balasan)</label>
                        <input
                          type="text"
                          value={nomorAgenda}
                          onChange={(e) => setNomorAgenda(e.target.value)}
                          placeholder="048/AG-PC/2026"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-xs font-mono text-[var(--text-main)]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: ISI SURAT & DETAIL KEGIATAN */}
            {editorStep === 3 && (
              <div className="space-y-3.5">
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-main)]">Isi Surat &amp; Detail Tujuan</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Perubahan langsung terlihat pada pratinjau surat di sebelah kanan.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Perihal / Hal</label>
                    <input
                      type="text"
                      value={perihal}
                      onChange={(e) => setPerihal(e.target.value)}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Lampiran</label>
                    <input
                      type="text"
                      value={lampiran}
                      onChange={(e) => setLampiran(e.target.value)}
                      placeholder="-"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Penerima / Pihak Terkait</label>
                    <input
                      type="text"
                      value={penerimaTujuan}
                      onChange={(e) => setPenerimaTujuan(e.target.value)}
                      placeholder="Contoh: Ketua PAC / Nama Kader"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Alamat Tujuan</label>
                    <input
                      type="text"
                      value={alamatTujuan}
                      onChange={(e) => setAlamatTujuan(e.target.value)}
                      placeholder="Contoh: di Tempat"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Hari &amp; Tanggal Kegiatan</label>
                    <input
                      type="text"
                      value={hariTanggalKegiatan}
                      onChange={(e) => setHariTanggalKegiatan(e.target.value)}
                      placeholder="Sabtu, 12 Desember 2026"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Waktu</label>
                    <input
                      type="text"
                      value={waktuKegiatan}
                      onChange={(e) => setWaktuKegiatan(e.target.value)}
                      placeholder="09.00"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Tempat / Lokasi</label>
                    <input
                      type="text"
                      value={tempatKegiatan}
                      onChange={(e) => setTempatKegiatan(e.target.value)}
                      placeholder="Aula PCNU Kab. Cirebon"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Agenda / Keperluan</label>
                    <input
                      type="text"
                      value={agendaSurat}
                      onChange={(e) => setAgendaSurat(e.target.value)}
                      placeholder="Rapat Koordinasi / Makesta"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">NIA Pihak (Tugas/Mandat/SKt)</label>
                    <input
                      type="text"
                      value={niaPihak}
                      onChange={(e) => setNiaPihak(e.target.value)}
                      placeholder="10.20.01.00125"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">Jabatan Pihak (Opsional)</label>
                    <input
                      type="text"
                      value={jabatanPihak}
                      onChange={(e) => setJabatanPihak(e.target.value)}
                      placeholder="Wakil Ketua / Delegasi"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-main)] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                      <Edit3 size={13} className="text-emerald-400" /> Edit Naskah Surat
                    </label>
                    {selectedTemplate && (
                      <button
                        type="button"
                        onClick={() => setEditableBodyText(selectedTemplate.body)}
                        className="text-[11px] font-bold text-emerald-400 hover:underline"
                      >
                        Reset Teks
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={7}
                    value={editableBodyText}
                    onChange={(e) => setEditableBodyText(e.target.value)}
                    placeholder="Ketik atau sesuaikan isi surat..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 text-xs font-mono leading-relaxed text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Placeholder seperti <span className="font-mono">[NOMOR_LENGKAP]</span>, <span className="font-mono">[HARI_TANGGAL]</span>, <span className="font-mono">[TEMPAT]</span>, <span className="font-mono">[NIA]</span> otomatis terisi.
                  </p>
                </div>

                {/* Lampiran Tambahan & Surat Multi-Halaman */}
                <div className="pt-3 border-t border-[var(--border-main)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                        <FileText size={13} className="text-emerald-400" />
                        <span>Lampiran Tambahan &amp; Multi-Halaman ({attachments.length})</span>
                      </h3>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Rekomendasi untuk surat ini:{' '}
                        <strong className="text-emerald-400">
                          {
                            ATTACHMENT_KIND_OPTIONS.find(
                              (opt) => opt.kind === inferAttachmentPresetForTemplate(selectedTemplate)
                            )?.label
                          }
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={newAttachmentKind}
                      onChange={(e) => setNewAttachmentKind(e.target.value as AttachmentLayoutKind)}
                      className="flex-1 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      {ATTACHMENT_KIND_OPTIONS.map((opt) => (
                        <option key={opt.kind} value={opt.kind}>
                          {opt.label} — {opt.shortDesc}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const nextSheet = createDefaultAttachmentSheet(
                          newAttachmentKind,
                          attachments.length,
                          agendaSurat || perihal || selectedTemplate?.name
                        );
                        setAttachments((prev) => [...prev, nextSheet]);
                        showToast(`Lampiran ${toRomanNumeral(attachments.length + 1)} ditambahkan ke surat.`, 'success');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Tambah Lembar</span>
                    </button>
                  </div>

                  {attachments.length > 0 && (
                    <div className="space-y-3">
                      {attachments.map((att, attIdx) => (
                        <div
                          key={att.id}
                          className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] pb-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-black uppercase">
                                Lampiran {toRomanNumeral(attIdx + 1)}
                              </span>
                              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                                {ATTACHMENT_KIND_OPTIONS.find((o) => o.kind === att.kind)?.label}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-[10px] font-bold cursor-pointer"
                            >
                              <Trash2 size={11} />
                              <span>Hapus</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
                                Judul Halaman Lampiran
                              </label>
                              <input
                                type="text"
                                value={att.title}
                                onChange={(e) =>
                                  setAttachments((prev) =>
                                    prev.map((item) =>
                                      item.id === att.id ? { ...item, title: e.target.value } : item
                                    )
                                  )
                                }
                                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
                                Keterangan / Tentang (Header)
                              </label>
                              <input
                                type="text"
                                value={att.subtitle || ''}
                                onChange={(e) =>
                                  setAttachments((prev) =>
                                    prev.map((item) =>
                                      item.id === att.id ? { ...item, subtitle: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="Misal: Susunan Pengurus Masa Khidmat ..."
                                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                              />
                            </div>
                          </div>

                          {att.kind !== 'dokumen_teks' && att.columns.length > 0 && (
                            <div className="space-y-2">
                              <div>
                                <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
                                  Kalimat Pengantar Lampiran
                                </label>
                                <input
                                  type="text"
                                  value={att.introText || ''}
                                  onChange={(e) =>
                                    setAttachments((prev) =>
                                      prev.map((item) =>
                                        item.id === att.id ? { ...item, introText: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                                    Tabel Data ({att.rows.length} baris)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAttachments((prev) =>
                                        prev.map((item) =>
                                          item.id === att.id
                                            ? {
                                                ...item,
                                                rows: [
                                                  ...item.rows,
                                                  item.columns.map((col, ci) =>
                                                    ci === 0 && col.toLowerCase() === 'no'
                                                      ? String(item.rows.length + 1)
                                                      : ''
                                                  ),
                                                ],
                                              }
                                            : item
                                        )
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[10px] font-bold cursor-pointer"
                                  >
                                    <Plus size={11} />
                                    <span>Tambah Baris</span>
                                  </button>
                                </div>

                                <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-[var(--bg-card)] border-b border-[var(--border-main)]">
                                      <tr>
                                        {att.columns.map((col, colIdx) => (
                                          <th key={colIdx} className="p-1.5 text-left font-bold text-[var(--text-muted)]">
                                            <input
                                              type="text"
                                              value={col}
                                              onChange={(e) =>
                                                setAttachments((prev) =>
                                                  prev.map((item) =>
                                                    item.id === att.id
                                                      ? {
                                                          ...item,
                                                          columns: item.columns.map((c, idx) =>
                                                            idx === colIdx ? e.target.value : c
                                                          ),
                                                        }
                                                      : item
                                                  )
                                                )
                                              }
                                              className="w-full bg-transparent font-bold text-[10px] text-[var(--text-main)] focus:outline-none"
                                            />
                                          </th>
                                        ))}
                                        <th className="w-7" />
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--border-main)]">
                                      {att.rows.map((row, rIdx) => (
                                        <tr key={rIdx}>
                                          {att.columns.map((_, cIdx) => (
                                            <td key={cIdx} className="p-1">
                                              <input
                                                type="text"
                                                value={row[cIdx] ?? ''}
                                                onChange={(e) =>
                                                  setAttachments((prev) =>
                                                    prev.map((item) =>
                                                      item.id === att.id
                                                        ? {
                                                            ...item,
                                                            rows: item.rows.map((r, ri) =>
                                                              ri === rIdx
                                                                ? item.columns.map((__, ci) =>
                                                                    ci === cIdx ? e.target.value : r[ci] ?? ''
                                                                  )
                                                                : r
                                                            ),
                                                          }
                                                        : item
                                                    )
                                                  )
                                                }
                                                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-md px-1.5 py-1 text-[11px] text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                              />
                                            </td>
                                          ))}
                                          <td className="p-1 text-center">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setAttachments((prev) =>
                                                  prev.map((item) =>
                                                    item.id === att.id
                                                      ? {
                                                          ...item,
                                                          rows: item.rows.filter((_, ri) => ri !== rIdx),
                                                        }
                                                      : item
                                                  )
                                                )
                                              }
                                              className="p-1 text-rose-400 hover:bg-rose-500/10 rounded cursor-pointer"
                                              title="Hapus baris"
                                            >
                                              <X size={12} />
                                            </button>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          )}

                          {(att.kind === 'dokumen_teks' || Boolean(att.bodyText)) && (
                            <div>
                              <label className="text-[10px] font-semibold text-[var(--text-muted)] block mb-1">
                                Isi Teks / Lanjutan Naskah Halaman {toRomanNumeral(attIdx + 1)}
                              </label>
                              <textarea
                                rows={4}
                                value={att.bodyText || ''}
                                onChange={(e) =>
                                  setAttachments((prev) =>
                                    prev.map((item) =>
                                      item.id === att.id ? { ...item, bodyText: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="Tulis naskah lanjutan atau keterangan tambahan pada lembar lampiran ini..."
                                className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg p-2.5 text-xs font-mono text-[var(--text-main)]"
                              />
                            </div>
                          )}

                          <label className="flex items-center justify-between pt-1 text-[11px] text-[var(--text-main)] cursor-pointer">
                            <span>Tampilkan blok TTD &amp; Stempel di akhir lampiran ini</span>
                            <input
                              type="checkbox"
                              checked={Boolean(att.includeSignatory)}
                              onChange={(e) =>
                                setAttachments((prev) =>
                                  prev.map((item) =>
                                    item.id === att.id
                                      ? { ...item, includeSignatory: e.target.checked }
                                      : item
                                  )
                                )
                              }
                              className="rounded accent-emerald-500 w-4 h-4"
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 4: PENANDATANGAN, TTD DIGITAL & STEMPEL */}
            {editorStep === 4 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-main)]">Pengesahan, TTD &amp; Stempel</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Isi nama pejabat penandatangan, gambar langsung atau unggah gambar TTD, lalu unggah stempel resmi.
                  </p>
                </div>

                {/* Panitia Signatories */}
                {isPanitiaMode && (
                  <div className="space-y-3 pb-3 border-b border-[var(--border-main)]">
                    <span className="text-[11px] font-bold text-amber-400 block">Panitia Pelaksana</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={namaKetuaPanitia}
                          onChange={(e) => setNamaKetuaPanitia(e.target.value)}
                          placeholder="Nama Ketua Panitia"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                        />
                        {renderSignatureControls(
                          'ketuaPanitia',
                          sigKetuaPanitia,
                          () => setSigKetuaPanitia(null),
                          'TTD Ketua Panitia',
                          'bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30'
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={namaSekretarisPanitia}
                          onChange={(e) => setNamaSekretarisPanitia(e.target.value)}
                          placeholder="Nama Sekretaris Panitia"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                        />
                        {renderSignatureControls(
                          'sekretarisPanitia',
                          sigSekretarisPanitia,
                          () => setSigSekretarisPanitia(null),
                          'TTD Sekretaris Panitia',
                          'bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30'
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pimpinan Harian Signatories (Combined Name + NIA + TTD Digital / Upload TTD) */}
                {selectedOrgChoice === 'BERSAMA' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-[var(--text-muted)] block">Ketua IPNU</label>
                        <input
                          type="text"
                          value={namaKetua}
                          onChange={(e) => setNamaKetua(e.target.value)}
                          placeholder="Nama Ketua IPNU"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                        />
                        <input
                          type="text"
                          value={niaKetua}
                          onChange={(e) => setNiaKetua(e.target.value)}
                          placeholder="NIA (Opsional)"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                        />
                        {renderSignatureControls(
                          'ketua',
                          sigKetua,
                          () => setSigKetua(null),
                          'TTD Digital',
                          'bg-emerald-600 hover:bg-emerald-500 text-white'
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-[var(--text-muted)] block">Ketua IPPNU</label>
                        <input
                          type="text"
                          value={namaKetuaIppnu}
                          onChange={(e) => setNamaKetuaIppnu(e.target.value)}
                          placeholder="Nama Ketua IPPNU"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                        />
                        <input
                          type="text"
                          value={niaKetuaIppnu}
                          onChange={(e) => setNiaKetuaIppnu(e.target.value)}
                          placeholder="NIA (Opsional)"
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                        />
                        {renderSignatureControls(
                          'ketuaIppnu',
                          sigKetuaIppnu,
                          () => setSigKetuaIppnu(null),
                          'TTD Digital',
                          'bg-teal-600 hover:bg-teal-500 text-white'
                        )}
                      </div>
                    </div>

                    {!isPanitiaMode && (
                      <div className="space-y-2.5 pt-2 border-t border-[var(--border-main)]">
                        <label className="flex items-center justify-between cursor-pointer text-[11px] font-semibold text-[var(--text-main)]">
                          <span>Sertakan Sekretaris IPNU &amp; IPPNU</span>
                          <input
                            type="checkbox"
                            checked={showBersamaSekretaris}
                            onChange={(e) => setShowBersamaSekretaris(e.target.checked)}
                            className="rounded accent-emerald-500 w-4 h-4"
                          />
                        </label>
                        {showBersamaSekretaris && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={namaSekretaris}
                                onChange={(e) => setNamaSekretaris(e.target.value)}
                                placeholder="Nama Sekretaris IPNU"
                                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                              />
                              <input
                                type="text"
                                value={niaSekretaris}
                                onChange={(e) => setNiaSekretaris(e.target.value)}
                                placeholder="NIA Sekretaris IPNU"
                                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                              />
                              {renderSignatureControls(
                                'sekretaris',
                                sigSekretaris,
                                () => setSigSekretaris(null),
                                'TTD Sekretaris IPNU',
                                'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30'
                              )}
                            </div>
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={namaSekretarisIppnu}
                                onChange={(e) => setNamaSekretarisIppnu(e.target.value)}
                                placeholder="Nama Sekretaris IPPNU"
                                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                              />
                              <input
                                type="text"
                                value={niaSekretarisIppnu}
                                onChange={(e) => setNiaSekretarisIppnu(e.target.value)}
                                placeholder="NIA Sekretaris IPPNU"
                                className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                              />
                              {renderSignatureControls(
                                'sekretarisIppnu',
                                sigSekretarisIppnu,
                                () => setSigSekretarisIppnu(null),
                                'TTD Sekretaris IPPNU',
                                'bg-teal-600/20 hover:bg-teal-600/30 text-teal-300 border border-teal-500/30'
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block">Ketua ({selectedOrgChoice})</label>
                      <input
                        type="text"
                        value={namaKetua}
                        onChange={(e) => setNamaKetua(e.target.value)}
                        placeholder={`Nama Ketua ${selectedOrgChoice}`}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                      <input
                        type="text"
                        value={niaKetua}
                        onChange={(e) => setNiaKetua(e.target.value)}
                        placeholder="NIA (Opsional)"
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                      />
                      {renderSignatureControls(
                        'ketua',
                        sigKetua,
                        () => setSigKetua(null),
                        'TTD Digital',
                        'bg-emerald-600 hover:bg-emerald-500 text-white'
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block">Sekretaris ({selectedOrgChoice})</label>
                      <input
                        type="text"
                        value={namaSekretaris}
                        onChange={(e) => setNamaSekretaris(e.target.value)}
                        placeholder={`Nama Sekretaris ${selectedOrgChoice}`}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                      <input
                        type="text"
                        value={niaSekretaris}
                        onChange={(e) => setNiaSekretaris(e.target.value)}
                        placeholder="NIA (Opsional)"
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-[11px] font-mono text-[var(--text-main)]"
                      />
                      {renderSignatureControls(
                        'sekretaris',
                        sigSekretaris,
                        () => setSigSekretaris(null),
                        'TTD Digital',
                        'bg-emerald-600 hover:bg-emerald-500 text-white'
                      )}
                    </div>
                  </div>
                )}

                {/* Stempel Resmi */}
                <div className="pt-3 border-t border-[var(--border-main)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[var(--text-main)]">Stempel Resmi Organisasi / Panitia</span>
                    {stempelUrl && <span className="text-[10px] font-bold text-teal-400">Terpasang</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 cursor-pointer py-2 px-3 bg-[var(--bg-app)] hover:bg-teal-500/10 border border-[var(--border-main)] text-[var(--text-main)] font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors">
                      <Upload size={13} className="text-teal-400" />
                      <span>{stempelUrl ? 'Ganti Gambar Stempel' : 'Unggah Stempel (PNG/JPG)'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              if (ev.target?.result) {
                                setStempelUrl(ev.target.result as string);
                                showToast('Stempel resmi berhasil diunggah!', 'success');
                              }
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </label>
                    {stempelUrl && (
                      <button
                        type="button"
                        onClick={() => setStempelUrl(null)}
                        className="p-2 text-rose-400 hover:bg-rose-500/10 rounded-xl border border-[var(--border-main)] transition-colors"
                        title="Hapus Stempel"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Toggle Mengetahui */}
                <div className={cn(
                  "pt-3 border-t border-[var(--border-main)] space-y-1",
                  (isPanitiaMode || isKeputusanTemplate || isDokumenTemplate) && "opacity-55"
                )}>
                  <label className={cn(
                    "flex items-center justify-between",
                    (isPanitiaMode || isKeputusanTemplate || isDokumenTemplate) ? "cursor-not-allowed" : "cursor-pointer"
                  )}>
                    <span className="text-[11px] font-semibold text-[var(--text-main)]">
                      Tambahkan frasa &quot;MENGETAHUI,&quot; di atas pimpinan
                    </span>
                    <input
                      type="checkbox"
                      checked={isMengetahuiMode}
                      disabled={isPanitiaMode || isKeputusanTemplate || isDokumenTemplate}
                      onChange={(e) => setIsMengetahuiMode(e.target.checked)}
                      className="rounded accent-emerald-500 w-4 h-4 disabled:cursor-not-allowed"
                    />
                  </label>
                  {(isPanitiaMode || isKeputusanTemplate || isDokumenTemplate) && (
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Otomatis diatur oleh format Panitia / SK / Berita Acara.
                    </p>
                  )}
                </div>

                {/* Disclosure: Kirim Notifikasi Status Persuratan */}
                <div className="pt-2 border-t border-[var(--border-main)] space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowNotifPanel(!showNotifPanel)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-400 hover:text-blue-300"
                  >
                    <ChevronDown size={14} className={cn("transition-transform", showNotifPanel && "rotate-180")} />
                    <span>Kirim Notifikasi Status Persuratan</span>
                  </button>

                  {showNotifPanel && (
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          sendAdminNotification({
                            title: `Surat Disetujui: ${selectedTemplate?.name || 'Surat Resmi'}`,
                            message: `Surat no. ${currentLetterNumber} perihal ${perihal} telah disetujui dan diverifikasi oleh Pimpinan ${kodeTingkat} ${namaWilayah}.`,
                            category: 'PERSURATAN',
                            statusTag: 'DISETUJUI',
                            targetRole: 'pengurus',
                            targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'],
                            targetTingkat: kodeTingkat,
                            targetBanom: selectedTemplate?.organisasi,
                            letterNumber: currentLetterNumber,
                            senderName: user?.displayName || 'Sekretariat',
                            senderRole: userRole || kodeTingkat || 'PC',
                            createdBy: user?.uid || 'system',
                            link: '/template-surat',
                          });
                          showToast('Notifikasi status SURAT DISETUJUI berhasil dikirim!', 'success');
                        }}
                        className="py-2 px-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 rounded-xl text-[11px] font-bold"
                      >
                        Disetujui
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          sendAdminNotification({
                            title: `Revisi Administrasi Surat: ${selectedTemplate?.name || 'Surat Resmi'}`,
                            message: `Surat no. ${currentLetterNumber} memerlukan revisi tata naskah/penomoran sesuai Pedoman Administrasi PP IPNU-IPPNU. Mohon sesuaikan kembali.`,
                            category: 'PERSURATAN',
                            statusTag: 'REVISI',
                            targetRole: 'pengurus',
                            targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'],
                            targetTingkat: kodeTingkat,
                            targetBanom: selectedTemplate?.organisasi,
                            letterNumber: currentLetterNumber,
                            senderName: user?.displayName || 'Sekretariat',
                            senderRole: userRole || kodeTingkat || 'PC',
                            createdBy: user?.uid || 'system',
                            link: '/template-surat',
                          });
                          showToast('Notifikasi REVISI ADMINISTRASI berhasil dikirim!', 'info');
                        }}
                        className="py-2 px-2 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 rounded-xl text-[11px] font-bold"
                      >
                        Revisi
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          sendAdminNotification({
                            title: `Surat Ditolak: ${selectedTemplate?.name || 'Surat Resmi'}`,
                            message: `Pengajuan surat no. ${currentLetterNumber} tidak dapat diproses/ditolak karena ketidaksesuaian hierarki pimpinan atau persyaratan administrasi.`,
                            category: 'PERSURATAN',
                            statusTag: 'DITOLAK',
                            targetRole: 'pengurus',
                            targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'],
                            targetTingkat: kodeTingkat,
                            targetBanom: selectedTemplate?.organisasi,
                            letterNumber: currentLetterNumber,
                            senderName: user?.displayName || 'Sekretariat',
                            senderRole: userRole || kodeTingkat || 'PC',
                            createdBy: user?.uid || 'system',
                            link: '/template-surat',
                          });
                          showToast('Notifikasi SURAT DITOLAK berhasil dikirim!', 'error');
                        }}
                        className="py-2 px-2 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 rounded-xl text-[11px] font-bold"
                      >
                        Ditolak
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Stepper Footer Navigation */}
          <div className="px-5 py-3 bg-[var(--bg-app)] border-t border-[var(--border-main)] flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setEditorStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
              disabled={editorStep === 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft size={14} />
              <span>Sebelumnya</span>
            </button>

            {editorStep < 4 ? (
              <button
                type="button"
                onClick={() => setEditorStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
              >
                <span>
                  {editorStep === 1 ? 'Lanjut: Kop & Nomor' : editorStep === 2 ? 'Lanjut: Isi Surat' : 'Lanjut: TTD & Stempel'}
                </span>
                <ChevronRight size={14} />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  disabled={isAuthorityViolated || isDownloadingPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Download size={14} />
                  <span>{isDownloadingPdf ? 'Menyiapkan...' : 'Unduh PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={isAuthorityViolated}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:bg-[var(--bg-app)] disabled:opacity-50 text-[var(--text-main)] text-xs font-bold transition-colors cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Cetak</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Pratinjau Standar PP IPNU & IPPNU */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] overflow-hidden shadow-xl">
            {/* Clean Preview Header Bar */}
            <div className="px-5 py-3.5 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-bold text-xs text-[var(--text-main)] flex items-center gap-2 truncate">
                  <FileCheck size={15} className="text-emerald-400 shrink-0" />
                  <span className="truncate">
                    Pratinjau {activePaperSpec.label} ({activePaperSpec.dimensionText}) · {selectedOrgChoice === 'BERSAMA' ? 'IPNU-IPPNU' : selectedOrgChoice}{isPanitiaMode ? ' (Panitia)' : ''}
                  </span>
                </h4>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                  {selectedOrgChoice === 'IPNU' && `Arial 11/12pt · ${activePaperSpec.regulationNote}`}
                  {selectedOrgChoice === 'IPPNU' && `Times New Roman 12pt · ${activePaperSpec.regulationNote}`}
                  {selectedOrgChoice === 'BERSAMA' && `Standar Gabungan IPNU & IPPNU · ${activePaperSpec.regulationNote}`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isAuthorityViolated) {
                    showToast(`Hierarki tidak sah: Pimpinan ${kodeTingkat} tidak berwenang menerbitkan "${selectedTemplate?.name}"`, 'error');
                    return;
                  }
                  setIsPDFPreviewOpen(true);
                }}
                disabled={isAuthorityViolated}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border",
                  isAuthorityViolated
                    ? "bg-zinc-900 border-zinc-800 text-zinc-500 cursor-not-allowed opacity-60"
                    : "bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:bg-[var(--bg-app)]"
                )}
              >
                <Eye size={13} className={isAuthorityViolated ? "text-zinc-500" : "text-emerald-400"} />
                <span>Layar Penuh</span>
              </button>
            </div>

            <style>{`
              @media print {
                @page {
                  size: ${activePaperSpec.widthMm}mm ${activePaperSpec.heightMm}mm;
                  margin: 0;
                }
                body * {
                  visibility: hidden !important;
                }
                #official-letter-print-sheet,
                #official-letter-print-sheet * {
                  visibility: visible !important;
                }
                #official-letter-print-sheet {
                  position: absolute !important;
                  left: 0 !important;
                  top: 0 !important;
                  width: ${activePaperSpec.widthMm}mm !important;
                  height: auto !important;
                  min-height: ${activePaperSpec.heightMm}mm !important;
                  padding: 14mm 20mm 18mm 20mm !important;
                  margin: 0 !important;
                  transform: none !important;
                  box-shadow: none !important;
                  border: none !important;
                  overflow: visible !important;
                }
                .letter-attachment-page {
                  break-before: page !important;
                  page-break-before: always !important;
                  border-top: none !important;
                  margin-top: 0 !important;
                  padding-top: 4mm !important;
                }
              }
            `}</style>

            {/* Printable White Sheet Container (1:1 Official Paper Dimensions & 20mm Side Margins) */}
            <div
              ref={previewViewportRef}
              className="p-3 sm:p-4 bg-zinc-200/70 dark:bg-zinc-950/70 overflow-hidden flex justify-center"
            >
              <div
                className="mx-auto shrink-0"
                style={{
                  width: `${Math.round(paperWidthPx * previewScale)}px`,
                  height: `${Math.round(previewSheetHeight * previewScale)}px`,
                }}
              >
                <div
                  id="official-letter-print-sheet"
                  className={cn(
                    "bg-white text-black relative shadow-md border border-gray-300/80 origin-top-left",
                    selectedOrgChoice === 'IPNU' ? "font-sans" : selectedOrgChoice === 'IPPNU' ? "font-serif" : "font-sans"
                  )}
                  style={{
                    width: `${paperWidthPx}px`,
                    minHeight: `${paperHeightPx}px`,
                    padding: '53px 76px 68px 76px',
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    fontFamily:
                      selectedOrgChoice === 'IPNU'
                        ? 'Arial, Helvetica, sans-serif'
                        : selectedOrgChoice === 'IPPNU'
                        ? "'Times New Roman', Times, serif"
                        : 'Arial, "Times New Roman", sans-serif',
                  }}
                  ref={printRef}
                >
                  {/* Hierarchy Violation Watermark / Alert on Sheet */}
                  {isAuthorityViolated && (
                    <div className="mb-5 p-4 rounded-xl bg-red-50 border-2 border-red-500 text-red-900 font-sans shadow-sm">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <h5 className="font-black text-xs uppercase tracking-wide text-red-700">
                            Dokumen Tidak Sah Secara Organisasi (Pelanggaran Kewenangan)
                          </h5>
                          <p className="text-[11px] text-red-800 mt-1 leading-snug">
                            Sesuai Pedoman Administrasi PP IPNU-IPPNU (Konbes 2024), <strong>Pimpinan {kodeTingkat}</strong> tidak berwenang menerbitkan <strong>{selectedTemplate?.name}</strong>. Wewenang penerbitan surat ini berada pada: <strong>{selectedTemplate?.tingkatWewenang?.join(', ') || 'PC'}</strong>.
                          </p>
                          <p className="text-[10px] text-red-600 font-bold mt-1">
                            * Fitur cetak dan ekspor otomatis diblokir sampai Anda memilih template yang sesuai atau beralih ke tingkatan yang berwenang.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="w-full space-y-5">
                    {/* 1. KOP SURAT RESMI */}
                    {selectedOrgChoice === 'IPNU' && (
                      <div className="pb-2">
                        <div className="flex items-center justify-between gap-4">
                          <div className="w-[106px] h-[106px] shrink-0 flex items-center justify-center">
                            <img 
                              src={LOGO_IPNU} 
                              alt="Logo Resmi IPNU" 
                              className="w-full h-full object-contain filter drop-shadow-sm"
                            />
                          </div>
                          <div className="flex-1 text-right">
                            {isPanitiaMode && (
                              <h2 className="text-[14px] font-bold tracking-wider text-[#006633] uppercase font-sans mb-0.5">
                                PANITIA PELAKSANA {namaAcaraPanitia ? namaAcaraPanitia.toUpperCase() : agendaSurat ? agendaSurat.toUpperCase() : 'KEGIATAN'}
                              </h2>
                            )}
                            <h2 className="text-[14.5px] font-bold tracking-wider text-[#006633] uppercase font-sans">
                              {tingkatPimpinan}
                            </h2>
                            <h1 className="text-[18.5px] font-bold tracking-tight text-[#006633] uppercase font-sans leading-tight my-0.5">
                              IKATAN PELAJAR NAHDLATUL ULAMA
                            </h1>
                            <h3 className="text-[14.5px] font-bold tracking-wider text-[#006633] uppercase font-sans">
                              {namaWilayah}
                            </h3>
                            {renderKopContactStack('font-sans')}
                          </div>
                        </div>
                        <div className="w-full mt-2">
                          <div className="h-[2.5px] bg-[#006633] w-full"></div>
                          <div className="h-[0.9px] bg-[#006633] w-full mt-[1.5px]"></div>
                        </div>
                      </div>
                    )}

                    {selectedOrgChoice === 'IPPNU' && (
                      <div className="pb-2">
                        <div className="flex items-center justify-between gap-4">
                          <div className="w-[106px] h-[106px] shrink-0 flex items-center justify-center">
                            <img 
                              src={LOGO_IPPNU} 
                              alt="Logo Resmi IPPNU" 
                              className="w-full h-full object-contain filter drop-shadow-sm"
                            />
                          </div>
                          <div className="flex-1 text-right font-serif">
                            {isPanitiaMode && (
                              <h2 className="text-[14px] font-bold tracking-wider text-[#00592e] uppercase font-serif mb-0.5">
                                PANITIA PELAKSANA {namaAcaraPanitia ? namaAcaraPanitia.toUpperCase() : agendaSurat ? agendaSurat.toUpperCase() : 'KEGIATAN'}
                              </h2>
                            )}
                            <h2 className="text-[14.5px] font-bold tracking-wider text-[#00592e] uppercase font-serif">
                              {tingkatPimpinan}
                            </h2>
                            <h1 className="text-[18.5px] font-bold tracking-tight text-[#00592e] uppercase font-serif leading-tight my-0.5">
                              IKATAN PELAJAR PUTRI NAHDLATUL ULAMA
                            </h1>
                            <h3 className="text-[14.5px] font-bold tracking-wider text-[#00592e] uppercase font-serif">
                              {namaWilayah}
                            </h3>
                            {renderKopContactStack('font-serif')}
                          </div>
                        </div>
                        <div className="w-full mt-2">
                          <div className="h-[2.5px] bg-[#00592e] w-full"></div>
                          <div className="h-[0.9px] bg-[#00592e] w-full mt-[1.5px]"></div>
                        </div>
                      </div>
                    )}

                    {selectedOrgChoice === 'BERSAMA' && (
                      <div className="pb-2">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="w-[91px] h-[91px] flex items-center justify-center">
                              <img 
                                src={LOGO_IPNU} 
                                alt="Logo Resmi IPNU" 
                                className="w-full h-full object-contain filter drop-shadow-sm"
                              />
                            </div>
                            <div className="w-[91px] h-[91px] flex items-center justify-center">
                              <img 
                                src={LOGO_IPPNU} 
                                alt="Logo Resmi IPPNU" 
                                className="w-full h-full object-contain filter drop-shadow-sm"
                              />
                            </div>
                          </div>

                          <div className="flex-1 text-right">
                            {isPanitiaMode && (
                              <h2 className="text-[14px] font-bold tracking-wider text-[#006633] uppercase font-sans mb-0.5">
                                PANITIA PELAKSANA {namaAcaraPanitia ? namaAcaraPanitia.toUpperCase() : agendaSurat ? agendaSurat.toUpperCase() : 'KEGIATAN'}
                              </h2>
                            )}
                            <h2 className="text-[14.5px] font-bold tracking-wider text-[#006633] uppercase font-sans">
                              {tingkatPimpinan}
                            </h2>
                            <h1 className="text-[16.5px] font-bold tracking-tight text-[#006633] uppercase font-sans leading-tight my-0.5">
                              IKATAN PELAJAR NAHDLATUL ULAMA<br />
                              IKATAN PELAJAR PUTRI NAHDLATUL ULAMA
                            </h1>
                            <h3 className="text-[14.5px] font-bold tracking-wider text-[#006633] uppercase font-sans">
                              {namaWilayah}
                            </h3>
                            {renderKopContactStack('font-sans')}
                          </div>
                        </div>
                        <div className="w-full mt-2">
                          <div className="h-[2.5px] bg-[#006633] w-full"></div>
                          <div className="h-[0.9px] bg-[#006633] w-full mt-[1.5px]"></div>
                        </div>
                      </div>
                    )}

                {/* 2. BODY KONTEN SURAT RESMI */}
                <div className="pt-2">
                  {renderFormattedBody(getComputedLetterBody())}
                </div>

                {/* 3. TEMPAT DAN TANGGAL SURAT (Dilewati untuk Dokumen BA/Lembar Pengesahan yang sudah memuat tanggal & tanda tangan di isi) */}
                {!isDokumenTemplate && (
                  <>
                    {isKeputusanTemplate ? (
                      <div className={cn("pt-6 pb-2 flex justify-end text-xs text-gray-900", sheetFontClass)}>
                        <div className="text-[12px] space-y-0.5 text-left min-w-[230px]">
                          <div className="flex">
                            <span className="w-24 shrink-0">Ditetapkan di</span>
                            <span className="mr-2">:</span>
                            <span className="font-semibold">{kotaPenerbitan}</span>
                          </div>
                          <div className="flex items-start">
                            <span className="w-24 shrink-0">Pada Tanggal</span>
                            <span className="mr-2">:</span>
                            <div className="inline-flex flex-col">
                              <span className="whitespace-nowrap">{tanggalHijriyah}</span>
                              <div className="h-[1px] bg-black w-full my-0.5"></div>
                              <span className="whitespace-nowrap">{formatMasehiDate(tanggalPenerbitan)} M</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className={cn("pt-6 pb-2 text-right text-xs text-gray-900", sheetFontClass)}>
                        <div className="inline-flex items-start text-left">
                          <span className="font-normal text-gray-900 text-[12px] whitespace-nowrap">
                            {kotaPenerbitan},&nbsp;
                          </span>
                          <div className="inline-flex flex-col">
                            <span className="font-normal text-gray-900 text-[12px] whitespace-nowrap">
                              {tanggalHijriyah}
                            </span>
                            <div className="h-[1px] bg-black w-full my-0.5"></div>
                            <span className="text-gray-900 text-[12px] whitespace-nowrap">
                              {formatMasehiDate(tanggalPenerbitan)} M
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 4. BLOK KANAN/TENGAH NAMA PANITIA ATAU KEPENGURUSAN */}
                    <div className={cn("pt-3 pb-2 text-center text-xs text-gray-900 space-y-0.5", sheetFontClass)}>
                      {isPanitiaMode ? (
                        <>
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            PANITIA PELAKSANA {namaAcaraPanitia || 'KEGIATAN'}
                          </h4>
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            {tingkatPimpinan}
                          </h4>
                          <h3 className="font-bold uppercase tracking-tight text-[13px] leading-tight my-0.5">
                            {selectedOrgChoice === 'IPPNU' ? (
                              'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
                            ) : selectedOrgChoice === 'BERSAMA' ? (
                              <>
                                IKATAN PELAJAR NAHDLATUL ULAMA<br />
                                IKATAN PELAJAR PUTRI NAHDLATUL ULAMA
                              </>
                            ) : (
                              'IKATAN PELAJAR NAHDLATUL ULAMA'
                            )}
                          </h3>
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            {namaWilayah}
                          </h4>
                        </>
                      ) : (
                        <>
                          {!isKeputusanTemplate && isMengetahuiMode && (
                            <h4 className="font-bold uppercase tracking-wider text-[12px] mb-1">
                              MENGETAHUI,
                            </h4>
                          )}
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            {tingkatPimpinan}
                          </h4>
                          <h3 className="font-bold uppercase tracking-tight text-[13px] leading-tight my-0.5">
                            {selectedOrgChoice === 'IPPNU' ? (
                              'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
                            ) : selectedOrgChoice === 'BERSAMA' ? (
                              <>
                                IKATAN PELAJAR NAHDLATUL ULAMA<br />
                                IKATAN PELAJAR PUTRI NAHDLATUL ULAMA
                              </>
                            ) : (
                              'IKATAN PELAJAR NAHDLATUL ULAMA'
                            )}
                          </h3>
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            {namaWilayah}
                          </h4>
                        </>
                      )}
                    </div>

                    {/* 5. BLOK TANDA TANGAN PANITIA VS NORMAL */}
                    {isPanitiaMode ? (
                      <div className={cn("space-y-6", sheetFontClass)}>
                        <div className="pt-3 grid grid-cols-2 text-center text-xs relative">
                          {stempelUrl && (
                            <img
                              src={stempelUrl}
                              alt="Stempel Resmi Panitia"
                              className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 w-24 h-24 object-contain opacity-85 pointer-events-none mix-blend-multiply drop-shadow z-10"
                            />
                          )}
                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigKetuaPanitia ? (
                                <img src={sigKetuaPanitia} alt="TTD Ketua Panitia" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaKetuaPanitia ? namaKetuaPanitia.toUpperCase() : '[NAMA KETUA PANITIA]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Ketua Panitia</p>
                          </div>

                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigSekretarisPanitia ? (
                                <img src={sigSekretarisPanitia} alt="TTD Sekretaris Panitia" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaSekretarisPanitia ? namaSekretarisPanitia.toUpperCase() : '[NAMA SEKRETARIS PANITIA]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Sekretaris Panitia</p>
                          </div>
                        </div>

                        {/* Mengetahui Pengurus Harian */}
                        <div className="pt-4 text-center text-xs border-t border-gray-200 space-y-0.5 relative">
                          {stempelUrl && (
                            <img
                              src={stempelUrl}
                              alt="Stempel Resmi Organisasi"
                              className="absolute left-1/2 -translate-x-1/2 bottom-2 w-24 h-24 object-contain opacity-80 pointer-events-none mix-blend-multiply drop-shadow z-10"
                            />
                          )}
                          <p className="font-bold uppercase tracking-wider text-[12px] mb-1">
                            MENGETAHUI,
                          </p>
                          <h4 className="font-bold uppercase tracking-wider text-[12px]">
                            {tingkatPimpinan}
                          </h4>
                          <h3 className="font-bold uppercase tracking-tight text-[13px] leading-tight my-0.5">
                            {selectedOrgChoice === 'IPPNU' ? (
                              'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
                            ) : selectedOrgChoice === 'BERSAMA' ? (
                              <>
                                IKATAN PELAJAR NAHDLATUL ULAMA<br />
                                IKATAN PELAJAR PUTRI NAHDLATUL ULAMA
                              </>
                            ) : (
                              'IKATAN PELAJAR NAHDLATUL ULAMA'
                            )}
                          </h3>
                          <h4 className="font-bold uppercase tracking-wider text-[12px] mb-3">
                            {namaWilayah}
                          </h4>
                          <div className="grid grid-cols-2 gap-4">
                            {selectedOrgChoice === 'BERSAMA' ? (
                              <>
                                <div>
                                  <div className="h-16 flex items-center justify-center my-1 relative">
                                    {sigKetua ? (
                                      <img src={sigKetua} alt="TTD Ketua IPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                    ) : (
                                      <div className="h-12"></div>
                                    )}
                                  </div>
                                  <p className="font-bold text-gray-900 uppercase">{namaKetua || '[NAMA KETUA IPNU]'}</p>
                                  <p className="italic text-[11px] text-gray-700">Ketua IPNU</p>
                                  {niaKetua && <p className="text-[9.5px] text-gray-600">NIA. {niaKetua}</p>}
                                </div>
                                <div>
                                  <div className="h-16 flex items-center justify-center my-1 relative">
                                    {sigKetuaIppnu ? (
                                      <img src={sigKetuaIppnu} alt="TTD Ketua IPPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                    ) : (
                                      <div className="h-12"></div>
                                    )}
                                  </div>
                                  <p className="font-bold text-gray-900 uppercase">{namaKetuaIppnu || '[NAMA KETUA IPPNU]'}</p>
                                  <p className="italic text-[11px] text-gray-700">Ketua IPPNU</p>
                                  {niaKetuaIppnu && <p className="text-[9.5px] text-gray-600">NIA. {niaKetuaIppnu}</p>}
                                </div>
                              </>
                            ) : (
                              <>
                                <div>
                                  <div className="h-16 flex items-center justify-center my-1 relative">
                                    {sigKetua ? (
                                      <img src={sigKetua} alt="TTD Ketua" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                    ) : (
                                      <div className="h-12"></div>
                                    )}
                                  </div>
                                  <p className="font-bold text-gray-900 uppercase">{namaKetua || '[NAMA KETUA]'}</p>
                                  <p className="italic text-[11px] text-gray-700">Ketua</p>
                                  {niaKetua && <p className="text-[9.5px] text-gray-600">NIA. {niaKetua}</p>}
                                </div>
                                <div>
                                  <div className="h-16 flex items-center justify-center my-1 relative">
                                    {sigSekretaris ? (
                                      <img src={sigSekretaris} alt="TTD Sekretaris" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                    ) : (
                                      <div className="h-12"></div>
                                    )}
                                  </div>
                                  <p className="font-bold text-gray-900 uppercase">{namaSekretaris || '[NAMA SEKRETARIS]'}</p>
                                  <p className="italic text-[11px] text-gray-700">Sekretaris</p>
                                  {niaSekretaris && <p className="text-[9.5px] text-gray-600">NIA. {niaSekretaris}</p>}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 text-left">
                          <p className={cn("font-bold italic text-[11px] tracking-wider", selectedOrgChoice === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]', sheetFontClass)}>
                            Belajar, Berjuang, Bertakwa
                          </p>
                        </div>
                      </div>
                    ) : selectedOrgChoice !== 'BERSAMA' ? (
                      <div className={cn("relative", sheetFontClass)}>
                        {stempelUrl && (
                          <img 
                            src={stempelUrl} 
                            alt="Stempel Resmi" 
                            className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 w-24 h-24 object-contain opacity-85 pointer-events-none mix-blend-multiply drop-shadow z-10" 
                          />
                        )}
                        <div className="pt-3 grid grid-cols-2 text-center text-xs">
                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigKetua ? (
                                <img src={sigKetua} alt="TTD Ketua" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaKetua ? namaKetua.toUpperCase() : '[NAMA KETUA]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Ketua</p>
                            {niaKetua && <p className="text-[9.5px] text-gray-600">NIA. {niaKetua}</p>}
                          </div>

                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigSekretaris ? (
                                <img src={sigSekretaris} alt="TTD Sekretaris" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaSekretaris ? namaSekretaris.toUpperCase() : '[NAMA SEKRETARIS]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Sekretaris</p>
                            {niaSekretaris && <p className="text-[9.5px] text-gray-600">NIA. {niaSekretaris}</p>}
                          </div>
                        </div>

                        <div className="pt-4 text-left">
                          <p className={cn("font-bold italic text-[11px] tracking-wider", selectedOrgChoice === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]', sheetFontClass)}>
                            Belajar, Berjuang, Bertakwa
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className={cn("relative space-y-4", sheetFontClass)}>
                        {stempelUrl && (
                          <img
                            src={stempelUrl}
                            alt="Stempel Resmi Gabungan"
                            className="absolute left-1/2 -translate-x-1/2 top-8 w-24 h-24 object-contain opacity-85 pointer-events-none mix-blend-multiply drop-shadow z-10"
                          />
                        )}
                        {/* Acara Gabungan (BERSAMA): Ketua IPNU & Ketua IPPNU (+ Sekretaris opsional) */}
                        <div className="pt-3 grid grid-cols-2 text-center text-xs gap-4">
                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigKetua ? (
                                <img src={sigKetua} alt="TTD Ketua IPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaKetua ? namaKetua.toUpperCase() : '[NAMA KETUA IPNU]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Ketua IPNU</p>
                            {niaKetua && <p className="text-[9.5px] text-gray-600">NIA. {niaKetua}</p>}
                          </div>

                          <div>
                            <div className="h-16 flex items-center justify-center my-1 relative">
                              {sigKetuaIppnu ? (
                                <img src={sigKetuaIppnu} alt="TTD Ketua IPPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                              ) : (
                                <div className="h-12"></div>
                              )}
                            </div>
                            <p className="font-bold text-gray-900 uppercase">
                              {namaKetuaIppnu ? namaKetuaIppnu.toUpperCase() : '[NAMA KETUA IPPNU]'}
                            </p>
                            <p className="italic text-gray-800 text-[11px] mt-0.5">Ketua IPPNU</p>
                            {niaKetuaIppnu && <p className="text-[9.5px] text-gray-600">NIA. {niaKetuaIppnu}</p>}
                          </div>
                        </div>

                        {showBersamaSekretaris && (
                          <div className="pt-2 grid grid-cols-2 text-center text-xs gap-4">
                            <div>
                              <div className="h-16 flex items-center justify-center my-1 relative">
                                {sigSekretaris ? (
                                  <img src={sigSekretaris} alt="TTD Sekretaris IPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                ) : (
                                  <div className="h-12"></div>
                                )}
                              </div>
                              <p className="font-bold text-gray-900 uppercase">
                                {namaSekretaris ? namaSekretaris.toUpperCase() : '[NAMA SEKRETARIS IPNU]'}
                              </p>
                              <p className="italic text-gray-800 text-[11px] mt-0.5">Sekretaris IPNU</p>
                              {niaSekretaris && <p className="text-[9.5px] text-gray-600">NIA. {niaSekretaris}</p>}
                            </div>

                            <div>
                              <div className="h-16 flex items-center justify-center my-1 relative">
                                {sigSekretarisIppnu ? (
                                  <img src={sigSekretarisIppnu} alt="TTD Sekretaris IPPNU" className="max-h-16 max-w-full object-contain mix-blend-multiply" />
                                ) : (
                                  <div className="h-12"></div>
                                )}
                              </div>
                              <p className="font-bold text-gray-900 uppercase">
                                {namaSekretarisIppnu ? namaSekretarisIppnu.toUpperCase() : '[NAMA SEKRETARIS IPPNU]'}
                              </p>
                              <p className="italic text-gray-800 text-[11px] mt-0.5">Sekretaris IPPNU</p>
                              {niaSekretarisIppnu && <p className="text-[9.5px] text-gray-600">NIA. {niaSekretarisIppnu}</p>}
                            </div>
                          </div>
                        )}

                        <div className="pt-4 text-left">
                          <p className={cn("font-bold italic text-[11px] tracking-wider text-[#006633]", sheetFontClass)}>
                            Belajar, Berjuang, Bertakwa
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {isDokumenTemplate && (
                  <div className="pt-6 text-left">
                    <p className={cn("font-bold italic text-[11px] tracking-wider", selectedOrgChoice === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]', sheetFontClass)}>
                      Belajar, Berjuang, Bertakwa
                    </p>
                  </div>
                )}

                {/* 6. LEMBAR LAMPIRAN MULTI-HALAMAN */}
                {attachments.map((att, attIdx) => {
                  const roman = toRomanNumeral(attIdx + 1);
                  const orgLabel = selectedOrgChoice === 'BERSAMA' ? 'IPNU–IPPNU' : selectedOrgChoice;
                  return (
                    <div
                      key={att.id}
                      className={cn(
                        'letter-attachment-page mt-10 pt-8 border-t-4 border-dashed border-gray-300 text-gray-900 space-y-4',
                        sheetFontClass
                      )}
                    >
                      <div className="flex justify-end">
                        <div className="w-full max-w-[330px] text-[11px] leading-snug space-y-0.5 border-b border-gray-400 pb-2">
                          <p className="font-bold uppercase tracking-wide">LAMPIRAN {roman}</p>
                          <p>
                            Surat {tingkatPimpinan} {orgLabel} {namaWilayah}
                          </p>
                          <p>
                            Nomor : <span className="font-semibold">{currentLetterNumber}</span>
                          </p>
                          {att.subtitle && (
                            <p>
                              Tentang : <span className="font-semibold">{att.subtitle}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      {att.title?.trim() && (
                        <h3 className="text-center font-bold uppercase text-[13px] tracking-wide pt-1">
                          {att.title}
                        </h3>
                      )}

                      {att.introText?.trim() && (
                        <p className="text-[12px] text-justify leading-relaxed">{att.introText}</p>
                      )}

                      {att.kind !== 'dokumen_teks' && att.columns.length > 0 && (
                        <table className="w-full border-collapse border border-gray-800 text-[11.5px]">
                          <thead>
                            <tr className="bg-gray-100">
                              {att.columns.map((col, colIdx) => (
                                <th
                                  key={colIdx}
                                  className={cn(
                                    'border border-gray-800 px-2.5 py-1.5 font-bold text-gray-900',
                                    colIdx === 0 && col.toLowerCase() === 'no' ? 'w-10 text-center' : 'text-left'
                                  )}
                                >
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {att.rows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {att.columns.map((col, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={cn(
                                      'border border-gray-800 px-2.5 py-1.5 text-gray-900 align-top',
                                      cIdx === 0 && col.toLowerCase() === 'no' ? 'text-center' : 'text-left'
                                    )}
                                  >
                                    {row[cIdx] || ''}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}

                      {att.bodyText?.trim() && (
                        <div className="space-y-2 text-[12px] leading-relaxed text-justify whitespace-pre-line">
                          {att.bodyText}
                        </div>
                      )}

                      {att.includeSignatory && !isDokumenTemplate && (
                        <div className="pt-4 space-y-3 text-xs">
                          <div className="text-right text-[11.5px]">
                            <span>{kotaPenerbitan}, </span>
                            <span className="inline-flex flex-col text-left">
                              <span>{tanggalHijriyah}</span>
                              <span className="h-[1px] bg-black w-full my-0.5" />
                              <span>{formatMasehiDate(tanggalPenerbitan)} M</span>
                            </span>
                          </div>
                          <div className="grid grid-cols-2 text-center relative pt-2">
                            {stempelUrl && (
                              <img
                                src={stempelUrl}
                                alt="Stempel Resmi"
                                className="absolute left-1/2 -translate-x-1/2 top-1 w-20 h-20 object-contain opacity-80 pointer-events-none mix-blend-multiply"
                              />
                            )}
                            <div>
                              <div className="h-12 flex items-center justify-center">
                                {sigKetua && (
                                  <img
                                    src={sigKetua}
                                    alt="TTD Ketua"
                                    className="max-h-12 object-contain mix-blend-multiply"
                                  />
                                )}
                              </div>
                              <p className="font-bold uppercase">
                                {(namaKetua || (selectedOrgChoice === 'BERSAMA' ? '[NAMA KETUA IPNU]' : '[NAMA KETUA]')).toUpperCase()}
                              </p>
                              <p className="italic text-[11px] text-gray-700">
                                {selectedOrgChoice === 'BERSAMA' ? 'Ketua IPNU' : 'Ketua'}
                              </p>
                            </div>
                            <div>
                              <div className="h-12 flex items-center justify-center">
                                {(selectedOrgChoice === 'BERSAMA' ? sigKetuaIppnu : sigSekretaris) && (
                                  <img
                                    src={(selectedOrgChoice === 'BERSAMA' ? sigKetuaIppnu : sigSekretaris) || ''}
                                    alt="TTD Pihak Kedua"
                                    className="max-h-12 object-contain mix-blend-multiply"
                                  />
                                )}
                              </div>
                              <p className="font-bold uppercase">
                                {(selectedOrgChoice === 'BERSAMA'
                                  ? namaKetuaIppnu || '[NAMA KETUA IPPNU]'
                                  : namaSekretaris || '[NAMA SEKRETARIS]'
                                ).toUpperCase()}
                              </p>
                              <p className="italic text-[11px] text-gray-700">
                                {selectedOrgChoice === 'BERSAMA' ? 'Ketua IPPNU' : 'Sekretaris'}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Signature Pad Modal */}
      <SignaturePadModal
        isOpen={signatureModalTarget !== null}
        onClose={() => setSignatureModalTarget(null)}
        title={
          signatureModalTarget === 'ketua'
            ? `Tanda Tangan Digital Ketua (${selectedOrgChoice})`
            : signatureModalTarget === 'sekretaris'
            ? `Tanda Tangan Digital Sekretaris (${selectedOrgChoice})`
            : signatureModalTarget === 'ketuaIppnu'
            ? 'Tanda Tangan Digital Ketua IPPNU'
            : signatureModalTarget === 'sekretarisIppnu'
            ? 'Tanda Tangan Digital Sekretaris IPPNU'
            : signatureModalTarget === 'ketuaPanitia'
            ? 'Tanda Tangan Digital Ketua Panitia'
            : 'Tanda Tangan Digital Sekretaris Panitia'
        }
        signatoryName={
          signatureModalTarget === 'ketua'
            ? namaKetua
            : signatureModalTarget === 'sekretaris'
            ? namaSekretaris
            : signatureModalTarget === 'ketuaIppnu'
            ? namaKetuaIppnu
            : signatureModalTarget === 'sekretarisIppnu'
            ? namaSekretarisIppnu
            : signatureModalTarget === 'ketuaPanitia'
            ? namaKetuaPanitia
            : namaSekretarisPanitia
        }
        signatoryRole={
          signatureModalTarget?.includes('Panitia') ? 'Panitia Pelaksana' : 'Pimpinan Harian'
        }
        onSave={(dataUrl) => {
          if (signatureModalTarget) {
            applySignatureResult(signatureModalTarget, dataUrl, false);
          }
        }}
      />

      {/* Fullscreen PDF Preview Modal */}
      <PDFPreviewModal
        isOpen={isPDFPreviewOpen}
        onClose={() => setIsPDFPreviewOpen(false)}
        onPrint={handlePrint}
        onDownloadPdf={handleDownloadPdf}
        isDownloadingPdf={isDownloadingPdf}
        organisasi={selectedOrgChoice}
        letterContentRef={printRef}
        letterTitle={selectedTemplate?.name || 'Surat Resmi'}
        letterNumber={currentLetterNumber}
        isAuthorityViolated={isAuthorityViolated}
        paperSpec={activePaperSpec}
      />

      {/* Audit Trail Activity Log Modal */}
      <AuditTrailModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        currentLetterNumber={currentLetterNumber}
        currentLetterTitle={selectedTemplate?.name || 'Surat Resmi'}
      />

      {/* Interactive Pedoman Konbes 2024 Modal */}
      <AnimatePresence>
        {pedomanModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
            >
              <div className="p-5 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)]">
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "p-2.5 rounded-2xl",
                    pedomanModal === 'IPNU' ? "bg-emerald-500/20 text-emerald-400" : "bg-teal-500/20 text-teal-400"
                  )}>
                    <BookOpen size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-[var(--text-main)]">
                      {pedomanModal === 'IPNU' 
                        ? 'Pedoman Administrasi IPNU · Konbes II 2024' 
                        : 'Pedoman Administrasi IPPNU · Konbes 2024'}
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Peraturan Pimpinan Pusat tentang Tata Naskah & Penomoran Resmi
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setPedomanModal(null)}
                  className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4 text-xs leading-relaxed custom-scrollbar">
                {pedomanModal === 'IPNU' ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-2">
                      <h4 className="font-bold text-emerald-300 text-xs uppercase">
                        Rumus Baku Penomoran Surat IPNU (SK Konbes II No. 11/Konbes/IPNU/XI/2024 · Pasal 12)
                      </h4>
                      <code className="text-emerald-400 font-mono text-xs block bg-black/40 p-2 rounded-xl">
                        [No]/[Tingkat]/[Kode Indeks]/[Periodisasi]/7354/[Bulan Romawi]/[2-Digit Tahun]
                      </code>
                      <p className="text-[11px] text-zinc-300">
                        Kepanitiaan: <span className="font-mono text-emerald-300">[No]/[Tingkat]/Pan-[ACARA]/[Kode]/[Periodisasi]/7354/[Bulan]/[2-Digit Tahun]</span>
                        <br />
                        Contoh resmi: <span className="font-mono text-emerald-300">048/PC/A/XX/7354/XII/26</span> · Surat Khusus: <span className="font-mono text-emerald-300">005/PC/SK/XX/7354/XII/26</span>
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h5 className="font-bold text-[var(--text-main)]">1. Klasifikasi Surat Resmi IPNU (Hanya A, B, dan C):</h5>
                      <ul className="list-disc list-inside space-y-1 text-zinc-300 pl-2">
                        <li><strong>A</strong>: Surat Internal (antar pengurus/kader IPNU dan IPPNU di semua tingkatan PP, PW, PC, PCI, PAC, PK, PR).</li>
                        <li><strong>B</strong>: Surat Eksternal (pemerintah, dinas, sekolah/kampus umum, OKP/ormas luar NU, mitra).</li>
                        <li><strong>C</strong>: Lingkungan NU (PBNU, PWNU, PCNU, MWCNU, PRNU, Lembaga NU, dan Banom NU seperti Ansor, Fatayat, Muslimat, PMII, Pagar Nusa).</li>
                      </ul>
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px]">
                        <strong>Mengenai Kategori D:</strong> Dalam Pedoman Administrasi PP IPNU Konbes II 2024 Pasal 12 <strong>tidak terdapat klasifikasi D</strong>. Surat dengan tujuan/sifat khusus tidak memakai huruf D, melainkan memakai <strong>Kode Indeks Khusus</strong> (SK, SP, SRP, SR, SM, ST, SPt, SI, SE, SKt, SPi, SPy, SKu).
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h5 className="font-bold text-[var(--text-main)]">2. Kode Indeks Khusus, Tipografi &amp; Ukuran Kertas Resmi IPNU:</h5>
                      <ul className="grid grid-cols-2 gap-2 text-zinc-300">
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>SK / SP / SPk / SPh</strong>: Keputusan, Pengesahan, Pengangkatan, Pemberhentian</li>
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>SRP / SR</strong>: Rekomendasi Pengesahan &amp; Rekomendasi Umum</li>
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>SM / ST / SKu</strong>: Mandat, Tugas, Surat Kuasa</li>
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>SPt / SI / SE</strong>: Pengantar, Instruksi, Edaran</li>
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>SKt / SPi / SPy</strong>: Keterangan, Peringatan, Pernyataan</li>
                        <li className="bg-[var(--bg-app)] p-2 rounded-xl border border-[var(--border-main)]"><strong>Ukuran Kertas (Bab III Ps. 7)</strong>: <strong>F4 (21,5 × 33 cm)</strong> untuk surat berkonsideran (SK/Keputusan); <strong>A4 Landscape</strong> untuk Sertifikat; <strong>A4 Portrait (21 × 29,7 cm)</strong> untuk surat lainnya</li>
                      </ul>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/20 space-y-2">
                      <h4 className="font-bold text-teal-300 text-xs uppercase">
                        Rumus Baku Penomoran Surat IPPNU (Konbes IPPNU 2024 · Pasal 19, 22, 23)
                      </h4>
                      <code className="text-teal-400 font-mono text-xs block bg-black/40 p-2 rounded-xl">
                        [No]/[Tingkat]/[Kode Indeks]/7455/[Periodisasi]/[Bulan Romawi]/[4-Digit Tahun]
                      </code>
                      <p className="text-[11px] text-zinc-300">
                        Contoh resmi: <span className="font-mono text-teal-300">005/PP/SK/7455/XVI/III/2020</span> (surat khusus) · <span className="font-mono text-teal-300">048/PC/A/7455/XX/XII/2026</span> (umum)
                        <br />
                        Panitia Bersama (Pasal 23): <span className="font-mono text-teal-300">[No]/[Tingkat]/Pan-[ACARA]/IPNU-IPPNU/[Bulan]/[4-Digit Tahun]</span> · SKB: <span className="font-mono text-teal-300">[No]/[Tingkat]/SKB/IPNU-IPPNU/[Bulan]/[Tahun]</span>
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h5 className="font-bold text-[var(--text-main)]">1. Klasifikasi Resmi IPPNU (Pasal 19 &amp; 22 · Hanya A, B, dan C):</h5>
                      <ul className="list-disc list-inside space-y-1 text-zinc-300 pl-2">
                        <li><strong>A</strong>: Surat Internal (lingkungan organisasi IPPNU dan IPNU).</li>
                        <li><strong>B</strong>: Surat Eksternal (di luar lingkungan NU: pemerintah, sekolah, ormas lain, mitra).</li>
                        <li><strong>C</strong>: Lingkungan NU (pengurus NU, Lembaga NU, dan Banom NU lainnya).</li>
                      </ul>
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px]">
                        <strong>Mengenai Kategori D:</strong> PP IPPNU Konbes 2024 hanya menetapkan <strong>A, B, dan C</strong>. Tidak ada kode D; surat khusus memakai <strong>Kode Indeks Khusus</strong> seperti <code>SK, SP, SPk, SPh, SRP, SR, SM, ST, SPt, S.Ket, S.Ins, SE, SPi, SPy, Sk</code> dan kode tahun pendirian <strong>7455</strong> sebelum periodisasi.
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h5 className="font-bold text-[var(--text-main)]">2. Tipografi &amp; Ukuran Kertas Resmi IPPNU (Bab V Pasal 20):</h5>
                      <p className="text-zinc-300">
                        Naskah surat resmi IPPNU menggunakan font <strong>Times New Roman ukuran 12pt spasi 1,15</strong> dengan semboyan <em>Belajar, Berjuang, Bertakwa</em>. Ukuran kertas resmi menggunakan <strong>A4 (21 × 29,7 cm)</strong> untuk Surat Pengesahan dan <strong>A4 Landscape</strong> untuk Sertifikat/Piagam, serta <strong>F4 (22 × 33 cm)</strong> untuk semua jenis surat lainnya.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 bg-[var(--bg-app)] border-t border-[var(--border-main)] flex justify-end">
                <button
                  onClick={() => setPedomanModal(null)}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-all shadow"
                >
                  Paham & Terapkan ke Surat
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal Buat & Simpan Template Surat Kustom */}
      <AnimatePresence>
        {isSaveTemplateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            >
              <div className="p-5 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)]">
                <div>
                  <h3 className="font-black text-sm text-[var(--text-main)]">
                    Buat & Simpan Template Surat Baru
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Disimpan ke koleksi template sesuai tingkat kewenangan akun ({userLevel})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSaveTemplateModalOpen(false)}
                  className="p-2 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveCustomTemplate} className="p-6 overflow-y-auto space-y-4 text-xs custom-scrollbar">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-zinc-400 block mb-1">Nama Template</label>
                    <input
                      type="text"
                      required
                      value={customTplForm.name}
                      onChange={(e) => setCustomTplForm({ ...customTplForm, name: e.target.value })}
                      placeholder="Contoh: Undangan Rapat Anggota PR"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-zinc-400 block mb-1">Tingkat Wewenang Template</label>
                    <select
                      value={customTplForm.tingkat}
                      onChange={(e) => setCustomTplForm({ ...customTplForm, tingkat: e.target.value as OrgTier })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)] font-bold"
                    >
                      {(canEditOrDeleteTemplates ? (['PC', 'PAC', 'PK', 'PR'] as OrgTier[]) : allowedPresets).map((tier) => (
                        <option key={tier} value={tier}>
                          {tier === 'PC' ? 'PC (Pimpinan Cabang)' :
                           tier === 'PAC' ? 'PAC (Kecamatan)' :
                           tier === 'PK' ? 'PK (Komisariat/Sekolah)' :
                           'PR (Ranting/Desa)'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-zinc-400 block mb-1">Organisasi</label>
                    <select
                      value={customTplForm.organisasi}
                      onChange={(e) => setCustomTplForm({ ...customTplForm, organisasi: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)]"
                    >
                      <option value="IPNU">IPNU</option>
                      <option value="IPPNU">IPPNU</option>
                      <option value="BERSAMA">BERSAMA</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-zinc-400 block mb-1">Kategori</label>
                    <select
                      value={customTplForm.category}
                      onChange={(e) => setCustomTplForm({ ...customTplForm, category: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)]"
                    >
                      <option value="Internal">Internal (Indeks A)</option>
                      <option value="Eksternal">Eksternal (Indeks B)</option>
                      <option value="NU_Banom">NU &amp; Banom (Indeks C)</option>
                      <option value="Kepanitiaan">Kepanitiaan</option>
                      <option value="Dokumen">Berita Acara / Dokumen</option>
                      <option value="Mandat">Mandat</option>
                      {(canEditOrDeleteTemplates || userLevel === 'PC') && (
                        <option value="SK">Surat Keputusan (SK)</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-zinc-400 block mb-1">Indeks PA</label>
                    <select
                      value={customTplForm.indeks}
                      onChange={(e) => setCustomTplForm({ ...customTplForm, indeks: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)]"
                    >
                      {(canEditOrDeleteTemplates || userLevel === 'PC') && <option value="01">01 (SK)</option>}
                      <option value="02">02 (Mandat)</option>
                      <option value="03">03 (Undangan)</option>
                      <option value="04">04 (Permohonan)</option>
                      <option value="05">05 (Instruksi)</option>
                      <option value="06">06 (Rekomendasi)</option>
                      <option value="07">07 (Keterangan)</option>
                      <option value="08">08 (Lainnya)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-zinc-400 block mb-1">Perihal Default</label>
                  <input
                    type="text"
                    value={customTplForm.subject}
                    onChange={(e) => setCustomTplForm({ ...customTplForm, subject: e.target.value })}
                    placeholder="PERIHAL SURAT"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-[var(--text-main)]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-zinc-400 block mb-1">Isi Naskah Template</label>
                  <textarea
                    rows={8}
                    required
                    value={customTplForm.body}
                    onChange={(e) => setCustomTplForm({ ...customTplForm, body: e.target.value })}
                    placeholder="Gunakan placeholder seperti [NOMOR_LENGKAP], [PERIHAL], [HARI_TANGGAL], [TEMPAT]..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 font-mono text-xs text-[var(--text-main)]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setIsSaveTemplateModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] font-bold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCustomTemplate}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black disabled:opacity-50"
                  >
                    {isSavingCustomTemplate ? 'Menyimpan...' : 'Simpan Template Surat'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TemplateSurat;
