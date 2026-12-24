import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Printer,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { logWorkspaceAudit } from '../../services/workspaceService';
import {
  evaluateLpjCompleteness,
  exportLpjToDocx,
  exportLpjToPdf,
  type LpjCompilationPayload,
} from '../../utils/lpjExporter';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import { resolveWorkspaceKopSpec } from '../../utils/pedomanIpnuIppnu';
import { isValidSkStructureEntry } from '../../utils/skParser';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceMenuKey,
  WorkspacePolicy,
  WorkspaceProgram,
} from '../../types/workspace';
import type { WorkspaceKasTransaction } from './WorkspaceFinance';

interface SimpleAgenda {
  id: string;
  title: string;
  date: string;
  unit_bidang?: string;
}

interface SimpleLetter {
  id: string;
  nomorSurat: string;
  perihal: string;
  tujuan?: string;
  tanggal: string;
  status?: string;
}

interface SimpleAttendance {
  id: string;
  meetingId: string;
  checkInMethod?: string;
}

interface WorkspaceLpjCompilerProps {
  workspace: Workspace;
  members: WorkspaceMember[];
  policies: WorkspacePolicy[];
  programs: WorkspaceProgram[];
  agendas: SimpleAgenda[];
  lettersOut: SimpleLetter[];
  attendances: SimpleAttendance[];
  transactions: WorkspaceKasTransaction[];
  capability: WorkspaceCapability;
  onNavigateTab: (tab: WorkspaceMenuKey) => void;
}

function formatRupiah(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);
}

