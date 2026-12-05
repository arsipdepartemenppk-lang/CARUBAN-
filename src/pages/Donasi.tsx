import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Trophy, ExternalLink, Copy, Check, Server, Database, ShieldCheck } from 'lucide-react';
import QRCode from 'react-qr-code';
import { useToast } from '../components/Toast';
import { cn } from '../lib/utils';

const QRIS_DANA_URL =
  'https://link.dana.id/minta?full_url=https://qr.dana.id/v1/281012012022091881532845';

const CONTRIBUTION_TIERS = [
  { id: '5k', amount: 5000, nominal: 'Rp5.000', title: 'Kader Peduli', desc: 'Setara harga es teh, tapi manfaatnya abadi.' },
  { id: '20k', amount: 20000, nominal: 'Rp20.000', title: 'Pejuang Digital', desc: 'Membantu mempercepat akses data organisasi.' },
  { id: '50k', amount: 50000, nominal: 'Rp50.000+', title: 'Benteng Caruban', desc: 'Kontribusi besar untuk stabilitas aplikasi ke depan.' },
];

export default function Donasi() {
  const { showToast } = useToast();
  const [selectedTierId, setSelectedTierId] = useState<string>('20k');
  const [copiedLink, setCopiedLink] = useState(false);

  const selectedTier =
    CONTRIBUTION_TIERS.find((t) => t.id === selectedTierId) || CONTRIBUTION_TIERS[1];

  const handleCopyPaymentLink = async () => {
    try {
      await navigator.clipboard.writeText(QRIS_DANA_URL);
      setCopiedLink(true);
      showToast('Tautan pembayaran QRIS DANA berhasil disalin', 'success');
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showToast('Gagal menyalin tautan pembayaran', 'error');
    }
  };

  return (
    <div>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5 max-w-4xl mx-auto">
        <div className="relative rounded-3xl overflow-hidden p-6 md:p-8 text-center text-white">
          <div className="absolute inset-0 bg-[var(--accent-primary)]" />
          <div className="relative z-10">
            <h2 className="text-3xl md:text-4xl font-black mb-4 tracking-tighter">Satu Koin untuk Sejuta Khidmat</h2>
            <p className="text-base md:text-lg opacity-90 max-w-xl mx-auto">
              Caruban Core adalah rumah digital kita. Mari ikut merawat dan membesarkannya agar manfaatnya terus mengalir ke seluruh pelosok Cirebon.
            </p>
          </div>
        </div>

        <div className="bg-zinc-50 dark:bg-zinc-900/50 p-6 md:p-8 rounded-3xl border border-zinc-100 dark:border-zinc-800">
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed text-base md:text-lg italic text-center">
            "Rekan-Rekanita, Caruban Core bukan sekadar aplikasi, ini adalah ikhtiar digital kita untuk merawat khidmat di PC IPNU IPPNU Kabupaten Cirebon. Agar operasional dan perawatan rumah digital ini tetap terjaga 24 jam, mari kita patungan seikhlasnya melalui Koin Khidmat. Setiap koin yang Anda berikan adalah napas bagi perjuangan kita di ruang digital."
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          {[
            { icon: Server, label: 'Penyimpanan Dokumen & Media', desc: 'Arsip surat, dokumentasi visitasi, dan e-book kader.' },
            { icon: Database, label: 'Basis Data & Sinkronisasi', desc: 'Layanan real-time anggota, presensi QR, dan peta zona.' },
            { icon: ShieldCheck, label: 'Keamanan & Pemeliharaan', desc: 'Pembaruan sistem, SSL, dan audit keamanan berkala.' },
          ].map((item, i) => {
            const Icon = item.icon;
            return (
              <div key={i} className="bg-white dark:bg-zinc-800 p-5 rounded-2xl border border-[var(--border-main)] space-y-2">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] flex items-center justify-center">
                  <Icon size={18} />
                </div>
                <p className="text-sm font-black text-[var(--text-main)]">{item.label}</p>
                <p className="text-xs text-zinc-500 leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>

        <div>
          <p className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)] mb-3">
            Pilih Niat Kontribusi (Pilihan Paket Khidmat)
          </p>
          <div className="grid md:grid-cols-3 gap-5">
            {CONTRIBUTION_TIERS.map((item) => {
              const active = item.id === selectedTierId;
              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setSelectedTierId(item.id)}
                  className={cn(
                    'p-6 rounded-2xl border transition-all text-left group',
                    active
                      ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/20'
                      : 'bg-white dark:bg-zinc-800 border-[var(--border-main)] hover:border-[var(--accent-primary)]'
                  )}
                >
                  <p className="text-2xl font-black text-[var(--accent-primary)] mb-1">{item.nominal}</p>
                  <p className="font-bold text-sm mb-1.5 text-[var(--text-main)]">{item.title}</p>
                  <p className="text-xs text-zinc-500">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6 items-start">
          <div className="bg-white dark:bg-zinc-800 p-7 rounded-3xl border border-[var(--border-main)] text-center shadow-lg">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-500 text-[11px] font-bold mb-4">
              Paket Terpilih: {selectedTier.title} ({selectedTier.nominal})
            </div>
            <div className="bg-white p-4 rounded-2xl inline-block mx-auto mb-4 shadow-sm border border-zinc-200">
              <QRCode value={QRIS_DANA_URL} size={176} level="M" />
            </div>
            <p className="font-black text-lg text-[var(--text-main)]">Scan QRIS Koin Khidmat</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Pembayaran aman & instan via DANA, GoPay, OVO, ShopeePay & Mobile Banking
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <a
                href={QRIS_DANA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold border border-emerald-500/20 transition-all"
              >
                Buka di Aplikasi DANA <ExternalLink size={12} />
              </a>
              <button
                type="button"
                onClick={handleCopyPaymentLink}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-app)] hover:opacity-80 text-[var(--text-main)] text-xs font-bold border border-[var(--border-main)] transition-all"
              >
                {copiedLink ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                {copiedLink ? 'Tersalin' : 'Salin Tautan'}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-800 p-7 rounded-3xl border border-[var(--border-main)] text-left space-y-4">
            <h4 className="font-black text-base">Kanal Transfer Bank Resmi</h4>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Nomor rekening bank resmi PC IPNU-IPPNU Kabupaten Cirebon belum dipublikasikan langsung pada halaman ini. Untuk transfer nominal besar atau bukti donasi resmi, silakan gunakan QRIS di samping atau hubungi Bendahara PC IPNU-IPPNU Kab. Cirebon.
            </p>
            <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5 text-xs">
              <p className="font-bold text-[var(--text-main)]">Lembaga Penerima</p>
              <p className="text-zinc-500">PC IPNU - IPPNU Kabupaten Cirebon</p>
              <p className="text-zinc-500">Kanal Terverifikasi: QRIS Koin Khidmat (DANA)</p>
            </div>
          </div>
        </div>

        <div className="bg-zinc-50 dark:bg-zinc-900/50 p-8 rounded-3xl border border-zinc-100 dark:border-zinc-800">
          <h3 className="text-xl font-black mb-3 flex items-center gap-3">
            <Trophy className="text-amber-500" /> Apresiasi Penggerak Khidmat
          </h3>
          <p className="text-zinc-500 text-sm">
            Rekapitulasi donatur yang bersedia dipublikasikan akan ditampilkan setelah diverifikasi oleh Bendahara PC.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
