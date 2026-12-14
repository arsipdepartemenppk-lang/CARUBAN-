import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  FileSpreadsheet,
  FolderInput,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import type { ActivityTor, TorRabItem, TorRundownItem } from '../types/workspace';
import {
  TOR_LIMITS,
  TOR_TEMPLATES,
  computeTorRabTotal,
  createEmptyTor,
  formatRupiahTor,
  hasTorContent,
} from '../utils/torTemplates';

export interface ImportableProgramTorOption {
  id: string;
  nama_program: string;
  unit_bidang?: string;
  target_output?: string;
  estimasi_biaya?: number;
  tor: ActivityTor;
}

interface TorBuilderSectionProps {
  value: ActivityTor;
  onChange: (next: ActivityTor) => void;
  defaultExpanded?: boolean;
  accent?: 'emerald' | 'orange';
  onApplyRabTotal?: (total: number) => void;
  onTujuanMirrorChange?: (tujuan: string) => void;
  importablePrograms?: ImportableProgramTorOption[];
  onImportProgramTor?: (program: ImportableProgramTorOption) => void;
  onPreviewDraft?: () => void;
}

export const TorBuilderSection: React.FC<TorBuilderSectionProps> = ({
  value,
  onChange,
  defaultExpanded = false,
  accent = 'emerald',
  onApplyRabTotal,
  onTujuanMirrorChange,
  importablePrograms = [],
  onImportProgramTor,
  onPreviewDraft,
}) => {
  const [expanded, setExpanded] = useState<boolean>(
    defaultExpanded || hasTorContent(value)
  );
  const [selectedImportId, setSelectedImportId] = useState<string>('');

  const filled = useMemo(() => hasTorContent(value), [value]);
  const rundownCount = value.susunan_acara?.length || 0;
  const rabItems = value.rincian_anggaran || [];
  const rabTotal = useMemo(() => computeTorRabTotal(value), [value]);

  const accentText =
    accent === 'orange'
      ? 'text-orange-600 dark:text-orange-400'
      : 'text-emerald-600 dark:text-emerald-400';
  const accentBtn =
    accent === 'orange'
      ? 'bg-orange-600/10 hover:bg-orange-600/20 text-orange-600 dark:text-orange-400 border-orange-500/30'
      : 'bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';

  const applyTemplate = (templateId: string) => {
    const found = TOR_TEMPLATES.find((t) => t.id === templateId);
    if (!found) return;
    const cloned: ActivityTor = {
      ...found.tor,
      susunan_acara: found.tor.susunan_acara.map((row) => ({ ...row })),
      rincian_anggaran: (found.tor.rincian_anggaran || []).map((row) => ({ ...row })),
    };
    onChange(cloned);
    if (onTujuanMirrorChange) {
      onTujuanMirrorChange(cloned.tujuan);
    }
    setExpanded(true);
  };

  const handleReset = () => {
    const empty = createEmptyTor();
    onChange(empty);
    if (onTujuanMirrorChange) {
      onTujuanMirrorChange('');
    }
  };

  const handleImportProgram = () => {
    if (!selectedImportId) return;
    const found = importablePrograms.find((p) => p.id === selectedImportId);
    if (!found) return;
    const cloned: ActivityTor = {
      ...found.tor,
      susunan_acara: (found.tor.susunan_acara || []).map((row) => ({ ...row })),
      rincian_anggaran: (found.tor.rincian_anggaran || []).map((row) => ({ ...row })),
    };
    onChange(cloned);
    onImportProgramTor?.(found);
    setExpanded(true);
  };

  const addRundownRow = () => {
    if (rundownCount >= TOR_LIMITS.susunan_max_items) return;
    const current = value.susunan_acara || [];
    const next: TorRundownItem[] = [
      ...current,
      { waktu: '08.00 - 09.00', agenda: '', pengisi: '' },
    ];
    onChange({ ...value, susunan_acara: next });
  };

  const updateRundownRow = (idx: number, patch: Partial<TorRundownItem>) => {
    const current = value.susunan_acara || [];
    const next = current.map((row, i) => (i === idx ? { ...row, ...patch } : row));
    onChange({ ...value, susunan_acara: next });
  };

  const removeRundownRow = (idx: number) => {
    const current = value.susunan_acara || [];
    onChange({ ...value, susunan_acara: current.filter((_, i) => i !== idx) });
  };

  const addRabRow = () => {
    if (rabItems.length >= TOR_LIMITS.rab_max_items) return;
    const next: TorRabItem[] = [
      ...rabItems,
      { uraian: '', volume: '1 paket', nominal: 0 },
    ];
    onChange({ ...value, rincian_anggaran: next });
  };

  const updateRabRow = (idx: number, patch: Partial<TorRabItem>) => {
    const next = rabItems.map((row, i) => (i === idx ? { ...row, ...patch } : row));
    onChange({ ...value, rincian_anggaran: next });
  };

  const removeRabRow = (idx: number) => {
    onChange({
      ...value,
      rincian_anggaran: rabItems.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-3">
      {/* Header Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2 text-left cursor-pointer group"
        >
          <FileSpreadsheet size={15} className={accentText} />
          <div>
            <p className="text-xs font-extrabold text-[var(--text-main)] flex items-center gap-1.5">
              <span>TOR &amp; Kerangka Kegiatan</span>
              <span
                className={cn(
                  'text-[10px] font-bold px-1.5 py-0.5 rounded border',
                  filled
                    ? accentBtn
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-main)]'
                )}
              >
                {filled ? 'Terisi' : 'Opsional'}
              </span>
            </p>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {filled
                ? `${rundownCount} sesi rundown${rabTotal > 0 ? ` · Total RAB ${formatRupiahTor(rabTotal)}` : ''}`
                : 'Latar belakang, tema, tujuan, sasaran, susunan acara & rincian anggaran'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5">
          {filled && onPreviewDraft && (
            <button
              type="button"
              onClick={onPreviewDraft}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer',
                accentBtn
              )}
            >
              <Eye size={12} />
              <span>Pratinjau / PDF</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-main)] cursor-pointer"
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>{expanded ? 'Tutup' : 'Susun TOR'}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pt-2.5 border-t border-[var(--border-main)] space-y-3">
          {/* Quick Template Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1">
                <Sparkles size={12} className={accentText} />
                Template Cepat Kerangka TOR:
              </span>
              {filled && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  <RotateCcw size={11} /> Kosongkan TOR
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TOR_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl.id)}
                  title={tpl.subtitle}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional: Import TOR from Workspace Program Kerja */}
          {importablePrograms.length > 0 && (
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-main)] shrink-0">
                <FolderInput size={13} className={accentText} />
                <span>Salin TOR dari Proker:</span>
              </div>
              <select
                value={selectedImportId}
                onChange={(e) => setSelectedImportId(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
              >
                <option value="">-- Pilih Program Kerja ber-TOR --</option>
                {importablePrograms.map((prog) => (
                  <option key={prog.id} value={prog.id}>
                    {prog.nama_program}
                    {prog.unit_bidang ? ` (${prog.unit_bidang})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedImportId}
                onClick={handleImportProgram}
                className={cn(
                  'px-3 py-1.5 rounded-lg border text-[11px] font-bold disabled:opacity-40 cursor-pointer shrink-0',
                  accentBtn
                )}
              >
                Terapkan
              </button>
            </div>
          )}

          {/* Core Narrative Fields */}
          <div>
            <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
              Tema Kegiatan
            </label>
            <input
              type="text"
              maxLength={TOR_LIMITS.tema}
              value={value.tema || ''}
              onChange={(e) => onChange({ ...value, tema: e.target.value })}
              placeholder='Contoh: "Membentuk Pelajar Aswaja yang Progresif dan Adaptif"'
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-main)]"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
              A. Latar Belakang / Dasar Pemikiran
            </label>
            <textarea
              rows={3}
              maxLength={TOR_LIMITS.latar_belakang}
              value={value.latar_belakang}
              onChange={(e) => onChange({ ...value, latar_belakang: e.target.value })}
              placeholder="Jelaskan urgensi dan landasan mengapa kegiatan atau program ini perlu dilaksanakan..."
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
              B. Tujuan Kegiatan
            </label>
            <textarea
              rows={3}
              maxLength={TOR_LIMITS.tujuan}
              value={value.tujuan}
              onChange={(e) => {
                const nextVal = e.target.value;
                onChange({ ...value, tujuan: nextVal });
                onTujuanMirrorChange?.(nextVal);
              }}
              placeholder="1. Tujuan pertama...&#10;2. Tujuan kedua..."
              className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                C. Sasaran &amp; Target Peserta
              </label>
              <textarea
                rows={2}
                maxLength={TOR_LIMITS.sasaran_peserta}
                value={value.sasaran_peserta}
                onChange={(e) => onChange({ ...value, sasaran_peserta: e.target.value })}
                placeholder="Misal: Pelajar SLTA & delegasi PK/PR (target 50 peserta)"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                D. Indikator Keberhasilan
              </label>
              <textarea
                rows={2}
                maxLength={TOR_LIMITS.indikator_keberhasilan}
                value={value.indikator_keberhasilan || ''}
                onChange={(e) =>
                  onChange({ ...value, indikator_keberhasilan: e.target.value })
                }
                placeholder="Misal: 85% peserta hadir penuh & terbentuk RTL kader"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                E. Metode Pelaksanaan
              </label>
              <textarea
                rows={2}
                maxLength={TOR_LIMITS.metode_pelaksanaan}
                value={value.metode_pelaksanaan || ''}
                onChange={(e) =>
                  onChange({ ...value, metode_pelaksanaan: e.target.value })
                }
                placeholder="Misal: Ceramah interaktif, FGD, praktik lapangan, & pembaiatan"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                F. Kepanitiaan / Pelaksana
              </label>
              <textarea
                rows={2}
                maxLength={TOR_LIMITS.panitia_pelaksana}
                value={value.panitia_pelaksana || ''}
                onChange={(e) =>
                  onChange({ ...value, panitia_pelaksana: e.target.value })
                }
                placeholder="Misal: SC Departemen Kaderisasi & OC Panitia Pelaksana"
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs text-[var(--text-main)]"
              />
            </div>
          </div>

          {/* Susunan Acara / Rundown Builder */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-[var(--text-main)]">
                G. Susunan Acara / Rundown ({rundownCount})
              </p>
              <button
                type="button"
                onClick={addRundownRow}
                disabled={rundownCount >= TOR_LIMITS.susunan_max_items}
                className={cn(
                  'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-40',
                  accentBtn
                )}
              >
                <Plus size={12} /> Tambah Sesi
              </button>
            </div>

            {rundownCount === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Belum ada sesi susunan acara. Klik &ldquo;Tambah Sesi&rdquo; atau pilih template di atas.
              </p>
            ) : (
              <div className="space-y-1.5">
                {value.susunan_acara.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center"
                  >
                    <input
                      type="text"
                      maxLength={TOR_LIMITS.susunan_waktu}
                      value={row.waktu}
                      onChange={(e) => updateRundownRow(idx, { waktu: e.target.value })}
                      placeholder="08.00 - 09.00"
                      className="sm:col-span-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--text-main)]"
                    />
                    <input
                      type="text"
                      maxLength={TOR_LIMITS.susunan_agenda}
                      value={row.agenda}
                      onChange={(e) => updateRundownRow(idx, { agenda: e.target.value })}
                      placeholder="Nama agenda / materi sesi"
                      className="sm:col-span-5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                    />
                    <input
                      type="text"
                      maxLength={TOR_LIMITS.susunan_pengisi}
                      value={row.pengisi || ''}
                      onChange={(e) => updateRundownRow(idx, { pengisi: e.target.value })}
                      placeholder="Pengisi / PIC"
                      className="sm:col-span-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                    />
                    <button
                      type="button"
                      onClick={() => removeRundownRow(idx)}
                      className="sm:col-span-1 inline-flex items-center justify-center p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      title="Hapus sesi"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Rincian Anggaran Biaya (RAB) Builder */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-[var(--text-main)] tabular-nums">
                H. Rincian Anggaran (RAB){rabItems.length > 0 ? ` — Total: ${formatRupiahTor(rabTotal)}` : ''}
              </p>
              <div className="flex items-center gap-1.5">
                {onApplyRabTotal && rabTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => onApplyRabTotal(rabTotal)}
                    className="px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10.5px] font-bold cursor-pointer"
                  >
                    Pakai sbg Estimasi Biaya
                  </button>
                )}
                <button
                  type="button"
                  onClick={addRabRow}
                  disabled={rabItems.length >= TOR_LIMITS.rab_max_items}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-40',
                    accentBtn
                  )}
                >
                  <Plus size={12} /> Tambah Item
                </button>
              </div>
            </div>

            {rabItems.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Belum ada rincian anggaran. Opsional untuk menyusun estimasi kebutuhan dana kegiatan.
              </p>
            ) : (
              <div className="space-y-1.5">
                {rabItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center"
                  >
                    <input
                      type="text"
                      maxLength={TOR_LIMITS.rab_uraian}
                      value={row.uraian}
                      onChange={(e) => updateRabRow(idx, { uraian: e.target.value })}
                      placeholder="Uraian kebutuhan (mis. Konsumsi)"
                      className="sm:col-span-5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                    />
                    <input
                      type="text"
                      maxLength={TOR_LIMITS.rab_volume}
                      value={row.volume || ''}
                      onChange={(e) => updateRabRow(idx, { volume: e.target.value })}
                      placeholder="Volume (mis. 50 pax)"
                      className="sm:col-span-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={row.nominal || ''}
                      onChange={(e) =>
                        updateRabRow(idx, {
                          nominal: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      placeholder="Nominal (Rp)"
                      className="sm:col-span-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-right text-[var(--text-main)]"
                    />
                    <button
                      type="button"
                      onClick={() => removeRabRow(idx)}
                      className="sm:col-span-1 inline-flex items-center justify-center p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      title="Hapus item anggaran"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