export const WorkspaceLpjCompiler: React.FC<WorkspaceLpjCompilerProps> = ({
  workspace,
  members,
  policies,
  programs,
  agendas,
  lettersOut,
  attendances,
  transactions,
  capability,
  onNavigateTab,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();
  const [exportingType, setExportingType] = useState<'pdf' | 'docx' | null>(null);

  const actorName = userData?.displayName || user?.displayName || user?.email || 'Pengurus';
  const kop = useMemo(() => resolveWorkspaceKopSpec(workspace), [workspace]);

  const lpjPayload = useMemo<LpjCompilationPayload>(() => {
    const activeMembers = members.filter(
      (m) => m.is_active !== false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
    );
    const archivedMembers = members.filter(
      (m) => m.is_active === false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
    );

    const attendanceSummaries = agendas.map((agenda) => {
      const list = attendances.filter((a) => a.meetingId === agenda.id);
      const qrCount = list.filter((a) => a.checkInMethod === 'qr').length;
      const locationCount = list.filter((a) => a.checkInMethod === 'location').length;
      return {
        agendaId: agenda.id,
        agendaTitle: agenda.title,
        agendaDate: agenda.date,
        unitBidang: agenda.unit_bidang || 'Pengurus Harian',
        totalAttendees: list.length,
        qrCount,
        locationCount,
      };
    });

    const totalMasuk = transactions
      .filter((t) => t.jenis === 'masuk')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);
    const totalKeluar = transactions
      .filter((t) => t.jenis === 'keluar')
      .reduce((acc, t) => acc + Number(t.nominal || 0), 0);

    return {
      workspace,
      activeMembers,
      archivedMembers,
      policies,
      programs,
      attendanceSummaries,
      letters: lettersOut.map((l) => ({
        id: l.id,
        nomorSurat: l.nomorSurat,
        perihal: l.perihal,
        tujuan: l.tujuan || '-',
        tanggal: l.tanggal,
        status: l.status || 'Tercatat',
      })),
      finance: {
        totalMasuk,
        totalKeluar,
        saldoAkhir: totalMasuk - totalKeluar,
        transactions: transactions.map((t) => ({
          id: t.id,
          tanggal: t.tanggal,
          uraian: t.uraian,
          jenis: t.jenis,
          nominal: Number(t.nominal || 0),
          bidang: t.bidang,
        })),
      },
      generatedAt: new Date().toISOString(),
      generatedByName: actorName,
    };
  }, [workspace, members, policies, programs, agendas, attendances, lettersOut, transactions, actorName]);

  const missingAlerts = useMemo(() => evaluateLpjCompleteness(lpjPayload), [lpjPayload]);

  const handleExportPdf = async () => {
    setExportingType('pdf');
    try {
      await exportLpjToPdf(lpjPayload);
      if (user?.uid) {
        await logWorkspaceAudit({
          workspaceId: workspace.id,
          workspaceName: workspace.nama_lembaga,
          actor: { uid: user.uid, actorName, actorEmail: user.email },
          roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
          action: 'LPJ_EXPORTED_PDF',
          summary: `Mengekspor kompilasi LPJ akhir masa khidmat ke format PDF (${programs.length} program, ${policies.length} kebijakan).`,
        });
      }
      showToast('File LPJ PDF siap cetak berhasil diunduh.', 'success');
    } catch (err: any) {
      showToast('Gagal mengekspor LPJ PDF: ' + (err?.message || 'error'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportDocx = async () => {
    setExportingType('docx');
    try {
      await exportLpjToDocx(lpjPayload);
      if (user?.uid) {
        await logWorkspaceAudit({
          workspaceId: workspace.id,
          workspaceName: workspace.nama_lembaga,
          actor: { uid: user.uid, actorName, actorEmail: user.email },
          roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
          action: 'LPJ_EXPORTED_DOCX',
          summary: `Mengekspor kompilasi LPJ akhir masa khidmat ke format Word (.docx).`,
        });
      }
      showToast('File LPJ Word (.docx) berhasil diunduh.', 'success');
    } catch (err: any) {
      showToast('Gagal mengekspor LPJ DOCX: ' + (err?.message || 'error'), 'error');
    } finally {
      setExportingType(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Action Header */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="space-y-1">
          <h3 className="text-base font-black text-[var(--text-main)]">
            Kompilasi LPJ Akhir Masa Khidmat Otomatis
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            Merangkum Struktur SP &amp; Tupoksi, Riwayat Reshuffle, Log Kebijakan, Realisasi Program Kerja per Bidang, Kehadiran QR, Arsip Surat, dan Laporan Keuangan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
          >
            <Printer size={14} />
            <span>Cetak Pratinjau</span>
          </button>
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <FileDown size={14} />
            <span>{exportingType === 'pdf' ? 'Menyusun PDF...' : 'Ekspor PDF Siap Cetak'}</span>
          </button>
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handleExportDocx}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Download size={14} />
            <span>{exportingType === 'docx' ? 'Menyusun DOCX...' : 'Ekspor Word (.docx)'}</span>
          </button>
        </div>
      </div>

      {/* Completeness Alert Indicators */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 space-y-2.5 print:hidden">
        <div className="flex items-center justify-between">
          <p className="text-xs font-black uppercase tracking-wider text-[var(--text-muted)]">
            Indikator Kelengkapan Berkas LPJ
          </p>
          {missingAlerts.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-500">
              <CheckCircle2 size={14} /> Semua Bagian Terisi Lengkap
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-500">
              <AlertTriangle size={14} /> {missingAlerts.length} Bagian Perlu Dilengkapi
            </span>
          )}
        </div>

        {missingAlerts.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {missingAlerts.map((alert) => (
              <div
                key={alert.key}
                className={cn(
                  'rounded-xl border p-3 flex items-start justify-between gap-2 text-xs',
                  alert.severity === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/10'
                    : 'border-sky-500/30 bg-sky-500/10'
                )}
              >
                <div>
                  <p className="font-bold text-[var(--text-main)]">{alert.label}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">{alert.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (alert.key === 'sk') onNavigateTab('profil');
                    else if (alert.key === 'struktur' || alert.key === 'tupoksi') onNavigateTab('struktur');
                    else if (alert.key === 'kebijakan') onNavigateTab('kebijakan');
                    else if (alert.key.startsWith('program')) onNavigateTab('program');
                    else if (alert.key === 'keuangan') onNavigateTab('keuangan');
                    else onNavigateTab('kesekretariatan');
                  }}
                  className="text-[11px] font-bold text-emerald-500 hover:underline shrink-0 cursor-pointer"
                >
                  Lengkapi
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Print-Ready Preview Sheet */}
      <div
        className={cn(
          'rounded-2xl border border-[var(--border-main)] bg-white text-gray-900 p-6 sm:p-8 space-y-6 shadow-sm',
          kop.fontStyle === 'serif' ? 'font-serif' : 'font-sans'
        )}
      >
        {/* Official Single-Banom Kop Surat (matching TemplateSurat, strictly no gabungan) */}
        <div className="pb-2">
          <div className="flex items-center justify-between gap-4">
            <div className="w-20 h-20 sm:w-24 sm:h-24 shrink-0 flex items-center justify-center">
              <img
                src={kop.logoUrl}
                alt={`Logo Resmi ${kop.banom}`}
                className="w-full h-full object-contain filter drop-shadow-sm"
              />
            </div>
            <div
              className={cn(
                'flex-1 text-right',
                kop.fontStyle === 'serif' ? 'font-serif' : 'font-sans'
              )}
            >
              <h2
                className={cn(
                  'text-[13px] md:text-[15px] font-bold tracking-wider uppercase',
                  kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
                )}
              >
                {kop.tingkatPimpinan}
              </h2>
              <h1
                className={cn(
                  'text-[18px] md:text-[22px] font-bold tracking-tight uppercase leading-tight my-0.5',
                  kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
                )}
              >
                {kop.organisasiNama}
              </h1>
              <h3
                className={cn(
                  'text-[13px] md:text-[15px] font-bold tracking-wider uppercase',
                  kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
                )}
              >
                {kop.namaWilayah}
              </h3>
              <p className="text-[11px] text-gray-700 leading-tight mt-1">
                {kop.alamatSekretariat}
              </p>
            </div>
          </div>
          <div className="w-full mt-2.5">
            <div
              className={cn(
                'h-[2px] w-full',
                kop.banom === 'IPPNU' ? 'bg-[#00592e]' : 'bg-[#006633]'
              )}
            />
            <div
              className={cn(
                'h-[0.75px] w-full mt-[1.5px]',
                kop.banom === 'IPPNU' ? 'bg-[#00592e]' : 'bg-[#006633]'
              )}
            />
          </div>
        </div>

        {/* Document Title */}
        <div className="text-center pb-2 space-y-1">
          <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide underline underline-offset-4">
            Laporan Pertanggungjawaban (LPJ)
          </h2>
          <p className="text-xs text-gray-600">
            SP Nomor: {safeRenderText(workspace.nomor_sk)} · Masa Khidmat:{' '}
            {toReadableDateString(workspace.tgl_mulai_sk)} s.d.{' '}
            {toReadableDateString(workspace.tgl_berakhir_sk)}
          </p>
        </div>

        {/* Bab I */}
        <section className="space-y-2">
          <h4
            className={cn(
              'text-xs font-black uppercase tracking-wider',
              kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
            )}
          >
            Bab I. Struktur Kepengurusan &amp; Tupoksi ({lpjPayload.activeMembers.length} Pengurus Aktif
            {lpjPayload.archivedMembers.length > 0
              ? ` · ${lpjPayload.archivedMembers.length} Arsip PAW`
              : ''}
            )
          </h4>
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-gray-100 text-gray-800 font-bold">
                <tr>
                  <th className="p-2">Bidang</th>
                  <th className="p-2">Jabatan</th>
                  <th className="p-2">Nama</th>
                  <th className="p-2">NIA</th>
                  <th className="p-2">Tupoksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {lpjPayload.activeMembers.map((m) => (
                  <tr key={m.id}>
                    <td className="p-2">{safeRenderText(m.unit_bidang)}</td>
                    <td className="p-2 font-semibold">{safeRenderText(m.jabatan)}</td>
                    <td className="p-2">{safeRenderText(m.nama)}</td>
                    <td className="p-2 font-mono">{safeRenderText(m.nia, '-')}</td>
                    <td className="p-2 text-gray-600">{safeRenderText(m.tupoksi, '-')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bab II */}
        <section className="space-y-2">
          <h4
            className={cn(
              'text-xs font-black uppercase tracking-wider',
              kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
            )}
          >
            Bab II. Log Kebijakan Pimpinan ({policies.length} Ketetapan)
          </h4>
          {policies.length === 0 ? (
            <p className="text-xs text-gray-500 italic">Belum ada catatan log kebijakan.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {policies.map((p) => (
                <li key={p.id} className="rounded-lg border border-gray-200 p-2.5 bg-gray-50/50">
                  <span className="font-mono font-bold">{safeRenderText(p.nomor_keputusan)}</span> ·{' '}
                  {toReadableDateString(p.tanggal)} ({safeRenderText(p.forum_rapat)}) —{' '}
                  <strong>{safeRenderText(p.judul)}</strong>: {safeRenderText(p.isi_kebijakan)}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Bab III */}
        <section className="space-y-2">
          <h4
            className={cn(
              'text-xs font-black uppercase tracking-wider',
              kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
            )}
          >
            Bab III. Realisasi Program Kerja Per Bidang ({programs.length} Program)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-gray-100 text-gray-800 font-bold">
                <tr>
                  <th className="p-2">Bidang</th>
                  <th className="p-2">Program Kerja</th>
                  <th className="p-2">Anggaran</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Alasan Perubahan / Kendala</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {programs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-3 text-center text-gray-500">
                      Belum ada program kerja tercatat.
                    </td>
                  </tr>
                ) : (
                  programs.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2">{safeRenderText(p.unit_bidang)}</td>
                      <td className="p-2 font-semibold">{safeRenderText(p.nama_program)}</td>
                      <td className="p-2">
                        {formatRupiah(Number(p.realisasi_biaya ?? p.estimasi_biaya ?? 0))}
                      </td>
                      <td className="p-2 font-bold">{safeRenderText(p.status_realisasi)}</td>
                      <td className="p-2 text-gray-600">
                        {[p.alasan_perubahan, p.kendala_teknis].filter(Boolean).join(' | ') || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bab IV & V Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 space-y-1">
            <h4
              className={cn(
                'text-xs font-black uppercase tracking-wider flex items-center gap-1.5',
                kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
              )}
            >
              <FileText size={13} /> Bab IV. Kehadiran &amp; Persuratan
            </h4>
            <p className="text-xs">
              Agenda Kegiatan: <strong>{lpjPayload.attendanceSummaries.length}</strong> · Total Presensi QR/GPS:{' '}
              <strong>
                {lpjPayload.attendanceSummaries.reduce((acc, a) => acc + a.totalAttendees, 0)}
              </strong>
            </p>
            <p className="text-xs">
              Arsip Surat Keluar Tertaut: <strong>{lpjPayload.letters.length} surat</strong>
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 space-y-1">
            <h4
              className={cn(
                'text-xs font-black uppercase tracking-wider',
                kop.banom === 'IPPNU' ? 'text-[#00592e]' : 'text-[#006633]'
              )}
            >
              Bab V. Ringkasan Keuangan Pimpinan
            </h4>
            <p className="text-xs">
              Pemasukan: <strong className="text-emerald-700">{formatRupiah(lpjPayload.finance.totalMasuk)}</strong> ·
              Pengeluaran: <strong className="text-rose-600">{formatRupiah(lpjPayload.finance.totalKeluar)}</strong>
            </p>
            <p className="text-xs">
              Saldo Akhir Kas: <strong>{formatRupiah(lpjPayload.finance.saldoAkhir)}</strong> ({lpjPayload.finance.transactions.length} transaksi)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
