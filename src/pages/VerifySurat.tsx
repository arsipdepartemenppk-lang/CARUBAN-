import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import QRCode from 'react-qr-code';
import { collection, doc, getDoc, query, where, getDocs, limit } from 'firebase/firestore';
import { db, auth } from '../firebase';
import {
  CheckCircle2,
  XCircle,
  FileText,
  ArrowLeft,
  Loader2,
  AlertTriangle,
  ShieldCheck,
  Building2,
  Calendar,
  MapPin,
  Clock,
  FolderKanban,
  Printer,
  Download,
  Users,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import {
  buildWorkspaceVerifyUrl,
  evaluateWorkspaceSkVerification,
  type SkVerificationEvaluation,
  type VerifiedWorkspaceSkPayload,
} from '../utils/skVerifyUtils';
import { buildPublicVerificationSlug } from '../utils/publicVerification';
import { LOGO_IPNU, LOGO_IPPNU } from '../utils/pdfUtils';
import { isValidSkStructureEntry } from '../utils/skParser';
import type { WorkspaceSkSummaryMember } from '../types/workspace';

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
  const [searchParams] = useSearchParams();
  const workspaceParam = (searchParams.get('workspace') || searchParams.get('ws') || '').trim();
  const skParam = (searchParams.get('sk') || '').trim();
  const effectiveWorkspaceId =
    workspaceParam || (id && id.startsWith('ws_') ? id : '');
  const isSkMode = Boolean(effectiveWorkspaceId);

  const [isVerifying, setIsVerifying] = useState(true);
  const [suratData, setSuratData] = useState<VerifiedSuratData | null>(null);
  const [skEvaluation, setSkEvaluation] = useState<SkVerificationEvaluation | null>(null);
  const [skNotFound, setSkNotFound] = useState(false);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);

  useEffect(() => {
    let active = true;

    const verifyWorkspaceSk = async (wsId: string) => {
      setIsVerifying(true);
      setServiceUnavailable(false);
      setSkNotFound(false);
      setSkEvaluation(null);
      setSuratData(null);

      try {
        // 1. Try server verification endpoint first (works even when Firestore client is unauthenticated)
        let loadedWorkspace: VerifiedWorkspaceSkPayload | null = null;
        let apiSaidNotFound = false;

        try {
          const res = await fetch(
            `/api/workspace/verify?workspace=${encodeURIComponent(wsId)}&sk=${encodeURIComponent(
              skParam
            )}`
          );
          if (res.ok) {
            const payload = await res.json();
            if (payload?.valid && payload?.workspace) {
              loadedWorkspace = payload.workspace as VerifiedWorkspaceSkPayload;
            }
          } else if (res.status === 404) {
            apiSaidNotFound = true;
          }
        } catch {
          // Network or server endpoint unavailable; fall back cleanly to Firestore SDK
        }

        // 2. Direct Firestore public single-doc lookup fallback
        if (!loadedWorkspace && !apiSaidNotFound) {
          try {
            const snap = await getDoc(doc(db, 'workspaces', wsId));
            if (snap.exists()) {
              loadedWorkspace = {
                id: snap.id,
                ...(snap.data() as any),
              } as VerifiedWorkspaceSkPayload;
            } else {
              apiSaidNotFound = true;
            }
          } catch (fsErr) {
            console.warn('Firestore SK verification fallback notice:', fsErr);
            if (active) {
              setServiceUnavailable(true);
            }
            return;
          }
        }

        if (!active) return;

        if (!loadedWorkspace) {
          setSkNotFound(true);
          return;
        }

        // 3. If legacy workspace didn't cache sk_susunan_ringkas yet and user is signed in, query non-PII fields from workspace_members
        if (
          (!Array.isArray(loadedWorkspace.sk_susunan_ringkas) ||
            loadedWorkspace.sk_susunan_ringkas.length === 0) &&
          auth.currentUser
        ) {
          try {
            const memSnap = await getDocs(
              query(
                collection(db, 'workspace_members'),
                where('workspace_id', '==', wsId),
                limit(250)
              )
            );
            const fallbackMembers: WorkspaceSkSummaryMember[] = memSnap.docs
              .map((d) => d.data() as any)
              .filter(
                (m) =>
                  m &&
                  m.is_active !== false &&
                  isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
              )
              .map((m) => ({
                unit_bidang: String(m.unit_bidang || 'Pengurus Harian'),
                jabatan: String(m.jabatan),
                nama: String(m.nama),
              }));
            if (fallbackMembers.length > 0) {
              loadedWorkspace = {
                ...loadedWorkspace,
                sk_susunan_ringkas: fallbackMembers,
              };
            }
          } catch {
            // Ignore member lookup failure for restricted viewers
          }
        }

        if (!active) return;
        setSkEvaluation(evaluateWorkspaceSkVerification(loadedWorkspace, skParam));
      } finally {
        if (active) setIsVerifying(false);
      }
    };

    const verifyLetter = async (letterId: string) => {
      setIsVerifying(true);
      setServiceUnavailable(false);
      setSkEvaluation(null);
      setSkNotFound(false);

      try {
        const decoded = decodeURIComponent(letterId);
        const slug = buildPublicVerificationSlug(decoded);
        let apiStatus = 0;

        try {
          const res = await fetch(`/api/surat/verify/${encodeURIComponent(letterId)}`);
          apiStatus = res.status;
          if (res.ok) {
            const data = await res.json();
            if (data?.valid && active) {
              setSuratData({
                nomorSurat: data.nomorSurat || letterId.replace(/-/g, '/'),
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
        } catch {
          // Network/API endpoint unavailable; continue to Firestore public_verifications single-doc fallback
        }

        // Unauthenticated single-doc lookup against /public_verifications/{slug}
        if (slug) {
          try {
            const publicSnap = await getDoc(doc(db, 'public_verifications', slug));
            if (publicSnap.exists() && active) {
              const raw = publicSnap.data() as any;
              setSuratData({
                nomorSurat: raw.nomorSurat || decoded.replace(/-/g, '/'),
                jenisSurat: raw.jenisSurat || 'Surat Resmi',
                perihal: raw.perihal || '-',
                tujuan: raw.tujuan || '-',
                tanggal: raw.tanggal || null,
                status: raw.status || 'Tercatat',
                penandatangan: raw.penandatangan || 'PC IPNU-IPPNU Kabupaten Cirebon',
              });
              return;
            }
          } catch (fsPublicErr) {
            console.warn('Public verification Firestore lookup notice:', fsPublicErr);
          }
        }

        if (apiStatus === 404 && !auth.currentUser) {
          if (active) setSuratData(null);
          return;
        }

        if (auth.currentUser) {
          const originalNomor = decoded.replace(/-/g, '/');
          const candidates = Array.from(new Set([decoded, originalNomor]));
          const collections: Array<{
            name: 'suratKeluar' | 'suratMasuk' | 'agendas';
            label: string;
          }> = [
            { name: 'suratKeluar', label: 'Surat Keluar' },
            { name: 'suratMasuk', label: 'Surat Masuk' },
            { name: 'agendas', label: 'Surat / Agenda' },
          ];

          for (const col of collections) {
            for (const nomor of candidates) {
              const q = query(
                collection(db, col.name),
                where('nomorSurat', '==', nomor),
                limit(1)
              );
              const snapshot = await getDocs(q);
              if (!snapshot.empty && active) {
                const raw = snapshot.docs[0].data() as any;
                setSuratData({
                  nomorSurat: raw.nomorSurat || nomor,
                  jenisSurat: col.label,
                  perihal: raw.perihal || raw.title || '-',
                  tujuan: raw.tujuanSurat || raw.tujuan || raw.asalSurat || raw.location || '-',
                  tanggal:
                    raw.tanggalKirim ||
                    raw.tanggalSurat ||
                    raw.tanggalTerima ||
                    raw.tanggal ||
                    raw.date ||
                    raw.createdAt ||
                    null,
                  status: raw.status || 'Tercatat',
                  penandatangan:
                    raw.penandatangan || raw.organizer || 'PC IPNU-IPPNU Kabupaten Cirebon',
                });
                return;
              }
            }
          }
          if (active) setSuratData(null);
          return;
        }

        if (apiStatus === 503 && active) {
          setServiceUnavailable(true);
        }
        if (active) setSuratData(null);
      } catch (error) {
        console.error('Error verifying document:', error);
        if (active) {
          setServiceUnavailable(true);
          setSuratData(null);
        }
      } finally {
        if (active) setIsVerifying(false);
      }
    };

    if (effectiveWorkspaceId) {
      verifyWorkspaceSk(effectiveWorkspaceId);
    } else if (id) {
      verifyLetter(id);
    } else {
      setIsVerifying(false);
      setSuratData(null);
    }

    return () => {
      active = false;
    };
  }, [effectiveWorkspaceId, id, skParam]);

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

  const groupedSusunan = useMemo(() => {
    if (!skEvaluation?.skSusunanRingkas?.length) return [];
    const groups = new Map<string, WorkspaceSkSummaryMember[]>();
    skEvaluation.skSusunanRingkas.forEach((item) => {
      const unit = item.unit_bidang || 'Pengurus Harian';
      const existing = groups.get(unit);
      if (existing) existing.push(item);
      else groups.set(unit, [item]);
    });
    return Array.from(groups.entries()).map(([unitBidang, members]) => ({
      unitBidang,
      members,
    }));
  }, [skEvaluation]);

  const issuerHeading = useMemo(() => {
    if (!skEvaluation) return null;
    const isIppnu = skEvaluation.banom === 'IPPNU';
    const isPcWorkspace = skEvaluation.tingkatan === 'PC';
    return {
      logoUrl: isIppnu ? LOGO_IPPNU : LOGO_IPNU,
      tingkatPengesah: isPcWorkspace ? 'PIMPINAN PUSAT' : 'PIMPINAN CABANG',
      organisasiNama: isIppnu
        ? 'IKATAN PELAJAR PUTRI NAHDLATUL ULAMA'
        : 'IKATAN PELAJAR NAHDLATUL ULAMA',
      wilayahPengesah: isPcWorkspace ? 'REPUBLIK INDONESIA' : 'KABUPATEN CIREBON',
      accentClass: isIppnu ? 'text-[#00592e] border-[#00592e]' : 'text-[#006633] border-[#006633]',
      isIppnu,
    };
  }, [skEvaluation]);

  const skQrVerifyUrl = skEvaluation
    ? buildWorkspaceVerifyUrl(
        typeof window !== 'undefined' ? window.location.origin : '',
        skEvaluation.workspaceId,
        skEvaluation.currentNomorSk
      )
    : '';

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-main)] flex flex-col items-center justify-center p-4 sm:p-6 font-sans print:bg-white print:p-0">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          'w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-[32px] p-5 sm:p-8 shadow-2xl print:shadow-none print:border-0 print:bg-white print:rounded-none print:p-0',
          isSkMode ? 'max-w-4xl' : 'max-w-lg'
        )}
      >
        <div className="text-center mb-6 print:hidden">
          <div className="w-16 h-16 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl flex items-center justify-center mx-auto mb-4">
            {isSkMode ? (
              <ShieldCheck size={32} className="text-emerald-500" />
            ) : (
              <FileText size={32} className="text-zinc-400" />
            )}
          </div>
          <h1 className="text-2xl font-black tracking-tighter">
            {isSkMode ? 'Verifikasi & Salinan Surat Pengesahan (SP) Kepengurusan' : 'Verifikasi Surat'}
          </h1>
          <p className="text-[var(--text-muted)] text-sm font-medium mt-1.5">
            {isSkMode
              ? 'Sistem Validasi Legalitas, Masa Khidmat & Lampiran SP IPNU–IPPNU'
              : 'Sistem Validasi Dokumen Digital'}
          </p>
        </div>

        {isVerifying ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 size={48} className="text-[var(--accent-primary)] animate-spin mb-4" />
            <p className="text-[var(--text-muted)] font-bold uppercase tracking-widest text-xs">
              Memverifikasi...
            </p>
          </div>
        ) : isSkMode && skEvaluation && issuerHeading ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-6"
          >
            {/* Status Banner */}
            <div
              className={cn(
                'rounded-2xl p-5 flex flex-col items-center text-center border print:hidden',
                skEvaluation.tone === 'emerald'
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : skEvaluation.tone === 'amber'
                    ? 'bg-amber-500/10 border-amber-500/30'
                    : 'bg-rose-500/10 border-rose-500/30'
              )}
            >
              {skEvaluation.tone === 'emerald' ? (
                <CheckCircle2 size={44} className="text-emerald-500 mb-2.5" />
              ) : skEvaluation.tone === 'amber' ? (
                <AlertTriangle size={44} className="text-amber-500 mb-2.5" />
              ) : (
                <XCircle size={44} className="text-rose-500 mb-2.5" />
              )}
              <h2
                className={cn(
                  'text-lg font-black tracking-tight',
                  skEvaluation.tone === 'emerald'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : skEvaluation.tone === 'amber'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                )}
              >
                {skEvaluation.headline}
              </h2>
              <p className="text-xs text-[var(--text-muted)] font-medium mt-1.5 leading-relaxed max-w-xl">
                {skEvaluation.subtitle}
              </p>

              {/* Action Buttons: Print SP & Open Original Uploaded PDF */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Cetak / Simpan PDF Surat SP</span>
                </button>
                {skEvaluation.skFileUrl && (
                  <a
                    href={skEvaluation.skFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-500/40 bg-[var(--bg-card)] hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold transition-colors"
                  >
                    <Download size={14} />
                    <span>
                      Buka Scan PDF SP Asli
                      {skEvaluation.skFileName ? ` (${skEvaluation.skFileName})` : ''}
                    </span>
                  </a>
                )}
              </div>
            </div>

            {/* Quick Verification Metadata Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--bg-app)] rounded-2xl p-4 sm:p-5 border border-[var(--border-main)] text-xs print:hidden">
              <div className="flex items-start justify-between gap-3 md:col-span-2 border-b border-[var(--border-main)] pb-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-1">
                    Nama Lembaga Pimpinan
                  </p>
                  <p className="font-black text-sm text-[var(--text-main)] flex items-center gap-1.5">
                    <Building2 size={14} className="text-emerald-500 shrink-0" />
                    <span>{skEvaluation.namaLembaga}</span>
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
                  {skEvaluation.banom} · {skEvaluation.tingkatan}
                </span>
              </div>

              <div>
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-1">
                  Nomor SP Kepengurusan Resmi
                </p>
                <p className="font-bold text-[var(--text-main)] break-all">
                  {skEvaluation.currentNomorSk}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Versi SP v{skEvaluation.skVersion} · Kode Indeks {skEvaluation.kodeOrganisasi}
                </p>
              </div>

              <div>
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-1 flex items-center gap-1">
                  <Clock size={11} /> Status Hitung Mundur
                </p>
                <p
                  className={cn(
                    'font-black',
                    skEvaluation.tone === 'emerald'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : skEvaluation.tone === 'amber'
                        ? 'text-amber-500'
                        : 'text-rose-500'
                  )}
                >
                  {skEvaluation.countdownLabel}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Masa khidmat baku {skEvaluation.tingkatan}: {skEvaluation.masaKhidmatPedoman}
                </p>
              </div>

              <div>
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-1 flex items-center gap-1">
                  <Calendar size={11} /> Berlaku SP
                </p>
                <p className="font-bold text-[var(--text-main)]">
                  {skEvaluation.tglMulaiLabel} – {skEvaluation.tglBerakhirLabel}
                </p>
              </div>

              <div>
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-1 flex items-center gap-1">
                  <MapPin size={11} /> Wilayah / Sekretariat
                </p>
                <p className="font-semibold text-[var(--text-main)]">
                  {skEvaluation.zonaKoorzon}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {skEvaluation.alamatSekretariat}
                </p>
              </div>

              {skEvaluation.supersededEntry && (
                <div className="md:col-span-2 rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 space-y-1">
                  <p className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                    Catatan SP Versi Lama (QR Tercetak)
                  </p>
                  <p className="text-[11px] text-[var(--text-main)] font-semibold break-all">
                    {skEvaluation.supersededEntry.nomor_sk} (v{skEvaluation.supersededEntry.sk_version})
                  </p>
                </div>
              )}
            </div>

            {/* OFFICIAL SURAT PENGESAHAN (SP KEPENGURUSAN) DOCUMENT SHEET */}
            <article
              className={cn(
                'bg-white text-zinc-950 border border-zinc-300 rounded-2xl p-6 sm:p-10 shadow-md space-y-6 print:shadow-none print:border-0 print:rounded-none print:p-6',
                issuerHeading.isIppnu ? 'font-serif' : 'font-sans'
              )}
            >
              {/* Single-Banom Official Kop Surat */}
              <header className="border-b-[3px] border-double border-[#006633] pb-4 flex items-center gap-4">
                <img
                  src={issuerHeading.logoUrl}
                  alt={`Logo ${skEvaluation.banom}`}
                  className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0"
                />
                <div className="flex-1 text-center leading-tight">
                  <p className={cn('text-xs sm:text-sm font-bold tracking-wide', issuerHeading.accentClass)}>
                    {issuerHeading.tingkatPengesah}
                  </p>
                  <p className={cn('text-sm sm:text-base font-black tracking-tight', issuerHeading.accentClass)}>
                    {issuerHeading.organisasiNama}
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-zinc-900">
                    {issuerHeading.wilayahPengesah}
                  </p>
                  <p className="text-[11px] text-zinc-600 mt-1">
                    {skEvaluation.alamatSekretariat !== 'Belum dilengkapi'
                      ? skEvaluation.alamatSekretariat
                      : 'Sekretariat Pimpinan Cabang Kabupaten Cirebon'}
                  </p>
                </div>
              </header>

              {/* Title & Number */}
              <div className="text-center space-y-1 pt-1">
                <p className="text-base sm:text-lg font-black tracking-wide underline decoration-2 underline-offset-4">
                  SURAT PENGESAHAN
                </p>
                <p className="text-xs sm:text-sm font-bold text-zinc-800">
                  Nomor: {skEvaluation.currentNomorSk}
                </p>
                <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-600 pt-2">
                  TENTANG
                </p>
                <p className="text-xs sm:text-sm font-black uppercase leading-snug max-w-2xl mx-auto">
                  PENGESAHAN SUSUNAN PENGURUS {skEvaluation.namaLembaga}
                </p>
                <p className="text-xs font-bold uppercase text-zinc-700">
                  MASA KHIDMAT {skEvaluation.tglMulaiLabel} – {skEvaluation.tglBerakhirLabel}
                </p>
              </div>

              {/* Diktum */}
              <div className="text-xs sm:text-[13px] leading-relaxed text-zinc-800 space-y-3">
                <p className="font-bold italic text-center">Bismillahirrahmanirrahim</p>
                <p className="text-center font-black tracking-wider uppercase">
                  MEMUTUSKAN / MENETAPKAN
                </p>

                <table className="w-full text-left border-collapse">
                  <tbody>
                    <tr className="align-top">
                      <td className="py-1.5 pr-3 font-bold whitespace-nowrap w-24">KESATU</td>
                      <td className="py-1.5 pr-2 font-bold">:</td>
                      <td className="py-1.5">
                        Mengesahkan susunan pengurus <strong>{skEvaluation.namaLembaga}</strong> ({skEvaluation.banom} tingkatan{' '}
                        <strong>{skEvaluation.tingkatan}</strong>) dengan masa khidmat baku{' '}
                        <strong>{skEvaluation.masaKhidmatPedoman}</strong> terhitung sejak tanggal{' '}
                        <strong>{skEvaluation.tglMulaiLabel}</strong> sampai dengan{' '}
                        <strong>{skEvaluation.tglBerakhirLabel}</strong> sebagaimana tercantum pada Lampiran Surat Pengesahan ini.
                      </td>
                    </tr>
                    <tr className="align-top">
                      <td className="py-1.5 pr-3 font-bold whitespace-nowrap">KEDUA</td>
                      <td className="py-1.5 pr-2 font-bold">:</td>
                      <td className="py-1.5">
                        Surat Pengesahan ini tercatat resmi sebagai SP Versi{' '}
                        <strong>v{skEvaluation.skVersion}</strong> (Kode Indeks Organisasi{' '}
                        <strong>{skEvaluation.kodeOrganisasi}</strong>) dan berlaku sepanjang memenuhi ketentuan PD/PRT &amp; Pedoman Administrasi PP {skEvaluation.banom}.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Pengesahan & QR Stamp */}
              <div className="border-t border-zinc-200 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-zinc-800">
                <div className="space-y-1">
                  <p>
                    Ditetapkan pada: <strong>{skEvaluation.tglMulaiLabel}</strong>
                  </p>
                  <p>
                    Instansi Pengesah: <strong>{skEvaluation.instansiPengesahSk}</strong>
                  </p>
                  <p className="text-[11px] text-zinc-600">
                    Disahkan Sistem oleh: {skEvaluation.approvedByName}
                    {skEvaluation.approvedAtLabel !== '-' ? ` (${skEvaluation.approvedAtLabel})` : ''}
                  </p>
                </div>

                {skQrVerifyUrl && (
                  <div className="flex items-center gap-3 bg-zinc-50 border border-zinc-200 rounded-xl p-2.5 shrink-0">
                    <QRCode value={skQrVerifyUrl} size={64} level="M" bgColor="#FFFFFF" fgColor="#09090b" />
                    <div className="text-[10px] leading-tight text-zinc-700">
                      <p className="font-black uppercase text-emerald-700">Terverifikasi Digital</p>
                      <p className="font-mono">{skEvaluation.workspaceId}</p>
                      <p className="text-zinc-500">SP v{skEvaluation.skVersion}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Lampiran Susunan Pengurus SP */}
              <section className="border-t-2 border-zinc-300 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wider text-zinc-600">
                      Lampiran Surat Pengesahan Nomor: {skEvaluation.currentNomorSk}
                    </p>
                    <h3 className="text-sm sm:text-base font-black text-zinc-950 uppercase flex items-center gap-2 mt-0.5">
                      <Users size={16} className="text-emerald-700 shrink-0" />
                      <span>Susunan Pengurus {skEvaluation.namaLembaga}</span>
                    </h3>
                  </div>
                  {skEvaluation.skSusunanRingkas.length > 0 && (
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                      {skEvaluation.skSusunanRingkas.length} Pengurus
                    </span>
                  )}
                </div>

                {groupedSusunan.length > 0 ? (
                  <div className="space-y-4">
                    {groupedSusunan.map((grp) => (
                      <div key={grp.unitBidang} className="space-y-1.5">
                        <p className="text-xs font-black uppercase tracking-wide text-[#006633] border-b border-zinc-200 pb-1">
                          {grp.unitBidang}
                        </p>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-zinc-100 text-[10px] uppercase tracking-wider text-zinc-600">
                                <th className="py-1.5 px-2.5 border border-zinc-200 w-10 text-center">No</th>
                                <th className="py-1.5 px-2.5 border border-zinc-200 w-5/12">Jabatan</th>
                                <th className="py-1.5 px-2.5 border border-zinc-200">Nama Pengurus</th>
                              </tr>
                            </thead>
                            <tbody>
                              {grp.members.map((m, idx) => (
                                <tr key={`${grp.unitBidang}-${idx}`} className="odd:bg-white even:bg-zinc-50/70">
                                  <td className="py-1.5 px-2.5 border border-zinc-200 text-center tabular-nums text-zinc-500">
                                    {idx + 1}
                                  </td>
                                  <td className="py-1.5 px-2.5 border border-zinc-200 font-semibold text-zinc-800">
                                    {m.jabatan}
                                  </td>
                                  <td className="py-1.5 px-2.5 border border-zinc-200 font-bold text-zinc-950">
                                    {m.nama}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-4 text-xs text-zinc-600 leading-relaxed">
                    Daftar susunan pengurus lampiran SP belum disinkronkan pada SP versi ini. Admin atau Sekretaris PC dapat membuka menu{' '}
                    <strong>Profil &amp; Legalitas</strong> pada Ruang Kerja lalu menekan{' '}
                    <strong>Sinkronkan Daftar Pengurus ke QR</strong> atau melampirkan file PDF SP asli.
                  </div>
                )}
              </section>
            </article>

            {auth.currentUser && (
              <Link
                to="/ruang-kerja"
                className="flex items-center justify-center gap-2 w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold text-xs transition-colors print:hidden"
              >
                <FolderKanban size={15} />
                <span>Buka Ruang Kerja Kepengurusan</span>
              </Link>
            )}
          </motion.div>
        ) : isSkMode && skNotFound ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-7 flex flex-col items-center text-center"
          >
            <XCircle size={46} className="text-rose-500 mb-3" />
            <h2 className="text-lg font-black text-rose-500">SP KEPENGURUSAN TIDAK DITEMUKAN</h2>
            <p className="text-rose-500/80 text-xs font-semibold mt-2 leading-relaxed">
              ID ruang kerja atau nomor SP pada QR Code tidak terdaftar atau telah dihapus dari sistem.
            </p>
          </motion.div>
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

        <div className="mt-6 print:hidden">
          <Link
            to="/"
            className="flex items-center justify-center gap-2 w-full py-3.5 bg-[var(--bg-card)] hover:opacity-80 text-[var(--text-main)] rounded-2xl font-black text-xs uppercase tracking-wider transition-colors border border-[var(--border-main)]"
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
