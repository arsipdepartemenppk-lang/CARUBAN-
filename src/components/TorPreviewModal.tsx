import React, { useState } from 'react';
import { Copy, Download, FileSpreadsheet, X } from 'lucide-react';
import type { ActivityTor } from '../types/workspace';
import {
  computeTorRabByCategory,
  formatRupiahTor,
  formatTorPlainText,
  normalizeRundownItems,
} from '../utils/torTemplates';
import { downloadActivityTorPdf } from '../utils/letterPdfExport';
import { copyToClipboard } from '../utils/clipboardUtils';
import { useToast } from './Toast';

export interface TorPreviewTarget {
  title: string;
  categoryLabel?: string;
  organizer?: string;
  unitBidang?: string;
  tanggalLabel?: string;
  waktuLabel?: string;
  tempat?: string;
  pjName?: string;
  estimasiBiaya?: number;
  tor: ActivityTor;
}

interface TorPreviewModalProps {
  target: TorPreviewTarget | null;
  onClose: () => void;
}

export const TorPreviewModal: React.FC<TorPreviewModalProps> = ({ target, onClose }) => {
  const { showToast } = useToast();
  const [exporting, setExporting] = useState(false);

  if (!target) return null;

  const { tor } = target;
  const rundown = normalizeRundownItems(tor.susunan_acara);
  const { groups: rabGroups, grandTotal: rabTotal } = computeTorRabByCategory(tor);
  const hasAnyRab = rabGroups.some((g) => g.items.length > 0);

  const handleCopySummary = async () => {
    const text = formatTorPlainText(target, tor);
    const ok = await copyToClipboard(text);
    if (ok) {
      showToast('Ringkasan TOR disalin ke clipboard (siap tempel ke WhatsApp)', 'success');
    } else {
      showToast('Gagal menyalin teks TOR', 'error');
    }
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      const filename = await downloadActivityTorPdf(target);
      showToast(`Dokumen TOR diunduh (${filename})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengekspor PDF TOR', 'error');
    } finally {
      setExporting(false);
    }
  };

  const textSections: Array<{ label: string; value?: string }> = [
    { label: 'Latar Belakang / Dasar Pemikiran', value: tor.latar_belakang },
    { label: 'Tujuan Kegiatan', value: tor.tujuan },
    { label: 'Sasaran Peserta', value: tor.sasaran_peserta },
    { label: 'Metode Pelaksanaan', value: tor.metode_pelaksanaan },
    { label: 'Indikator Keberhasilan', value: tor.indikator_keberhasilan },
    { label: 'Kepanitiaan / Pelaksana', value: tor.panitia_pelaksana },
  ].filter((item) => Boolean(item.value && item.value.trim()));

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-[var(--border-main)]">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
              <FileSpreadsheet size={14} />
              <span>KERANGKA ACUAN KERJA (TOR)</span>
            </div>
            <h3 className="text-base sm:text-lg font-black text-[var(--text-main)] leading-snug">
              {target.title}
            </h3>
            {tor.tema && (
              <p className="text-xs italic text-[var(--text-muted)]">&ldquo;{tor.tema}&rdquo;</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Document Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {/* Meta Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3">
            {target.organizer && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Penyelenggara</span>
                <span className="font-bold text-[var(--text-main)]">{target.organizer}</span>
              </div>
            )}
            {target.unitBidang && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Unit / Bidang</span>
                <span className="font-bold text-[var(--text-main)]">{target.unitBidang}</span>
              </div>
            )}
            {target.tanggalLabel && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Tanggal</span>
                <span className="font-bold text-[var(--text-main)]">{target.tanggalLabel}</span>
              </div>
            )}
            {target.waktuLabel && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Waktu</span>
                <span className="font-bold text-[var(--text-main)] tabular-nums">{target.waktuLabel}</span>
              </div>
            )}
            {target.tempat && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Tempat / Venue</span>
                <span className="font-bold text-[var(--text-main)]">{target.tempat}</span>
              </div>
            )}
            {target.pjName && (
              <div>
                <span className="text-[10.5px] text-[var(--text-muted)] block">Penanggung Jawab</span>
                <span className="font-bold text-[var(--text-main)]">{target.pjName}</span>
              </div>
            )}
          </div>

          {/* Narrative Sections */}
          <div className="space-y-3">
            {textSections.map((sec, idx) => (
              <div key={sec.label} className="space-y-1">
                <h4 className="text-xs font-extrabold text-[var(--text-main)]">
                  {String.fromCharCode(65 + idx)}. {sec.label}
                </h4>
                <p className="text-xs text-[var(--text-muted)] whitespace-pre-line leading-relaxed">
                  {sec.value}
                </p>
              </div>
            ))}
          </div>

          {/* Rundown Table */}
          {rundown.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="text-xs font-extrabold text-[var(--text-main)]">
                Susunan Acara (Rundown)
              </h4>
              <div className="rounded-xl border border-[var(--border-main)] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[11px] font-bold text-[var(--text-muted)]">
                      <th className="py-2 px-3 w-10 text-center">No</th>
                      <th className="py-2 px-3 w-32">Waktu</th>
                      <th className="py-2 px-3">Agenda / Sesi</th>
                      <th className="py-2 px-3 w-44">Pengisi / PIC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rundown.map((row, idx) => (
                      <tr
                        key={idx}
                        className="border-b last:border-b-0 border-[var(--border-main)]"
                      >
                        <td className="py-2 px-3 text-center tabular-nums text-[var(--text-muted)]">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums font-semibold text-[var(--text-main)]">
                          {row.waktu}
                        </td>
                        <td className="py-2 px-3 font-semibold text-[var(--text-main)]">
                          {row.agenda}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-muted)]">
                          {row.pengisi || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* RAB Table (3 Bagian) */}
          {hasAnyRab && (
            <div className="space-y-1.5">
              <h4 className="text-xs font-extrabold text-[var(--text-main)]">
                Rencana Anggaran Biaya (RAB — 3 Bagian)
              </h4>
              <div className="rounded-xl border border-[var(--border-main)] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[11px] font-bold text-[var(--text-muted)]">
                      <th className="py-2 px-3 w-14 text-center">No</th>
                      <th className="py-2 px-3">Uraian Kebutuhan</th>
                      <th className="py-2 px-3 w-36">Volume</th>
                      <th className="py-2 px-3 w-36 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rabGroups.map((group) => (
                      <React.Fragment key={group.category}>
                        <tr className="bg-[var(--bg-app)]/75 border-b border-[var(--border-main)] font-extrabold text-[var(--text-main)]">
                          <td className="py-2 px-3 text-center tabular-nums">{group.number}</td>
                          <td colSpan={3} className="py-2 px-3 uppercase tracking-wide text-[11px]">
                            {group.shortLabel}
                          </td>
                        </tr>
                        {group.items.length === 0 ? (
                          <tr className="border-b border-[var(--border-main)] text-[var(--text-muted)]">
                            <td className="py-2 px-3 text-center">-</td>
                            <td colSpan={2} className="py-2 px-3 italic">
                              Belum ada rincian kebutuhan
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {formatRupiahTor(0)}
                            </td>
                          </tr>
                        ) : (
                          group.items.map((row, idx) => (
                            <tr
                              key={`${group.category}-${idx}`}
                              className="border-b border-[var(--border-main)]"
                            >
                              <td className="py-2 px-3 text-center tabular-nums text-[var(--text-muted)]">
                                {group.number}.{idx + 1}
                              </td>
                              <td className="py-2 px-3 font-semibold text-[var(--text-main)]">
                                {row.uraian}
                              </td>
                              <td className="py-2 px-3 text-[var(--text-muted)]">
                                {row.volume || '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[var(--text-main)]">
                                {formatRupiahTor(row.nominal)}
                              </td>
                            </tr>
                          ))
                        )}
                        <tr className="bg-[var(--bg-app)]/40 border-b border-[var(--border-main)] font-bold text-[var(--text-main)]">
                          <td colSpan={3} className="py-1.5 px-3 text-right text-[11px] text-[var(--text-muted)]">
                            Subtotal {group.shortLabel}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                            {formatRupiahTor(group.subtotal)}
                          </td>
                        </tr>
                      </React.Fragment>
                    ))}
                    <tr className="bg-[var(--bg-app)] font-extrabold text-[var(--text-main)]">
                      <td colSpan={3} className="py-2 px-3 text-right">
                        Total Estimasi Keseluruhan RAB
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatRupiahTor(rabTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 p-4 border-t border-[var(--border-main)]">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-bold text-[var(--text-main)] cursor-pointer"
          >
            <Copy size={14} />
            <span>Salin Teks TOR</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Download size={14} />
            <span>{exporting ? 'Menyiapkan PDF...' : 'Unduh PDF TOR'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
