import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { doc, getDoc, addDoc, collection } from 'firebase/firestore';
import { db, auth } from '../firebase';
import {
  GraduationCap, CheckCircle2, Building2, BookOpen, User, Phone,
  ExternalLink, ShieldCheck, ArrowRight, Copy, Check, AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { JENIS_BEASISWA_OPTIONS, KAMPUS_SUGGESTIONS } from '../utils/beasiswaConstants';
import { copyToClipboard } from '../utils/clipboardUtils';

interface BeasiswaInfo {
  id: string;
  judul: string;
  jenisBeasiswa?: string;
  deskripsi?: string;
  link?: string;
}

export default function PublicBeasiswaRegister() {
  const { beasiswaId } = useParams<{ beasiswaId: string }>();
  const [beasiswa, setBeasiswa] = useState<BeasiswaInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState<boolean>(!!beasiswaId);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<{
    id: string;
    namaLengkap: string;
    jenisBeasiswa: string;
    kampus: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [jenisOption, setJenisOption] = useState<string>('KIP-Kuliah');
  const [customJenis, setCustomJenis] = useState<string>('');
  const [formData, setFormData] = useState({
    namaLengkap: '',
    kampus: '',
    fakultasProdi: '',
    nimNia: '',
    asalPimpinan: '',
    noHp: '',
  });

  useEffect(() => {
    const loadBeasiswa = async () => {
      if (!beasiswaId) {
        setLoadingInfo(false);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'beasiswa', beasiswaId));
        if (snap.exists()) {
          const data = snap.data() as Omit<BeasiswaInfo, 'id'>;
          const item: BeasiswaInfo = { id: snap.id, ...data };
          setBeasiswa(item);
          const jenis = (data.jenisBeasiswa || '').trim();
          if (jenis) {
            if ((JENIS_BEASISWA_OPTIONS as readonly string[]).includes(jenis)) {
              setJenisOption(jenis);
            } else {
              setJenisOption('Lainnya');
              setCustomJenis(jenis);
            }
          }
        }
      } catch (err) {
        console.warn('Gagal memuat detail beasiswa:', err);
      } finally {
        setLoadingInfo(false);
      }
    };
    loadBeasiswa();
  }, [beasiswaId]);

  const resolvedJenisBeasiswa =
    beasiswa?.jenisBeasiswa?.trim()
      ? beasiswa.jenisBeasiswa.trim()
      : jenisOption === 'Lainnya'
        ? customJenis.trim() || 'Beasiswa Lainnya'
        : jenisOption;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!formData.namaLengkap.trim() || !formData.kampus.trim() || !resolvedJenisBeasiswa) {
      setErrorMsg('Nama lengkap, jenis beasiswa, dan asal kampus wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, string> = {
        beasiswaId: beasiswa?.id || beasiswaId || '',
        judulBeasiswa: beasiswa?.judul || resolvedJenisBeasiswa,
        jenisBeasiswa: resolvedJenisBeasiswa,
        namaLengkap: formData.namaLengkap.trim(),
        kampus: formData.kampus.trim(),
        fakultasProdi: formData.fakultasProdi.trim(),
        nimNia: formData.nimNia.trim(),
        asalPimpinan: formData.asalPimpinan.trim(),
        noHp: formData.noHp.trim(),
        sumberLink: beasiswaId ? `Link Beasiswa (${beasiswaId})` : 'Link Pendaftaran Umum',
        status: 'Terdaftar',
        createdAt: new Date().toISOString(),
      };
      if (auth.currentUser?.uid) {
        payload.createdBy = auth.currentUser.uid;
      }

      const docRef = await addDoc(collection(db, 'beasiswa_pendaftar'), payload);
      setSubmittedRecord({
        id: docRef.id,
        namaLengkap: payload.namaLengkap,
        jenisBeasiswa: payload.jenisBeasiswa,
        kampus: payload.kampus,
      });
    } catch (err: any) {
      console.error('Error registering scholarship:', err);
      setErrorMsg(err?.message || 'Gagal menyimpan pendaftaran. Silakan coba kembali.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInfo) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white p-4 md:p-10 selection:bg-blue-500/30">
      <div className="max-w-xl mx-auto space-y-6">
        {/* Top badge & Copy link */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck size={12} /> Formulir Pendaftaran Beasiswa
          </div>

          <button
            type="button"
            onClick={async () => {
              const ok = await copyToClipboard(window.location.href);
              if (ok) {
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 2000);
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-blue-400 transition-all"
          >
            {copiedLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            <span>{copiedLink ? 'Tersalin' : 'Salin Link'}</span>
          </button>
        </div>

        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center mx-auto">
            <GraduationCap size={28} />
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            Pendaftaran Beasiswa Kader
          </h1>
          <p className="text-zinc-400 text-xs md:text-sm">
            Data yang Anda kirimkan otomatis tercatat dalam daftar peserta berdasarkan jenis beasiswa dan asal kampus.
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-[32px] p-6 md:p-8 shadow-2xl space-y-6">
          {beasiswa && (
            <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/15 text-blue-400 border border-blue-500/30">
                  {beasiswa.jenisBeasiswa || 'Program Beasiswa'}
                </span>
                <span className="text-[10px] text-zinc-500 font-bold">Program Terverifikasi</span>
              </div>
              <h2 className="text-base md:text-lg font-black text-white">{beasiswa.judul}</h2>
              {beasiswa.deskripsi && (
                <p className="text-xs text-zinc-400 leading-relaxed">{beasiswa.deskripsi}</p>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            {!submittedRecord ? (
              <motion.form
                key="beasiswa-form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onSubmit={handleSubmit}
                className="space-y-4"
              >
                {errorMsg && (
                  <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                    <AlertCircle size={16} className="shrink-0 text-rose-400 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                    <User size={12} className="text-blue-400" /> Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.namaLengkap}
                    onChange={(e) => setFormData({ ...formData, namaLengkap: e.target.value })}
                    placeholder="Masukkan nama lengkap sesuai KTM / KTP"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  />
                </div>

                {!beasiswa?.jenisBeasiswa ? (
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                      <GraduationCap size={12} className="text-blue-400" /> Jenis Beasiswa *
                    </label>
                    <select
                      value={jenisOption}
                      onChange={(e) => setJenisOption(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    >
                      {JENIS_BEASISWA_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    {jenisOption === 'Lainnya' && (
                      <input
                        type="text"
                        required
                        value={customJenis}
                        onChange={(e) => setCustomJenis(e.target.value)}
                        placeholder="Tuliskan nama jenis beasiswa..."
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                      <GraduationCap size={12} className="text-blue-400" /> Jenis Beasiswa
                    </label>
                    <div className="w-full bg-zinc-950/70 border border-blue-500/30 rounded-2xl p-3.5 text-sm font-bold text-blue-300">
                      {beasiswa.jenisBeasiswa}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                    <Building2 size={12} className="text-blue-400" /> Asal Kampus / Perguruan Tinggi *
                  </label>
                  <input
                    type="text"
                    required
                    list="public-kampus-suggestions"
                    value={formData.kampus}
                    onChange={(e) => setFormData({ ...formData, kampus: e.target.value })}
                    placeholder="Contoh: UIN Siber Syekh Nurjati Cirebon / UGJ / UMC"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  />
                  <datalist id="public-kampus-suggestions">
                    {KAMPUS_SUGGESTIONS.map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                      <BookOpen size={12} className="text-blue-400" /> Fakultas / Prodi
                    </label>
                    <input
                      type="text"
                      value={formData.fakultasProdi}
                      onChange={(e) => setFormData({ ...formData, fakultasProdi: e.target.value })}
                      placeholder="Contoh: PAI / Teknik Informatika"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1">
                      NIM / NIA (Opsional)
                    </label>
                    <input
                      type="text"
                      value={formData.nimNia}
                      onChange={(e) => setFormData({ ...formData, nimNia: e.target.value })}
                      placeholder="Nomor induk"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1">
                      Asal Pimpinan (PK / PAC / PR)
                    </label>
                    <input
                      type="text"
                      value={formData.asalPimpinan}
                      onChange={(e) => setFormData({ ...formData, asalPimpinan: e.target.value })}
                      placeholder="Contoh: PK PTNU / PAC Weru"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-1 flex items-center gap-1.5">
                      <Phone size={12} className="text-blue-400" /> No. HP / WhatsApp
                    </label>
                    <input
                      type="text"
                      value={formData.noHp}
                      onChange={(e) => setFormData({ ...formData, noHp: e.target.value })}
                      placeholder="08xxxxxxxxxx"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black py-4 rounded-2xl shadow-lg shadow-blue-900/30 active:scale-[0.98] transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-xs mt-2"
                >
                  {submitting ? 'Menyimpan Pendaftaran...' : (
                    <>
                      <span>Kirim & Catat Pendaftaran</span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </motion.form>
            ) : (
              <motion.div
                key="beasiswa-success"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                className="py-6 text-center space-y-5"
              >
                <div className="w-16 h-16 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/20">
                  <CheckCircle2 size={34} />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-black text-white">Pendaftaran Tercatat!</h3>
                  <p className="text-xs text-zinc-400">
                    Data Anda sudah masuk dalam daftar peserta beasiswa Caruban CORE.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-left space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Nama Peserta:</span>
                    <span className="font-bold text-white text-right">{submittedRecord.namaLengkap}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Jenis Beasiswa:</span>
                    <span className="font-bold text-blue-400 text-right">{submittedRecord.jenisBeasiswa}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Asal Kampus:</span>
                    <span className="font-bold text-emerald-400 text-right">{submittedRecord.kampus}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  {beasiswa?.link && (
                    <a
                      href={beasiswa.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
                    >
                      <span>Lanjut ke Portal Pendaftaran Resmi</span>
                      <ExternalLink size={15} />
                    </a>
                  )}
                  <Link
                    to="/beasiswa"
                    className="w-full py-3.5 px-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs transition-all"
                  >
                    Buka Menu Info & Daftar Peserta Beasiswa
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedRecord(null);
                      setFormData({
                        namaLengkap: '',
                        kampus: '',
                        fakultasProdi: '',
                        nimNia: '',
                        asalPimpinan: '',
                        noHp: '',
                      });
                    }}
                    className="text-[11px] font-bold text-zinc-500 hover:text-white transition-colors pt-1"
                  >
                    Daftarkan peserta lain
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <p className="text-center text-[10px] font-black text-zinc-600 uppercase tracking-[0.25em]">
          Caruban Core &copy; PC IPNU IPPNU Kabupaten Cirebon
        </p>
      </div>
    </div>
  );
}
