import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Archive,
  Award,
  AlertCircle,
  Users,
  Calendar,
  Database,
  FileText,
  ClipboardCheck,
  Smartphone,
  Scale,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Compass,
  Trophy,
  Download,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { jsPDF } from 'jspdf';
import {
  CORE_RULES_SECTIONS as sections,
  PK_CORE_PILLARS,
  PK_KENDALA_OPTIONS,
  RATING_DESCRIPTIONS,
} from '../constants/coreRules';
import {
  PageHeaderToolbar,
  HeaderIconButton,
  HeaderIconLink,
} from '../components/PageHeaderActions';
import { useToast } from '../components/Toast';

export default function CoreRules() {
  const { showToast } = useToast();
  const [, setActiveSection] = useState('pengarsipan');
  const [scrollProgress, setScrollProgress] = useState(0);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const downloadCoreRulesPdf = () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      showToast('Menyiapkan PDF Tata Aturan CORE...', 'info');
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const marginX = 14;
      const maxWidth = pageWidth - marginX * 2;
      let y = 20;

      const ensureSpace = (needed = 12) => {
        if (y + needed > pageHeight - 18) {
          doc.addPage();
          y = 20;
        }
      };

      const writeWrapped = (
        text: string,
        x: number,
        fontSize = 9.5,
        isBold = false,
        color: [number, number, number] = [30, 41, 59]
      ) => {
        doc.setFont('helvetica', isBold ? 'bold' : 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(color[0], color[1], color[2]);
        const safeText = text.replace(/\u2192/g, '->').replace(/\u2013|\u2014/g, '-');
        const lines = doc.splitTextToSize(safeText, maxWidth - (x - marginX));
        lines.forEach((line: string) => {
          ensureSpace(6);
          doc.text(line, x, y);
          y += fontSize * 0.48 + 1;
        });
      };

      const writeSectionHeading = (title: string, subtitle?: string) => {
        y += 4;
        ensureSpace(18);
        doc.setDrawColor(16, 185, 129);
        doc.setLineWidth(0.5);
        doc.line(marginX, y - 4, pageWidth - marginX, y - 4);
        writeWrapped(title, marginX, 12, true, [6, 95, 70]);
        if (subtitle) {
          writeWrapped(subtitle, marginX, 8.6, false, [100, 116, 139]);
        }
        y += 2;
      };

      // Cover Header
      doc.setFillColor(6, 95, 70);
      doc.rect(marginX, y - 6, maxWidth, 24, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(255, 255, 255);
      doc.text('TATA ATURAN & SOP EKOSISTEM CORE PK', pageWidth / 2, y + 3, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(
        'Departemen Pengembangan & Pembinaan Komisariat (PPK) - PC IPNU-IPPNU Kab. Cirebon',
        pageWidth / 2,
        y + 10,
        { align: 'center' }
      );
      doc.setFontSize(8.5);
      doc.text(
        'Edisi Pedoman 2026 | Berlaku untuk: PC (PPK), Koorzon, PAC & PK (SLTP/SLTA/Ponpes)',
        pageWidth / 2,
        y + 15,
        { align: 'center' }
      );
      y += 25;

      writeWrapped(
        'Panduan menyeluruh ekosistem CORE PK: mulai dari legalitas Surat Pengesahan (SP), tata arsip, kaderisasi, visitasi, pembimbingan, hingga akreditasi Grade A-D.',
        marginX,
        9.2,
        false,
        [51, 65, 85]
      );

      // 01. Standar Legalitas & Pengarsipan PK
      writeSectionHeading(
        '01. Standar Legalitas & Pengarsipan PK',
        'Fondasi keabsahan SP dan tertib kesekretariatan sekolah atau pondok pesantren'
      );
      writeWrapped('A. Legalitas SP & Arsip Digital', marginX, 10, true);
      [
        'Setiap PK wajib memiliki SP kepengurusan aktif dari PC (atau rekomendasi PAC) serta melaporkannya pada menu Master PK & Modul CORE.',
        'Dokumen resmi (SP, surat menyurat, proposal, dan LPJ Makesta/proker) diarsipkan dalam format PDF rapi dengan penamaan [KODE_PK]_[TAHUN]_[DOKUMEN].pdf.',
        'Pengurus wajib memperbarui data anggota hasil Makesta ke Master Data Anggota agar NIA dan statistik kader tercatat otomatis.',
      ].forEach((item) => writeWrapped(`- ${item}`, marginX + 4, 9));

      y += 1.5;
      writeWrapped('B. Administrasi Fisik & Sekretariat PK', marginX, 10, true);
      [
        'Memiliki minimal 4 buku wajib: Buku Agenda Kegiatan, Buku Notulensi Rapat, Buku Kas Umum, dan Buku Inventaris/Tamu.',
        'Menyimpan dokumen asli di sekretariat PK (ruang OSIS/sekretariat pondok) dan salinan digital di Google Drive/tautan arsip CORE.',
        'Menyediakan atribut identitas PK yang layak (stempel resmi, kop surat, dan papan nama/bendera organisasi).',
      ].forEach((item) => writeWrapped(`- ${item}`, marginX + 4, 9));

      // 02. Lima Pilar Penilaian & Akreditasi PK
      writeSectionHeading(
        '02. Lima Pilar Penilaian & Akreditasi PK',
        '25 indikator penilaian (5 indikator per pilar, skor 1-5) yang menentukan Grade A, B, C, atau D'
      );
      PK_CORE_PILLARS.forEach((pillar, idx) => {
        ensureSpace(20);
        writeWrapped(
          `Pilar 0${idx + 1}: ${pillar.label} (Sumber: ${pillar.appSourceMenu})`,
          marginX,
          10,
          true,
          [15, 23, 42]
        );
        writeWrapped(pillar.description, marginX + 4, 8.8, false, [71, 85, 105]);
        pillar.questions.forEach((q, qIdx) => {
          writeWrapped(`${qIdx + 1}. ${q}`, marginX + 6, 8.7);
        });
        writeWrapped(`Tindak Lanjut Pembinaan: ${pillar.coachingAction}`, marginX + 4, 8.5, true, [6, 95, 70]);
        y += 2;
      });

      writeWrapped('Skala Nilai Indikator (1-5)', marginX, 10, true);
      Object.entries(RATING_DESCRIPTIONS).forEach(([score, desc]) => {
        writeWrapped(`- Skor ${score}: ${desc}`, marginX + 4, 8.7);
      });

      y += 2;
      writeWrapped('Konversi Predikat Grade Akreditasi', marginX, 10, true);
      [
        'Grade A (Unggul): 90 - 100%',
        'Grade B (Baik): 75 - 89.9%',
        'Grade C (Cukup / Binaan): 60 - 74.9%',
        'Grade D (Prioritas Pendampingan): < 60%',
      ].forEach((line) => writeWrapped(`- ${line}`, marginX + 4, 8.8));

      // 03. Mekanisme Monitoring, Visitasi & Verifikasi
      writeSectionHeading(
        '03. Mekanisme Monitoring, Visitasi & Verifikasi',
        'Tiga lapisan verifikasi agar laporan PK sesuai kenyataan lapangan'
      );
      [
        [
          '1. Laporan Mandiri PK (Self-Report)',
          'PK mengisi capaian 5 pilar, status SP, kendala sekolah/pondok, dan tautan bukti arsip di Modul CORE dengan status Diajukan.',
        ],
        [
          '2. Visitasi & Pendampingan Koorzon',
          'Tim Koorzon bersama Departemen PPK melakukan kunjungan terjadwal (menu Visitasi) untuk mengecek kondisi faktual, membina pengurus, dan memberi arahan solusi.',
        ],
        [
          '3. Verifikasi & Penetapan Grade',
          'PC atau Admin memverifikasi laporan (Terverifikasi) atau menandai Dalam Bimbingan jika masih ada Rencana Tindak Lanjut yang harus dituntaskan PK.',
        ],
      ].forEach(([title, desc]) => {
        writeWrapped(title, marginX, 9.8, true);
        writeWrapped(desc, marginX + 4, 8.9);
        y += 1.5;
      });

      // 04. Matriks Kendala & Solusi Pembimbingan PK
      writeSectionHeading(
        '04. Matriks Kendala & Solusi Pembimbingan PK',
        'Panduan standar tindakan Koorzon/PC saat menemukan kendala di sekolah atau pesantren'
      );
      [
        {
          kendala: 'Belum ber-SP / SP kedaluwarsa',
          pemicu: 'Masa khidmat berakhir > 30 hari tanpa Raker/reorganisasi',
          solusi: 'Pendampingan rapat anggota/reorganisasi bersama PAC, percepatan penerbitan SP di PC.',
        },
        {
          kendala: 'Belum ada izin sekolah / pembina',
          pemicu: 'PK kesulitan menggelar kegiatan formal di lingkungan madrasah/sekolah',
          solusi: 'Audiensi resmi perwakilan PC + PAC ke Kepala Sekolah/Pengasuh Pondok dengan surat pengantar PC.',
        },
        {
          kendala: 'Krisis kader / belum Makesta',
          pemicu: 'Jumlah anggota aktif kurang dari 15 orang atau tidak ada kader baru',
          solusi: 'Gabungkan peserta ke Makesta Zona bersama PK terdekat dan lakukan pendampingan RTL pasca-Makesta.',
        },
        {
          kendala: 'Administrasi & LPJ terbengkalai',
          pemicu: 'Surat keluar tidak bernomor standar / belum ada buku kas & agenda',
          solusi: 'Bimbingan teknis kesekretariatan oleh Sekretaris/PPK memakai Template Surat resmi di Caruban Core.',
        },
      ].forEach((row, idx) => {
        ensureSpace(16);
        writeWrapped(`${idx + 1}. ${row.kendala}`, marginX, 9.6, true);
        writeWrapped(`Indikator Pemicu: ${row.pemicu}`, marginX + 4, 8.7, false, [71, 85, 105]);
        writeWrapped(`Langkah Pembimbingan: ${row.solusi}`, marginX + 4, 8.7);
        y += 1.5;
      });

      writeWrapped('Daftar Checklist Kendala Umum PK', marginX, 9.8, true);
      PK_KENDALA_OPTIONS.forEach((opt) => writeWrapped(`- ${opt}`, marginX + 4, 8.6));

      // 05. Pembagian Peran & Wewenang Ekosistem PK
      writeSectionHeading(
        '05. Pembagian Peran & Wewenang Ekosistem PK',
        'Sinergi berjenjang agar pembinaan PK berjalan efektif dan terukur'
      );
      [
        {
          title: 'PC (Departemen PPK & Koorzon)',
          points: [
            'Memetakan kondisi seluruh PK per zona & memverifikasi keabsahan SP.',
            'Menjadwalkan visitasi lapangan, menulis catatan pembimbingan, serta menetapkan target RTL.',
            'Memverifikasi skor 5 pilar CORE yang otomatis masuk ke Leaderboard PK & Zona.',
          ],
        },
        {
          title: 'Pengurus PK (SLTP / SLTA / Ponpes)',
          points: [
            'Melaporkan profil kepengurusan, jumlah kader, status SP, dan agenda kegiatan.',
            'Mengisi laporan evaluasi mandiri (Self-Report) beserta kendala riil di lembaga.',
            'Menjalankan target Rencana Tindak Lanjut (RTL) bersama pembina zona.',
          ],
        },
        {
          title: 'PAC (Kecamatan)',
          points: [
            'Memantau kesehatan dan keaktifan PK yang berlokasi di kecamatannya.',
            'Membantu komunikasi awal pendirian PK baru serta koordinasi Makesta tingkat kecamatan.',
            'Mendampingi tim PC/Koorzon saat jadwal visitasi turun ke sekolah di wilayahnya.',
          ],
        },
      ].forEach((role) => {
        writeWrapped(role.title, marginX, 9.8, true);
        role.points.forEach((pt) => writeWrapped(`- ${pt}`, marginX + 4, 8.8));
        y += 1.5;
      });

      // 06. SOP Tahapan Pembinaan, Reward & Pembinaan Khusus
      writeSectionHeading(
        '06. SOP Tahapan Pembinaan, Reward & Pembinaan Khusus',
        'Apresiasi untuk PK berprestasi serta skema pendampingan intensif bagi PK yang tertinggal'
      );
      writeWrapped('Alur Siklus Pembinaan Tahunan PK', marginX, 9.8, true);
      [
        'Tahap 1 - Pendataan: Verifikasi Master PK, masa berlaku SP, dan struktur pengurus.',
        'Tahap 2 - Pengajuan Mandiri: PK mengisi 5 pilar, kendala, dan tautan arsip PDF pada Modul CORE.',
        'Tahap 3 - Visitasi & Bimbingan: Koorzon berkunjung, memberi arahan, dan memantau RTL PK.',
        'Tahap 4 - Akreditasi: Verifikasi PC, terbit Grade A-D, dan pemeringkatan Leaderboard.',
      ].forEach((step) => writeWrapped(`- ${step}`, marginX + 4, 8.8));

      y += 1.5;
      writeWrapped('Apresiasi & Reward (Grade A / Top Zona)', marginX, 9.8, true, [6, 95, 70]);
      [
        'Sertifikat Akreditasi Unggul PK dari PC IPNU-IPPNU Kabupaten Cirebon.',
        'Prioritas dukungan program, delegasi forum cabang/wilayah, dan publikasi resmi.',
        'Penghargaan Komisariat & Koorzon Teraktif pada momentum Konfercab / Harlah.',
      ].forEach((item) => writeWrapped(`- ${item}`, marginX + 4, 8.8));

      y += 1.5;
      writeWrapped('Tindakan Pembinaan & Sanksi Administratif', marginX, 9.8, true, [159, 18, 57]);
      [
        'Pendampingan prioritas oleh Koorzon bagi PK Grade C/D atau belum Makesta.',
        'Peringatan administratif tertulis jika keterlambatan laporan & SP melebihi 30 hari.',
        'Penundaan rekomendasi program cabang hingga target Rencana Tindak Lanjut (RTL) diselesaikan.',
      ].forEach((item) => writeWrapped(`- ${item}`, marginX + 4, 8.8));

      // Footer page numbers on every page
      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Caruban Core - Tata Aturan Ekosistem PK (Edisi 2026) | Halaman ${i} dari ${totalPages}`,
          pageWidth / 2,
          pageHeight - 9,
          { align: 'center' }
        );
      }

      doc.save('Tata_Aturan_CORE_Ekosistem_PK_2026.pdf');
      showToast('PDF Tata Aturan CORE berhasil diunduh', 'success');
    } catch (err) {
      console.error('Failed to export Core Rules PDF:', err);
      showToast('Gagal mengunduh PDF Tata Aturan CORE', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  useEffect(() => {
    const mainContent = document.getElementById('main-content');
    if (!mainContent) return;

    const handleScroll = () => {
      const scrollPosition = mainContent.scrollTop + 200;
      for (const section of sections) {
        const element = document.getElementById(section.id);
        if (
          element &&
          element.offsetTop <= scrollPosition &&
          element.offsetTop + element.offsetHeight > scrollPosition
        ) {
          setActiveSection(section.id);
          break;
        }
      }

      const winScroll = mainContent.scrollTop;
      const height = mainContent.scrollHeight - mainContent.clientHeight;
      const scrolled = height > 0 ? (winScroll / height) * 100 : 0;
      setScrollProgress(scrolled);
    };

    mainContent.addEventListener('scroll', handleScroll);
    return () => mainContent.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="text-[var(--text-main)] relative">
      <div className="sticky top-0 z-20 h-1 w-full bg-[var(--border-main)] rounded-full overflow-hidden mb-2">
        <motion.div
          className="h-full bg-emerald-600"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>

      <div className="w-full space-y-9 py-2 lg:py-4">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-6">
          <div className="space-y-3">
            <p className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-bold tracking-wide">
              <ShieldCheck size={15} />
              <span>Pedoman Ekosistem CORE Khusus Pimpinan Komisariat (PK)</span>
            </p>
            <h1 className="text-4xl lg:text-5xl font-extrabold text-[var(--text-main)] tracking-tight leading-tight max-w-3xl">
              Tata Aturan & Standar Operasional Ekosistem PK
            </h1>
            <p className="text-[var(--text-muted)] text-base lg:text-lg max-w-2xl leading-relaxed">
              Panduan menyeluruh Departemen Pengembangan & Pembinaan Komisariat (PPK) PC IPNU–IPPNU Kabupaten Cirebon: mulai dari legalitas SP, tata arsip, kaderisasi, visitasi, pembimbingan, hingga akreditasi Grade A–D.
            </p>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-main)]">
                <Users size={15} className="text-emerald-600" />
                Berlaku untuk: PC (PPK), Koorzon, PAC & PK (SLTP/SLTA/Ponpes)
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar size={15} className="text-sky-600" />
                Edisi Pedoman 2026
              </span>
            </div>
          </div>

          <PageHeaderToolbar label="Navigasi Tata Aturan CORE">
            <HeaderIconButton
              icon={<Download size={18} />}
              label="Unduh PDF Tata Aturan"
              tone="primary-emerald"
              disabled={downloadingPdf}
              onClick={downloadCoreRulesPdf}
            />
            <HeaderIconLink
              to="/core"
              icon={<ClipboardCheck size={17} />}
              label="Buka Modul CORE PK"
              tone="emerald"
            />
            <HeaderIconLink
              to="/leaderboard"
              icon={<Trophy size={17} />}
              label="Lihat Leaderboard PK"
              tone="amber"
            />
          </PageHeaderToolbar>
        </header>

        {/* 1. Legalitas & Pengarsipan PK */}
        <section id="pengarsipan" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-sky-600 text-white rounded-2xl">
              <Archive size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                01. Standar Legalitas & Pengarsipan PK
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Fondasi keabsahan SP dan tertib kesekretariatan sekolah atau pondok pesantren
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-3">
              <h3 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <Database size={18} className="text-sky-600" />
                <span>Legalitas SP & Arsip Digital</span>
              </h3>
              <ul className="space-y-2 text-sm text-[var(--text-muted)] leading-relaxed list-disc pl-5">
                <li>Setiap PK wajib memiliki SP kepengurusan aktif dari PC (atau rekomendasi PAC) serta melaporkannya pada menu Master PK & Modul CORE.</li>
                <li>Dokumen resmi (SP, surat menyurat, proposal, dan LPJ Makesta/proker) diarsipkan dalam format PDF rapi dengan penamaan <code className="font-mono text-xs">[KODE_PK]_[TAHUN]_[DOKUMEN].pdf</code>.</li>
                <li>Pengurus wajib memperbarui data anggota hasil Makesta ke Master Data Anggota agar NIA dan statistik kader tercatat otomatis.</li>
              </ul>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-3">
              <h3 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <FileText size={18} className="text-emerald-600" />
                <span>Administrasi Fisik & Sekretariat PK</span>
              </h3>
              <ul className="space-y-2 text-sm text-[var(--text-muted)] leading-relaxed list-disc pl-5">
                <li>Memiliki minimal 4 buku wajib: Buku Agenda Kegiatan, Buku Notulensi Rapat, Buku Kas Umum, dan Buku Inventaris/Tamu.</li>
                <li>Menyimpan dokumen asli di sekretariat PK (ruang OSIS/sekretariat pondok) dan salinan digital di Google Drive/tautan arsip CORE.</li>
                <li>Menyediakan atribut identitas PK yang layak (stempel resmi, kop surat, dan papan nama/bendera organisasi).</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 2. 5 Pilar Akreditasi PK */}
        <section id="pilar" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-emerald-600 text-white rounded-2xl">
              <ClipboardCheck size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                02. Lima Pilar Penilaian & Akreditasi PK
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                25 indikator penilaian (5 indikator per pilar, skor 1–5) yang menentukan Grade A, B, C, atau D
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {PK_CORE_PILLARS.map((pillar, idx) => (
              <div
                key={pillar.key}
                className="bg-[var(--bg-card)] border border-[var(--border-main)] p-5 rounded-2xl space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    Pilar 0{idx + 1} · {pillar.appSourceMenu}
                  </p>
                  <h3 className="text-base font-bold text-[var(--text-main)]">{pillar.label}</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{pillar.description}</p>
                  <ul className="text-xs text-[var(--text-muted)] space-y-1 pt-2 border-t border-[var(--border-main)] list-disc pl-4">
                    {pillar.questions.slice(0, 3).map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
                <Link
                  to={pillar.appSourceRoute}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline pt-2 inline-block"
                >
                  Buka menu {pillar.appSourceMenu} →
                </Link>
              </div>
            ))}

            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-5 rounded-2xl space-y-2.5">
              <p className="text-xs font-bold text-amber-600 dark:text-amber-400">Konversi Predikat</p>
              <h3 className="text-base font-bold text-[var(--text-main)]">Skala Grade Akreditasi</h3>
              <div className="space-y-2 text-xs pt-1">
                <div className="flex justify-between border-b border-[var(--border-main)] pb-1.5">
                  <span className="font-semibold text-emerald-600">Grade A (Unggul)</span>
                  <span className="tabular-nums font-bold">90 – 100%</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border-main)] pb-1.5">
                  <span className="font-semibold text-sky-600">Grade B (Baik)</span>
                  <span className="tabular-nums font-bold">75 – 89.9%</span>
                </div>
                <div className="flex justify-between border-b border-[var(--border-main)] pb-1.5">
                  <span className="font-semibold text-amber-600">Grade C (Cukup / Binaan)</span>
                  <span className="tabular-nums font-bold">60 – 74.9%</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-rose-600">Grade D (Prioritas Pendampingan)</span>
                  <span className="tabular-nums font-bold">&lt; 60%</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Visitasi & Mekanisme Audit PC */}
        <section id="audit" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-sky-600 text-white rounded-2xl">
              <Compass size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                03. Mekanisme Monitoring, Visitasi & Verifikasi
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Tiga lapisan verifikasi agar laporan PK sesuai kenyataan lapangan
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                title: '1. Laporan Mandiri PK (Self-Report)',
                icon: Smartphone,
                desc: 'PK mengisi capaian 5 pilar, status SP, kendala sekolah/pondok, dan tautan bukti arsip di Modul CORE dengan status Diajukan.',
              },
              {
                title: '2. Visitasi & Pendampingan Koorzon',
                icon: Users,
                desc: 'Tim Koorzon bersama Departemen PPK melakukan kunjungan terjadwal (menu Visitasi) untuk mengecek kondisi faktual, membina pengurus, dan memberi arahan solusi.',
              },
              {
                title: '3. Verifikasi & Penetapan Grade',
                icon: Scale,
                desc: 'PC atau Admin memverifikasi laporan (Terverifikasi) atau menandai Dalam Bimbingan jika masih ada Rencana Tindak Lanjut yang harus dituntaskan PK.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-3"
              >
                <item.icon size={22} className="text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-bold text-[var(--text-main)]">{item.title}</h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Matriks Kendala & Solusi Pembimbingan PK */}
        <section id="kendala" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-rose-600 text-white rounded-2xl">
              <AlertCircle size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                04. Matriks Kendala & Solusi Pembimbingan PK
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Panduan standar tindakan Koorzon/PC saat menemukan kendala di sekolah atau pesantren
              </p>
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/70 text-[var(--text-muted)] font-semibold">
                    <th className="py-3 px-4">Kendala Lapangan</th>
                    <th className="py-3 px-4">Indikator Pemicu</th>
                    <th className="py-3 px-4">Langkah Pembimbingan PC / Koorzon</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  <tr>
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">Belum ber-SP / SP kedaluwarsa</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Masa khidmat berakhir &gt; 30 hari tanpa Raker/reorganisasi</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Pendampingan rapat anggota/reorganisasi bersama PAC, percepatan penerbitan SP di PC.</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">Belum ada izin sekolah / pembina</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">PK kesulitan menggelar kegiatan formal di lingkungan madrasah/sekolah</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Audiensi resmi perwakilan PC + PAC ke Kepala Sekolah/Pengasuh Pondok dengan surat pengantar PC.</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">Krisis kader / belum Makesta</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Jumlah anggota aktif kurang dari 15 orang atau tidak ada kader baru</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Gabungkan peserta ke Makesta Zona bersama PK terdekat dan lakukan pendampingan RTL pasca-Makesta.</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">Administrasi & LPJ terbengkalai</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Surat keluar tidak bernomor standar / belum ada buku kas & agenda</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Bimbingan teknis kesekretariatan oleh Sekretaris/PPK memakai Template Surat resmi di Caruban Core.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* 5. Peran & Tanggung Jawab */}
        <section id="peran" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-teal-600 text-white rounded-2xl">
              <Users size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                05. Pembagian Peran & Wewenang Ekosistem PK
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Sinergi berjenjang agar pembinaan PK berjalan efektif dan terukur
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-2.5">
              <h3 className="text-base font-bold text-[var(--text-main)]">PC (Departemen PPK & Koorzon)</h3>
              <ul className="text-xs text-[var(--text-muted)] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Memetakan kondisi seluruh PK per zona & memverifikasi keabsahan SP.</li>
                <li>Menjadwalkan visitasi lapangan, menulis catatan pembimbingan, serta menetapkan target RTL.</li>
                <li>Memverifikasi skor 5 pilar CORE yang otomatis masuk ke Leaderboard PK & Zona.</li>
              </ul>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-2.5">
              <h3 className="text-base font-bold text-[var(--text-main)]">Pengurus PK (SLTP / SLTA / Ponpes)</h3>
              <ul className="text-xs text-[var(--text-muted)] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Melaporkan profil kepengurusan, jumlah kader, status SP, dan agenda kegiatan.</li>
                <li>Mengisi laporan evaluasi mandiri (Self-Report) beserta kendala riil di lembaga.</li>
                <li>Menjalankan target Rencana Tindak Lanjut (RTL) bersama pembina zona.</li>
              </ul>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-2.5">
              <h3 className="text-base font-bold text-[var(--text-main)]">PAC (Kecamatan)</h3>
              <ul className="text-xs text-[var(--text-muted)] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Memantau kesehatan dan keaktifan PK yang berlokasi di kecamatannya.</li>
                <li>Membantu komunikasi awal pendirian PK baru serta koordinasi Makesta tingkat kecamatan.</li>
                <li>Mendampingi tim PC/Koorzon saat jadwal visitasi turun ke sekolah di wilayahnya.</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 6. SOP Tahapan & Reward / Punishment */}
        <section id="reward" className="scroll-mt-24 space-y-6">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-amber-600 text-white rounded-2xl">
              <Award size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)]">
                06. SOP Tahapan Pembinaan, Reward & Pembinaan Khusus
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Apresiasi untuk PK berprestasi serta skema pendampingan intensif bagi PK yang tertinggal
              </p>
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-main)]">Alur Siklus Pembinaan Tahunan PK</h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                <p className="font-bold text-emerald-600">Tahap 1 · Pendataan</p>
                <p className="text-[var(--text-muted)]">Verifikasi Master PK, masa berlaku SP, dan struktur pengurus.</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                <p className="font-bold text-sky-600">Tahap 2 · Pengajuan Mandiri</p>
                <p className="text-[var(--text-muted)]">PK mengisi 5 pilar, kendala, dan tautan arsip PDF pada Modul CORE.</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                <p className="font-bold text-amber-600">Tahap 3 · Visitasi & Bimbingan</p>
                <p className="text-[var(--text-muted)]">Koorzon berkunjung, memberi arahan, dan memantau RTL PK.</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                <p className="font-bold text-teal-600">Tahap 4 · Akreditasi</p>
                <p className="text-[var(--text-muted)]">Verifikasi PC, terbit Grade A–D, dan pemeringkatan Leaderboard.</p>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-emerald-500/5 border border-emerald-500/25 p-6 rounded-2xl space-y-4">
              <h3 className="text-base font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                <Award size={18} />
                <span>Apresiasi & Reward (Grade A / Top Zona)</span>
              </h3>
              <ul className="space-y-2.5 text-xs text-[var(--text-main)]">
                {[
                  'Sertifikat Akreditasi Unggul PK dari PC IPNU–IPPNU Kabupaten Cirebon.',
                  'Prioritas dukungan program, delegasi forum cabang/wilayah, dan publikasi resmi.',
                  'Penghargaan Komisariat & Koorzon Teraktif pada momentum Konfercab / Harlah.',
                ].map((item) => (
                  <li key={item} className="flex gap-2.5 items-start">
                    <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-rose-500/5 border border-rose-500/25 p-6 rounded-2xl space-y-4">
              <h3 className="text-base font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2">
                <AlertTriangle size={18} />
                <span>Tindakan Pembinaan & Sanksi Administratif</span>
              </h3>
              <ul className="space-y-2.5 text-xs text-[var(--text-main)]">
                {[
                  'Pendampingan prioritas oleh Koorzon bagi PK Grade C/D atau belum Makesta.',
                  'Peringatan administratif tertulis jika keterlambatan laporan & SP melebihi 30 hari.',
                  'Penundaan rekomendasi program cabang hingga target Rencana Tindak Lanjut (RTL) diselesaikan.',
                ].map((item) => (
                  <li key={item} className="flex gap-2.5 items-start">
                    <XCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <footer className="pt-10 border-t border-[var(--border-main)] text-center space-y-2">
          <div className="flex items-center justify-center gap-2">
            <ShieldCheck className="text-emerald-600" size={18} />
            <span className="text-sm font-bold text-[var(--text-main)]">Caruban Core · Ekosistem PK</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Departemen Pengembangan & Pembinaan Komisariat (PPK) PC IPNU–IPPNU Kabupaten Cirebon
          </p>
        </footer>
      </div>
    </div>
  );
}
