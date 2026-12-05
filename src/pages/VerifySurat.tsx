import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { collection, query, where, getDocs, limit } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { CheckCircle2, XCircle, FileText, ArrowLeft, Loader2, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';

interface VerifiedSuratData {
  nomorSurat: string;
  jenisSurat?: string;
  perihal: string;
  tujuan: string;
  tanggal: string | null;
  status?: string;
  penandatangan?: string;
}

const VerifySurat: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [isVerifying, setIsVerifying] = useState(true);
  const [suratData, setSuratData] = useState<VerifiedSuratData | null>(null);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);

  useEffect(() => {
    const verifyDocument = async () => {
      if (!id) {
        setIsVerifying(false);
        return;
      }

      setIsVerifying(true);
      setServiceUnavailable(false);

      try {
        const res = await fetch(`/api/surat/verify/${encodeURIComponent(id)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.valid) {
            setSuratData({
              nomorSurat: data.nomorSurat || id.replace(/-/g, '/'),
              jenisSurat: data.jenisSurat,
              perihal: data.perihal || '-',
              tujuan: data.tujuan || '-',
              tanggal: data.tanggal || null,
              status: data.status,
              penandatangan: data.penandatangan,
            });
            return;
          }
        }

        if (res.status === 404) {
          setSuratData(null);
          return;
        }

        // Fallback to direct Firestore query if user is already signed in (e.g., server Admin SDK unavailable)
        if (auth.currentUser) {
          const decoded = decodeURIComponent(id);
          const originalNomor = decoded.replace(/-/g, '/');
          const candidates = Array.from(new Set([decoded, originalNomor]));
          const collections: Array<{ name: 'suratKeluar' | 'suratMasuk' | 'agendas'; label: string }> = [
            { name: 'suratKeluar', label: 'Surat Keluar' },
            { name: 'suratMasuk', label: 'Surat Masuk' },
            { name: 'agendas', label: 'Surat / Agenda' },
          ];

          for (const col of collections) {
            for (const nomor of candidates) {
              const q = query(collection(db, col.name), where('nomorSurat', '==', nomor), limit(1));
              const snapshot = await getDocs(q);
              if (!snapshot.empty) {
                const raw = snapshot.docs[0].data() as any;
                setSuratData({
                  nomorSurat: raw.nomorSurat || nomor,
                  jenisSurat: col.label,
                  perihal: raw.perihal || raw.title || '-',
                  tujuan: raw.tujuanSurat || raw.tujuan || raw.asalSurat || raw.location || '-',
                  tanggal: raw.tanggalKirim || raw.tanggalSurat || raw.tanggalTerima || raw.tanggal || raw.date || raw.createdAt || null,
                  status: raw.status || 'Tercatat',
                  penandatangan: raw.penandatangan || raw.organizer || 'PC IPNU-IPPNU Kabupaten Cirebon',
                });
                return;
              }
            }
          }
          setSuratData(null);
          return;
        }

        if (res.status === 503) {
          setServiceUnavailable(true);
        }
        setSuratData(null);
      } catch (error) {
        console.error('Error verifying document:', error);
        setServiceUnavailable(true);
        setSuratData(null);
      } finally {
        setIsVerifying(false);
      }
    };

    verifyDocument();
  }, [id]);

  const formattedTanggal = (() => {
    if (!suratData?.tanggal) return '-';
    const d = new Date(suratData.tanggal);
    if (Number.isNaN(d.getTime())) return String(suratData.tanggal);
    return d.toLocaleDateString('id-ID', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  })();

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-main)] flex flex-col items-center justify-center p-4 font-sans">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-[32px] p-8 shadow-2xl"
      >
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-[var(--bg-app)] rounded-2xl flex items-center justify-center mx-auto mb-4">
            <FileText size={32} className="text-zinc-400" />
          </div>
          <h1 className="text-2xl font-black tracking-tighter">Verifikasi Surat</h1>
          <p className="text-zinc-500 text-sm font-medium mt-2">Sistem Validasi Dokumen Digital</p>
        </div>

        {isVerifying ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 size={48} className="text-[var(--accent-primary)] animate-spin mb-4" />
            <p className="text-zinc-400 font-bold uppercase tracking-widest text-xs">Memverifikasi...</p>
          </div>
        ) : suratData ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-6"
          >
            <div className="bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/20 rounded-2xl p-6 flex flex-col items-center text-center">
              <CheckCircle2 size={48} className="text-[var(--accent-primary)] mb-4" />
              <h2 className="text-xl font-black text-[var(--accent-primary)]">DOKUMEN VALID</h2>
              <p className="text-[var(--accent-primary)]/80 text-xs font-bold uppercase tracking-widest mt-1">
                {suratData.jenisSurat ? `${suratData.jenisSurat} — ` : ''}Tercatat di Sistem
              </p>
            </div>

            <div className="space-y-4 bg-[var(--bg-app)] rounded-2xl p-6 border border-[var(--border-main)]">
              <div>
                <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Nomor Surat</p>
                <p className="font-bold break-all">{suratData.nomorSurat}</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Perihal</p>
                <p className="font-bold">{suratData.perihal}</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Tujuan / Asal</p>
                <p className="font-bold">{suratData.tujuan}</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Tanggal Dokumen</p>
                <p className="font-bold">{formattedTanggal}</p>
              </div>
              {suratData.penandatangan && (
                <div>
                  <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Penandatangan / Penyelenggara</p>
                  <p className="font-bold">{suratData.penandatangan}</p>
                </div>
              )}
              {suratData.status && (
                <div>
                  <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mb-1">Status</p>
                  <p className="font-bold">{suratData.status}</p>
                </div>
              )}
            </div>
          </motion.div>
        ) : serviceUnavailable ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-8 flex flex-col items-center text-center"
          >
            <AlertTriangle size={48} className="text-amber-500 mb-4" />
            <h2 className="text-lg font-black text-amber-500">VERIFIKASI SEMENTARA TERBATAS</h2>
            <p className="text-amber-600 dark:text-amber-400 text-xs font-semibold mt-2 leading-relaxed">
              Layanan verifikasi publik sementara tidak dapat menjangkau server. Silakan masuk sebagai pengurus untuk memverifikasi dokumen ini.
            </p>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-8 flex flex-col items-center text-center"
          >
            <XCircle size={48} className="text-rose-500 mb-4" />
            <h2 className="text-xl font-black text-rose-500">DOKUMEN TIDAK DITEMUKAN</h2>
            <p className="text-rose-500/80 text-xs font-bold uppercase tracking-widest mt-2">
              Surat ini mungkin palsu atau belum tercatat di sistem.
            </p>
          </motion.div>
        )}

        <div className="mt-8">
          <Link
            to="/"
            className="flex items-center justify-center gap-2 w-full py-4 bg-[var(--bg-card)] hover:opacity-80 text-[var(--text-main)] rounded-2xl font-black text-sm transition-colors border border-[var(--border-main)]"
          >
            <ArrowLeft size={16} />
            KEMBALI KE BERANDA
          </Link>
        </div>
      </motion.div>
    </div>
  );
};

export default VerifySurat;
