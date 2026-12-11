import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Calendar,
  FileText,
  Inbox,
  Lock,
  Search,
  Send,
} from 'lucide-react';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import { OFFICIAL_LETTER_CLASSIFICATIONS } from '../../utils/letterNumbering';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspacePolicy,
} from '../../types/workspace';

interface SimpleLetter {
  id: string;
  nomorSurat: string;
  perihal: string;
  tujuan?: string;
  tanggal: string;
  status?: string;
}

interface SimpleAgenda {
  id: string;
  title: string;
  date: string;
  unit_bidang?: string;
}

interface WorkspaceSecretariatProps {
  workspace: Workspace;
  capability: WorkspaceCapability;
  lettersOut: SimpleLetter[];
  lettersInCount: number;
  agendas: SimpleAgenda[];
  policies: WorkspacePolicy[];
}

export const WorkspaceSecretariat: React.FC<WorkspaceSecretariatProps> = ({
  workspace,
  capability,
  lettersOut,
  lettersInCount,
  agendas,
  policies,
}) => {
  const navigate = useNavigate();
  const [searchLetter, setSearchLetter] = useState('');

  const pedoman = useMemo(
    () => getPedomanBanomProfile(workspace.banom, workspace.tingkatan),
    [workspace.banom, workspace.tingkatan]
  );

  const filteredLettersOut = useMemo(() => {
    const q = searchLetter.trim().toLowerCase();
    const sorted = [...lettersOut].sort((a, b) =>
      String(b.tanggal || '').localeCompare(String(a.tanggal || ''))
    );
    if (!q) return sorted;
    return sorted.filter(
      (l) =>
        (l.nomorSurat || '').toLowerCase().includes(q) ||
        (l.perihal || '').toLowerCase().includes(q) ||
        (l.tujuan || '').toLowerCase().includes(q)
    );
  }, [lettersOut, searchLetter]);

  const recentAgendas = useMemo(
    () =>
      [...agendas]
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        .slice(0, 5),
    [agendas]
  );

  return (
    <div className="space-y-6">
      {/* Pedoman Kesekretariatan & Akses Persuratan Terkunci Tingkatan */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
              <Lock size={12} />
              <span>
                {capability.isDeveloperFullControl
                  ? `Kendali Penuh Developer · Kode Organisasi ${pedoman.kodeOrganisasi}`
                  : `Kewenangan Sekretaris Induk · ${pedoman.pedomanTitle}`}
              </span>
            </p>
            <h3 className="text-base sm:text-lg font-black text-[var(--text-main)]">
              Kesekretariatan &amp; Tata Persuratan Resmi ({workspace.tingkatan} {workspace.banom})
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-2xl">
              {capability.isDeveloperFullControl
                ? 'Developer memiliki kendali penuh pembuatan, pengesahan, dan arsip persuratan sesuai pedoman resmi PP IPNU/IPPNU.'
                : capability.canManageLettersLockedTier
                  ? pedoman.tupoksiSekretaris
                  : 'Mode Hanya Lihat pada arsip kesekretariatan. Penerbitan surat resmi dikelola Sekretaris Induk dan disahkan Ketua.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {capability.canManageLettersLockedTier && (
              <button
                type="button"
                onClick={() => navigate('/templates')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <FileText size={14} />
                <span>
                  {capability.isDeveloperFullControl
                    ? `Buat Surat (${workspace.tingkatan})`
                    : `Buat Surat (${workspace.tingkatan} Terkunci)`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/surat-keluar')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] whitespace-nowrap cursor-pointer"
            >
              <Send size={13} />
              <span className="tabular-nums">Surat Keluar ({lettersOut.length})</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/surat-masuk')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] whitespace-nowrap cursor-pointer"
            >
              <Inbox size={13} />
              <span className="tabular-nums">Surat Masuk ({lettersInCount})</span>
            </button>
          </div>
        </div>

        {/* Standar Administrasi PP IPNU / IPPNU */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Format Penomoran Surat Baku ({workspace.banom})
            </p>
            <p className="text-xs font-mono font-bold text-[var(--text-main)] break-all">
              {pedoman.letterFormatFormula}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Kode Indeks Organisasi {workspace.banom}: <strong className="font-mono text-[var(--text-main)]">{pedoman.kodeOrganisasi}</strong>
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Standar Ukuran Kertas Administrasi ({workspace.banom})
            </p>
            <p className="text-xs font-semibold text-[var(--text-main)] leading-relaxed">
              {pedoman.paperRuleSummary}
            </p>
          </div>
        </div>

        {/* Klasifikasi Surat Resmi (A, B, C) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {OFFICIAL_LETTER_CLASSIFICATIONS.map((cls) => (
            <div
              key={cls.code}
              className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1"
            >
              <p className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                {cls.label}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {cls.description}
              </p>
            </div>
          ))}
        </div>

        <div className="text-[11px] text-[var(--text-muted)] pt-1">
          <span className="font-bold text-[var(--text-main)]">Kode Indeks Khusus ({workspace.banom}): </span>
          {pedoman.specialLetterCodes.map((c) => c.code).join(' · ')}
        </div>
      </div>

      {/* Buku Agenda Surat Keluar Ruang Kerja */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
              <BookOpen size={17} className="text-emerald-500" />
              <span>Buku Agenda Surat Keluar Pimpinan</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Terintegrasi otomatis dengan lampiran Bab IV Kompilasi LPJ Akhir Masa Khidmat.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={searchLetter}
              onChange={(e) => setSearchLetter(e.target.value)}
              placeholder="Cari nomor surat, perihal, atau tujuan..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-main)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-3">Tanggal</th>
                <th className="py-2.5 px-3">Nomor Surat</th>
                <th className="py-2.5 px-3">Perihal</th>
                <th className="py-2.5 px-3">Tujuan</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {filteredLettersOut.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                    Belum ada surat keluar yang tercatat untuk ruang kerja ini.
                  </td>
                </tr>
              ) : (
                filteredLettersOut.map((l) => (
                  <tr key={l.id} className="hover:bg-[var(--bg-app)]/60 transition-colors">
                    <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                      {toReadableDateString(l.tanggal)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[var(--text-main)] whitespace-nowrap">
                      {safeRenderText(l.nomorSurat)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-main)]">
                      {safeRenderText(l.perihal)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)]">
                      {safeRenderText(l.tujuan, '-')}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      {safeRenderText(l.status, 'Tercatat')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ringkasan Administrasi Rapat & Notulensi */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
              <Calendar size={17} className="text-sky-500" />
              <span>Agenda Rapat &amp; Ketetapan Administrasi Terbaru</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {agendas.length} agenda kegiatan · {policies.length} ketetapan rapat tercatat pada ruang kerja ini.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/agenda')}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold cursor-pointer"
          >
            Buka Modul Agenda
          </button>
        </div>

        {recentAgendas.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-3">
            Belum ada agenda kegiatan atau rapat yang tertaut ke ruang kerja ini.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-main)] rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)]">
            {recentAgendas.map((ag) => (
              <div
                key={ag.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[var(--text-main)] truncate">{safeRenderText(ag.title)}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Pelaksana: {safeRenderText(ag.unit_bidang, 'Pengurus Harian')}
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                  {toReadableDateString(ag.date)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default WorkspaceSecretariat;
