import React, { useEffect, useMemo, useState } from 'react';
import {
  DESA_PER_KECAMATAN,
  KECAMATAN_CIREBON,
  SEKOLAH_PER_KECAMATAN,
  SchoolEntry,
  getFilteredSekolahList,
} from '../data/cirebonWilayahData';
import {
  BANOM_OPTIONS,
  BanomType,
  TINGKATAN_OPTIONS,
  TingkatanPimpinan,
  formatAsalPimpinan,
} from '../utils/userOrigin';
import { cn } from '../lib/utils';

const MANUAL_OPTION_VALUE = '__MANUAL__';

interface UserOriginSelectorProps {
  variant?: 'login' | 'profile';
  banom: BanomType;
  onBanomChange: (banom: BanomType) => void;
  tingkatan: TingkatanPimpinan;
  onTingkatanChange: (tingkatan: TingkatanPimpinan) => void;
  kecamatan: string;
  onKecamatanChange: (kecamatan: string) => void;
  detail: string;
  onDetailChange: (detail: string) => void;
}

export const UserOriginSelector: React.FC<UserOriginSelectorProps> = ({
  variant = 'login',
  banom,
  onBanomChange,
  tingkatan,
  onTingkatanChange,
  kecamatan,
  onKecamatanChange,
  detail,
  onDetailChange,
}) => {
  const isLogin = variant === 'login';

  const [jenjangFilter, setJenjangFilter] = useState<'ALL' | 'SLTP' | 'SLTA'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Negeri' | 'Swasta'>('ALL');
  const [manualMode, setManualMode] = useState(false);

  const effectiveKec = kecamatan === 'SEMUA' ? '' : kecamatan;

  const availableVillages = useMemo(() => {
    if (effectiveKec && DESA_PER_KECAMATAN[effectiveKec]) {
      return DESA_PER_KECAMATAN[effectiveKec].map((desa) => ({
        desa,
        kecamatan: effectiveKec,
      }));
    }
    return KECAMATAN_CIREBON.flatMap((kec) =>
      (DESA_PER_KECAMATAN[kec] || []).map((desa) => ({
        desa,
        kecamatan: kec,
      }))
    );
  }, [effectiveKec]);

  const filteredSchools = useMemo(() => {
    return getFilteredSekolahList(
      effectiveKec || 'SEMUA',
      jenjangFilter,
      statusFilter
    );
  }, [effectiveKec, jenjangFilter, statusFilter]);

  const groupedSchools = useMemo(() => {
    const groups: {
      label: string;
      items: SchoolEntry[];
    }[] = [
      { label: 'SLTP Negeri (SMPN / MTsN)', items: [] },
      { label: 'SLTP Swasta (SMP / MTs / Pesantren)', items: [] },
      { label: 'SLTA Negeri (SMAN / SMKN / MAN)', items: [] },
      { label: 'SLTA Swasta (SMA / SMK / MA / Pesantren)', items: [] },
    ];

    filteredSchools.forEach((school) => {
      if (school.jenjang === 'SLTP' && school.status === 'Negeri') {
        groups[0].items.push(school);
      } else if (school.jenjang === 'SLTP' && school.status === 'Swasta') {
        groups[1].items.push(school);
      } else if (school.jenjang === 'SLTA' && school.status === 'Negeri') {
        groups[2].items.push(school);
      } else {
        groups[3].items.push(school);
      }
    });

    return groups.filter((g) => g.items.length > 0);
  }, [filteredSchools]);

  // Determine whether current detail matches a known list item
  const matchesKnownVillage = useMemo(() => {
    if (!detail) return false;
    return availableVillages.some(
      (v) => v.desa.toLowerCase() === detail.trim().toLowerCase()
    );
  }, [detail, availableVillages]);

  const matchesKnownSchool = useMemo(() => {
    if (!detail) return false;
    const pool = effectiveKec && SEKOLAH_PER_KECAMATAN[effectiveKec]
      ? SEKOLAH_PER_KECAMATAN[effectiveKec]
      : Object.values(SEKOLAH_PER_KECAMATAN).flat();
    return pool.some((s) => s.nama.toLowerCase() === detail.trim().toLowerCase());
  }, [detail, effectiveKec]);

  useEffect(() => {
    if (tingkatan === 'PR') {
      if (detail && !matchesKnownVillage) {
        setManualMode(true);
      } else if (!detail) {
        setManualMode(false);
      }
    } else if (tingkatan === 'PK') {
      if (detail && !matchesKnownSchool) {
        setManualMode(true);
      } else if (!detail) {
        setManualMode(false);
      }
    } else {
      setManualMode(false);
    }
  }, [tingkatan, detail, matchesKnownVillage, matchesKnownSchool]);

  const containerClass = isLogin
    ? 'p-3.5 rounded-xl bg-white/65 dark:bg-zinc-950/50 border border-white/60 dark:border-zinc-700/60 space-y-3 shadow-sm shadow-slate-900/5'
    : 'pt-2 border-t border-[var(--border-main)] space-y-4';

  const labelClass = isLogin
    ? 'text-[11px] font-semibold text-slate-800 dark:text-zinc-200 block mb-1.5'
    : 'text-xs font-bold text-[var(--text-muted)] uppercase block mb-2';

  const segmentedWrapperClass = isLogin
    ? 'p-1 rounded-lg bg-slate-900/5 dark:bg-zinc-900/80 border border-slate-300/60 dark:border-zinc-700/60'
    : 'p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]';

  const selectClass = isLogin
    ? 'w-full border rounded-xl py-2.5 px-3 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] bg-white/85 dark:bg-zinc-950/65 border-white/70 dark:border-zinc-700/80 text-slate-900 dark:text-zinc-50'
    : 'w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl p-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]';

  const inputClass = isLogin
    ? 'w-full border rounded-xl py-2.5 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600 dark:focus:border-[var(--accent-primary)] bg-white/85 dark:bg-zinc-950/65 border-white/70 dark:border-zinc-700/80 text-slate-900 dark:text-zinc-50 placeholder:text-slate-600 dark:placeholder:text-zinc-400'
    : 'w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl p-3.5 text-sm focus:border-emerald-500 outline-none text-[var(--text-main)]';

  const formattedPreview = formatAsalPimpinan(
    banom,
    tingkatan,
    tingkatan === 'PAC' ? effectiveKec : detail,
    effectiveKec
  );

  return (
    <div className={containerClass}>
      <div className={cn('grid gap-3', isLogin ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 gap-4')}>
        <div>
          <label className={labelClass}>Banom Organisasi</label>
          <div className={cn('grid grid-cols-2 gap-1.5', segmentedWrapperClass)}>
            {BANOM_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onBanomChange(opt.value)}
                className={cn(
                  'py-2 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap',
                  banom === opt.value
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : isLogin
                      ? 'text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className={labelClass}>Tingkatan Pimpinan</label>
          <div className={cn('grid grid-cols-4 gap-1.5', segmentedWrapperClass)}>
            {TINGKATAN_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onTingkatanChange(opt.value);
                  onDetailChange('');
                  setManualMode(false);
                  if (opt.value === 'PC') {
                    onKecamatanChange('');
                  }
                }}
                className={cn(
                  'py-2 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap',
                  tingkatan === opt.value
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : isLogin
                      ? 'text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      {tingkatan === 'PC' && (
        <div
          className={cn(
            'px-3.5 py-2.5 rounded-xl text-xs font-semibold border',
            isLogin
              ? 'bg-white/80 dark:bg-zinc-900/70 border-white/70 dark:border-zinc-700/70 text-slate-800 dark:text-zinc-200'
              : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)]'
          )}
        >
          PC {banom} Kabupaten Cirebon
        </div>
      )}

      {tingkatan === 'PAC' && (
        <div>
          <label className={labelClass}>Kecamatan Asal PAC (40 Kecamatan Kab. Cirebon)</label>
          <select
            value={effectiveKec}
            onChange={(e) => {
              onKecamatanChange(e.target.value);
              onDetailChange(e.target.value);
            }}
            className={selectClass}
          >
            <option value="">-- Pilih Kecamatan --</option>
            {KECAMATAN_CIREBON.map((kec) => (
              <option key={kec} value={kec}>
                Kec. {kec}
              </option>
            ))}
          </select>
        </div>
      )}

      {tingkatan === 'PR' && (
        <div className="space-y-2.5">
          <div>
            <label className={labelClass}>Kecamatan (Kab. Cirebon)</label>
            <select
              value={kecamatan}
              onChange={(e) => {
                const nextKec = e.target.value;
                onKecamatanChange(nextKec);
                onDetailChange('');
                setManualMode(false);
              }}
              className={selectClass}
            >
              <option value="">-- Pilih Kecamatan --</option>
              <option value="SEMUA">Semua Kecamatan (Seluruh Desa Kab. Cirebon)</option>
              {KECAMATAN_CIREBON.map((kec) => (
                <option key={kec} value={kec}>
                  Kec. {kec} ({(DESA_PER_KECAMATAN[kec] || []).length} Desa/Kel)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelClass}>
              Desa / Kelurahan Ranting (PR)
              {effectiveKec && DESA_PER_KECAMATAN[effectiveKec] && (
                <span className="ml-1 font-normal opacity-75">
                  ({DESA_PER_KECAMATAN[effectiveKec].length} desa)
                </span>
              )}
            </label>
            <select
              value={
                manualMode
                  ? MANUAL_OPTION_VALUE
                  : detail
                    ? effectiveKec
                      ? detail
                      : `${detail}|||${
                          availableVillages.find(
                            (v) => v.desa.toLowerCase() === detail.toLowerCase()
                          )?.kecamatan || ''
                        }`
                    : ''
              }
              onChange={(e) => {
                const val = e.target.value;
                if (val === MANUAL_OPTION_VALUE) {
                  setManualMode(true);
                  onDetailChange('');
                  return;
                }
                setManualMode(false);
                if (val.includes('|||')) {
                  const [desaName, kecName] = val.split('|||');
                  if (kecName) onKecamatanChange(kecName);
                  onDetailChange(desaName);
                } else {
                  onDetailChange(val);
                }
              }}
              className={selectClass}
            >
              <option value="">
                {effectiveKec
                  ? `-- Pilih Desa di Kec. ${effectiveKec} --`
                  : '-- Pilih Desa / Kelurahan se-Kab. Cirebon --'}
              </option>
              {effectiveKec && DESA_PER_KECAMATAN[effectiveKec] ? (
                DESA_PER_KECAMATAN[effectiveKec].map((desa) => (
                  <option key={desa} value={desa}>
                    Desa {desa}
                  </option>
                ))
              ) : (
                KECAMATAN_CIREBON.map((kec) => (
                  <optgroup key={kec} label={`Kec. ${kec}`}>
                    {(DESA_PER_KECAMATAN[kec] || []).map((desa) => (
                      <option key={`${kec}-${desa}`} value={`${desa}|||${kec}`}>
                        Desa {desa} (Kec. {kec})
                      </option>
                    ))}
                  </optgroup>
                ))
              )}
              <option value={MANUAL_OPTION_VALUE}>
                Desa / Ranting lainnya (ketik manual)...
              </option>
            </select>
          </div>

          {manualMode && (
            <input
              type="text"
              value={detail}
              onChange={(e) => onDetailChange(e.target.value)}
              placeholder="Ketik nama desa / ranting..."
              className={inputClass}
            />
          )}
        </div>
      )}

      {tingkatan === 'PK' && (
        <div className="space-y-2.5">
          <div>
            <label className={labelClass}>Kecamatan Sekolah / Madrasah (Kab. Cirebon)</label>
            <select
              value={effectiveKec || 'SEMUA'}
              onChange={(e) => {
                onKecamatanChange(e.target.value);
                onDetailChange('');
                setManualMode(false);
              }}
              className={selectClass}
            >
              <option value="SEMUA">Semua Kecamatan (Seluruh Sekolah Kab. Cirebon)</option>
              {KECAMATAN_CIREBON.map((kec) => (
                <option key={kec} value={kec}>
                  Kec. {kec} ({(SEKOLAH_PER_KECAMATAN[kec] || []).length} Sekolah)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-75 block mb-1">
                Jenjang Sekolah
              </span>
              <div className={cn('grid grid-cols-3 gap-1', segmentedWrapperClass)}>
                {(['ALL', 'SLTP', 'SLTA'] as const).map((j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => setJenjangFilter(j)}
                    className={cn(
                      'py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                      jenjangFilter === j
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isLogin
                          ? 'text-slate-700 dark:text-zinc-300'
                          : 'text-[var(--text-muted)]'
                    )}
                  >
                    {j === 'ALL' ? 'Semua' : j}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-75 block mb-1">
                Status Sekolah
              </span>
              <div className={cn('grid grid-cols-3 gap-1', segmentedWrapperClass)}>
                {(['ALL', 'Negeri', 'Swasta'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      'py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                      statusFilter === st
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isLogin
                          ? 'text-slate-700 dark:text-zinc-300'
                          : 'text-[var(--text-muted)]'
                    )}
                  >
                    {st === 'ALL' ? 'Semua' : st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className={labelClass}>
              Sekolah / Madrasah / Pesantren (PK)
              <span className="ml-1 font-normal opacity-75">
                ({filteredSchools.length} tersedia)
              </span>
            </label>
            <select
              value={manualMode ? MANUAL_OPTION_VALUE : detail}
              onChange={(e) => {
                const val = e.target.value;
                if (val === MANUAL_OPTION_VALUE) {
                  setManualMode(true);
                  onDetailChange('');
                  return;
                }
                setManualMode(false);
                onDetailChange(val);
                const chosen = filteredSchools.find((s) => s.nama === val);
                if (chosen?.kecamatan) {
                  onKecamatanChange(chosen.kecamatan);
                }
              }}
              className={selectClass}
            >
              <option value="">
                {effectiveKec
                  ? `-- Pilih Sekolah di Kec. ${effectiveKec} --`
                  : '-- Pilih Sekolah SLTP / SLTA Negeri & Swasta --'}
              </option>
              {groupedSchools.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((school) => (
                    <option key={`${school.kecamatan}-${school.nama}`} value={school.nama}>
                      {school.nama}
                      {!effectiveKec ? ` (Kec. ${school.kecamatan})` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value={MANUAL_OPTION_VALUE}>
                Sekolah / Pesantren lainnya (ketik manual)...
              </option>
            </select>
          </div>

          {manualMode && (
            <input
              type="text"
              value={detail}
              onChange={(e) => onDetailChange(e.target.value)}
              placeholder="Ketik nama sekolah / madrasah / pesantren..."
              className={inputClass}
            />
          )}
        </div>
      )}

      {tingkatan !== 'PC' && formattedPreview && (
        <div
          className={cn(
            'px-3 py-2 rounded-lg text-[11px] font-medium border flex items-center justify-between gap-2',
            isLogin
              ? 'bg-emerald-600/10 border-emerald-600/25 text-emerald-900 dark:text-emerald-300'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
          )}
        >
          <span className="opacity-80 shrink-0">Identitas tersimpan:</span>
          <span className="font-bold truncate">{formattedPreview}</span>
        </div>
      )}
    </div>
  );
};
