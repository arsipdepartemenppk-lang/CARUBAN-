import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eye,
  FileSpreadsheet,
  FolderInput,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { authFetch } from '../utils/authFetch';
import { useToast } from './Toast';
import type { ActivityTor, TorRabCategory, TorRabItem, TorRundownItem } from '../types/workspace';
import {
  TOR_LIMITS,
  TOR_RAB_CATEGORIES,
  TOR_TEMPLATES,
  computeTorRabByCategory,
  computeTorRabTotal,
  createEmptyTor,
  formatRupiahTor,
  hasTorContent,
  inferRabCategory,
  normalizeAiTorDraft,
} from '../utils/torTemplates';

export interface ImportableProgramTorOption {
  id: string;
  nama_program: string;
  unit_bidang?: string;
  target_output?: string;
  estimasi_biaya?: number;
  tor: ActivityTor;
}

export interface TorAiContext {
  namaKegiatan: string;
  kategori?: string;
  penyelenggara?: string;
  unitBidang?: string;
  tingkat?: string;
  banom?: string;
  tanggal?: string;
  waktu?: string;
  lokasi?: string;
  targetPeserta?: string;
  deskripsi?: string;
  estimasiBiaya?: number;
  rundownDraft?: Array<{ waktu?: string; agenda?: string; pengisi?: string }>;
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
  aiContext?: TorAiContext;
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
  aiContext,
}) => {
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState<boolean>(
    defaultExpanded || hasTorContent(value)
  );
  const [selectedImportId, setSelectedImportId] = useState<string>('');
  const [showAiPanel, setShowAiPanel] = useState<boolean>(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState<boolean>(false);
  const [aiError, setAiError] = useState<{ code?: string; message: string } | null>(null);
  const [aiParticipants, setAiParticipants] = useState<string>('50');
  const [aiDurationDays, setAiDurationDays] = useState<string>('1');
  const [aiNotes, setAiNotes] = useState<string>('');

  const filled = useMemo(() => hasTorContent(value), [value]);
  const rundownCount = value.susunan_acara?.length || 0;
  const rabItems = value.rincian_anggaran || [];
  const rabTotal = useMemo(() => computeTorRabTotal(value), [value]);
  const rabBreakdown = useMemo(() => computeTorRabByCategory(value), [value]);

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

  const handleGenerateAiTor = async () => {
    const cleanTitle = (aiContext?.namaKegiatan || '').trim();
    if (!cleanTitle) {
      const msg = 'Isi terlebih dahulu Nama Kegiatan / Program Kerja di atas sebelum menyusun TOR otomatis dengan AI.';
      setAiError({ message: msg });
      showToast(msg, 'error');
      return;
    }

    setExpanded(true);
    setShowAiPanel(true);
    setAiError(null);
    setIsGeneratingAi(true);

    try {
      const res = await authFetch('/api/gemini/generate-tor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          namaKegiatan: cleanTitle,
          kategori: aiContext?.kategori || '',
          penyelenggara: aiContext?.penyelenggara || '',
          unitBidang: aiContext?.unitBidang || '',
          tingkat: aiContext?.tingkat || '',
          banom: aiContext?.banom || '',
          tanggal: aiContext?.tanggal || '',
          waktu: aiContext?.waktu || '',
          lokasi: aiContext?.lokasi || '',
          targetPeserta: aiContext?.targetPeserta || '',
          deskripsi: aiContext?.deskripsi || '',
          estimasiAnggaran: aiContext?.estimasiBiaya || 0,
          estimasiPeserta: Math.max(0, Number(aiParticipants) || 0),
          durasiHari: Math.min(14, Math.max(1, Number(aiDurationDays) || 1)),
          catatanKhusus: aiNotes.trim(),
          rundownDraft:
            aiContext?.rundownDraft && aiContext.rundownDraft.length > 0
              ? aiContext.rundownDraft
              : value.susunan_acara?.length > 0
              ? value.susunan_acara
              : undefined,
        }),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        const errMsg =
          payload?.message ||
          payload?.error ||
          `Server mengembalikan status ${res.status}.`;
        setAiError({ code: payload?.error, message: errMsg });
        showToast(errMsg, 'error');
        return;
      }

      const normalized = normalizeAiTorDraft(payload?.tor ?? payload);
      if (!normalized) {
        const msg = 'Hasil penyusunan TOR dari AI kosong atau tidak valid. Silakan coba lagi.';
        setAiError({ code: 'INVALID_AI_TOR_OUTPUT', message: msg });
        showToast(msg, 'error');
        return;
      }

      onChange(normalized);
      if (onTujuanMirrorChange && normalized.tujuan) {
        onTujuanMirrorChange(normalized.tujuan);
      }

      const generatedTotal = computeTorRabTotal(normalized);
      showToast(
        `TOR otomatis selesai disusun (${normalized.susunan_acara.length} sesi${
          generatedTotal > 0 ? ` · RAB ${formatRupiahTor(generatedTotal)}` : ''
        }). Silakan tinjau & sesuaikan.`,
        'success'
      );
      setAiError(null);
    } catch (err: any) {
      const msg =
        err?.message ||
        'Gagal terhubung ke layanan penyusun TOR otomatis. Periksa koneksi internet Anda lalu coba lagi.';
      setAiError({ message: msg });
      showToast(msg, 'error');
    } finally {
      setIsGeneratingAi(false);
    }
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

  const addRabRow = (kategori: TorRabCategory = 'Kesekretariatan') => {
    if (rabItems.length >= TOR_LIMITS.rab_max_items) return;
    const next: TorRabItem[] = [
      ...rabItems,
      { kategori, uraian: '', volume: '1 paket', nominal: 0 },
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
                : 'Latar belakang, tema, tujuan, sasaran, susunan acara & rincian anggaran 3 bagian'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setShowAiPanel(true);
            }}
            disabled={isGeneratingAi}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-60',
              accent === 'orange'
                ? 'bg-orange-600 hover:bg-orange-500 text-white border-orange-600'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600'
            )}
          >
            {isGeneratingAi ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Wand2 size={12} />
            )}
            <span>{isGeneratingAi ? 'Menyusun...' : 'Buat AI'}</span>
          </button>
          {filled && onPreviewDraft && (
            <button
              type="button"
              onClick={onPreviewDraft}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap',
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
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-main)] cursor-pointer whitespace-nowrap"
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>{expanded ? 'Tutup' : 'Susun TOR'}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pt-2.5 border-t border-[var(--border-main)] space-y-3">
          {/* AI TOR Generator Panel */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowAiPanel((prev) => !prev)}
                className="flex items-center gap-1.5 text-left cursor-pointer"
              >
                <Wand2 size={14} className={accentText} />
                <div>
                  <p className="text-[11.5px] font-extrabold text-[var(--text-main)]">
                    Generator TOR Otomatis (AI)
                  </p>
                  <p className="text-[10.5px] text-[var(--text-muted)]">
                    Susun narasi A–F, susunan acara, dan RAB 3 bagian otomatis dari data kegiatan.
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setShowAiPanel((prev) => !prev)}
                className="text-[10.5px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer whitespace-nowrap"
              >
                {showAiPanel ? 'Sembunyikan Opsi' : 'Atur & Buat'}
              </button>
            </div>

            {showAiPanel && (
              <div className="pt-2 border-t border-[var(--border-main)] space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-3">
                    <label className="text-[10.5px] font-semibold text-[var(--text-muted)] block mb-1">
                      Est. Peserta
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      value={aiParticipants}
                      onChange={(e) => setAiParticipants(e.target.value)}
                      placeholder="50"
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--text-main)]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[10.5px] font-semibold text-[var(--text-muted)] block mb-1">
                      Durasi (Hari)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={aiDurationDays}
                      onChange={(e) => setAiDurationDays(e.target.value)}
                      placeholder="1"
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--text-main)]"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="text-[10.5px] font-semibold text-[var(--text-muted)] block mb-1">
                      Catatan / Fokus Khusus Panitia (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={aiNotes}
                      onChange={(e) => setAiNotes(e.target.value)}
                      placeholder="Misal: Sertakan sesi FGD, pembaiatan malam, & snack 2x"
                      className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                    />
                  </div>
                </div>

                {aiError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 flex items-start justify-between gap-2 text-[11px] text-rose-700 dark:text-rose-300">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-500" />
                      <div className="space-y-0.5">
                        <p className="font-bold">Gagal menyusun TOR otomatis</p>
                        <p className="leading-snug">{aiError.message}</p>
                        {aiError.code === 'MISSING_GEMINI_API_KEY' && (
                          <p className="text-[10.5px] opacity-90">
                            Kunci layanan AI belum aktif di server. Anda tetap dapat memakai Template Cepat atau mengisi manual di bawah.
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAiError(null)}
                      className="p-0.5 hover:opacity-70 cursor-pointer shrink-0"
                      aria-label="Tutup pesan kesalahan"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10.5px] text-[var(--text-muted)]">
                    {filled
                      ? 'Menyusun ulang akan mengganti isi TOR saat ini dengan draf baru.'
                      : `Sumber judul: ${aiContext?.namaKegiatan?.trim() || 'Belum diisi (isi Nama Kegiatan/Program dulu)'}`}
                  </p>
                  <button
                    type="button"
                    disabled={isGeneratingAi}
                    onClick={handleGenerateAiTor}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-bold text-white cursor-pointer disabled:opacity-60 transition-all whitespace-nowrap',
                      accent === 'orange'
                        ? 'bg-orange-600 hover:bg-orange-500'
                        : 'bg-emerald-600 hover:bg-emerald-500'
                    )}
                  >
                    {isGeneratingAi ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Menyusun TOR AI...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 size={13} />
                        <span>{filled ? 'Susun Ulang TOR (AI)' : 'Buat TOR Otomatis (AI)'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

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
                  'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-40 whitespace-nowrap',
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

          {/* Rincian Anggaran Biaya (RAB) 3 Bagian */}
          <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold text-[var(--text-main)] tabular-nums">
                  H. Rincian Anggaran Biaya (RAB — 3 Bagian)
                  {rabItems.length > 0 ? ` · Total: ${formatRupiahTor(rabTotal)}` : ''}
                </p>
                <p className="text-[10.5px] text-[var(--text-muted)]">
                  Tersusun dalam 1. Kesekretariatan, 2. Konsumsi, dan 3. Yang Lainnya ({rabItems.length}/{TOR_LIMITS.rab_max_items} item).
                </p>
              </div>
              {onApplyRabTotal && rabTotal > 0 && (
                <button
                  type="button"
                  onClick={() => onApplyRabTotal(rabTotal)}
                  className="px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Pakai sbg Estimasi Biaya
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {TOR_RAB_CATEGORIES.map((cat) => {
                const indexedRows = rabItems
                  .map((row, idx) => ({
                    row,
                    idx,
                    resolvedCategory: inferRabCategory(row.uraian, row.kategori),
                  }))
                  .filter((entry) => entry.resolvedCategory === cat.key);
                const groupSubtotal =
                  rabBreakdown.groups.find((g) => g.category === cat.key)?.subtotal || 0;

                return (
                  <div
                    key={cat.key}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-2.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-[var(--text-main)]">
                          {cat.label}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-muted)]">
                          {cat.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono font-bold tabular-nums text-[var(--text-main)]">
                          {formatRupiahTor(groupSubtotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => addRabRow(cat.key)}
                          disabled={rabItems.length >= TOR_LIMITS.rab_max_items}
                          className={cn(
                            'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-40 whitespace-nowrap',
                            accentBtn
                          )}
                        >
                          <Plus size={12} /> Tambah
                        </button>
                      </div>
                    </div>

                    {indexedRows.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-muted)] italic">
                        Belum ada item pada bagian {cat.shortLabel}. Klik &ldquo;+ Tambah&rdquo; bila dibutuhkan.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {indexedRows.map(({ row, idx, resolvedCategory }) => (
                          <div
                            key={idx}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center"
                          >
                            <select
                              value={resolvedCategory}
                              onChange={(e) =>
                                updateRabRow(idx, {
                                  kategori: e.target.value as TorRabCategory,
                                })
                              }
                              aria-label="Bagian RAB"
                              className="sm:col-span-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-main)]"
                            >
                              {TOR_RAB_CATEGORIES.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              maxLength={TOR_LIMITS.rab_uraian}
                              value={row.uraian}
                              onChange={(e) => updateRabRow(idx, { uraian: e.target.value })}
                              placeholder={cat.placeholder}
                              className="sm:col-span-4 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
                            />
                            <input
                              type="text"
                              maxLength={TOR_LIMITS.rab_volume}
                              value={row.volume || ''}
                              onChange={(e) => updateRabRow(idx, { volume: e.target.value })}
                              placeholder="Volume (mis. 50 pax)"
                              className="sm:col-span-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-main)]"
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
                              className="sm:col-span-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-right text-[var(--text-main)]"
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
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)] text-[11px]">
              <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)] tabular-nums">
                {rabBreakdown.groups.map((g, gIdx) => (
                  <React.Fragment key={g.category}>
                    {gIdx > 0 && <span aria-hidden="true">·</span>}
                    <span>
                      {g.shortLabel}:{' '}
                      <strong className="text-[var(--text-main)]">{formatRupiahTor(g.subtotal)}</strong>
                    </span>
                  </React.Fragment>
                ))}
              </div>
              <span className="font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                Total RAB: {formatRupiahTor(rabTotal)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
