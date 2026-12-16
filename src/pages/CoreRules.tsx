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
} from 'lucide-react';
import { motion } from 'framer-motion';
import { CORE_RULES_SECTIONS as sections, PK_CORE_PILLARS } from '../constants/coreRules';

export default function CoreRules() {
  const [, setActiveSection] = useState('pengarsipan');
  const [scrollProgress, setScrollProgress] = useState(0);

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
        <header className="space-y-4 border-b border-[var(--border-main)] pb-6">
          <p className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-bold tracking-wide">
            <ShieldCheck size={15} />
            <span>Pedoman Ekosistem CORE Khusus Pimpinan Komisariat (PK)</span>
          </p>
          <h1 className="text-4xl lg:text-5xl font-extrabold text-[var(--text-main)] tracking-tight leading-tight max-w-3xl">
            Tata Aturan & Standar Operasional Ekosistem PK
          </h1>
          <p className="text-[var(--text-muted)] text-base lg:text-lg max-w-2xl leading-relaxed">
            Panduan menyeluruh Departemen Pengembangan & Pembinaan Komisariat (PPK) PC IPNU–IPPNU Kabupaten Cirebon: mulai dari legalitas SK, tata arsip, kaderisasi, visitasi, pembimbingan, hingga akreditasi Grade A–D.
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

          <div className="flex flex-wrap gap-2.5 pt-1">
            <Link
              to="/core"
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
            >
              <ClipboardCheck size={15} />
              <span>Buka Modul CORE PK</span>
            </Link>
            <Link
              to="/leaderboard"
              className="px-4 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] inline-flex items-center gap-1.5"
            >
              <Trophy size={15} className="text-amber-600" />
              <span>Lihat Leaderboard PK</span>
            </Link>
          </div>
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
                Fondasi keabsahan SK/SP dan tertib kesekretariatan sekolah atau pondok pesantren
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-3">
              <h3 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <Database size={18} className="text-sky-600" />
                <span>Legalitas SK & Arsip Digital</span>
              </h3>
              <ul className="space-y-2 text-sm text-[var(--text-muted)] leading-relaxed list-disc pl-5">
                <li>Setiap PK wajib memiliki SK/SP kepengurusan aktif dari PC (atau rekomendasi PAC) serta melaporkannya pada menu Master PK & Modul CORE.</li>
                <li>Dokumen resmi (SK, surat menyurat, proposal, dan LPJ Makesta/proker) diarsipkan dalam format PDF rapi dengan penamaan <code className="font-mono text-xs">[KODE_PK]_[TAHUN]_[DOKUMEN].pdf</code>.</li>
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
                desc: 'PK mengisi capaian 5 pilar, status SK, kendala sekolah/pondok, dan tautan bukti arsip di Modul CORE dengan status Diajukan.',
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
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">Belum ber-SK / SK kedaluwarsa</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Masa khidmat berakhir &gt; 30 hari tanpa Raker/reorganisasi</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">Pendampingan rapat anggota/reorganisasi bersama PAC, percepatan penerbitan SP/SK di PC.</td>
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
                <li>Memetakan kondisi seluruh PK per zona & memverifikasi keabsahan SK.</li>
                <li>Menjadwalkan visitasi lapangan, menulis catatan pembimbingan, serta menetapkan target RTL.</li>
                <li>Memverifikasi skor 5 pilar CORE yang otomatis masuk ke Leaderboard PK & Zona.</li>
              </ul>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-2xl space-y-2.5">
              <h3 className="text-base font-bold text-[var(--text-main)]">Pengurus PK (SLTP / SLTA / Ponpes)</h3>
              <ul className="text-xs text-[var(--text-muted)] space-y-1.5 list-disc pl-4 leading-relaxed">
                <li>Melaporkan profil kepengurusan, jumlah kader, status SK, dan agenda kegiatan.</li>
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
                <p className="text-[var(--text-muted)]">Verifikasi Master PK, masa berlaku SK, dan struktur pengurus.</p>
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
                  'Peringatan administratif tertulis jika keterlambatan laporan & SK melebihi 30 hari.',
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
