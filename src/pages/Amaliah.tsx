import React, { useState, useEffect } from 'react';
import {
  Book,
  ChevronRight,
  ArrowLeft,
  ChevronLeft,
  X,
  List,
  RotateCcw,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { AMALIAH_DATA, AmaliahModule } from '../data/amaliahData';

export default function Amaliah() {
  const [selectedAmaliah, setSelectedAmaliah] = useState<AmaliahModule | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [showTOC, setShowTOC] = useState(false);
  const [showLatin, setShowLatin] = useState(true);
  const [showTranslation, setShowTranslation] = useState(true);
  const [isReaderFullscreen, setIsReaderFullscreen] = useState(false);
  const [arabicFontSize, setArabicFontSize] = useState<number>(32);
  const [tasbihCounts, setTasbihCounts] = useState<Record<string, number>>({});

  const handleSelectAmaliah = (item: AmaliahModule) => {
    setSelectedAmaliah(item);
    setCurrentPage(0);
    setShowTOC(false);
    setTasbihCounts({});
  };

  const incrementTasbih = (key: string) => {
    setTasbihCounts(prev => ({ ...prev, [key]: (prev[key] || 0) + 1 }));
  };

  const resetTasbih = (key: string) => {
    setTasbihCounts(prev => ({ ...prev, [key]: 0 }));
  };

  const handleNextPage = () => {
    if (selectedAmaliah && currentPage < selectedAmaliah.pages.length - 1) {
      setCurrentPage(prev => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 0) {
      setCurrentPage(prev => prev - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const jumpToPage = (index: number) => {
    setCurrentPage(index);
    setShowTOC(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const activeFullscreen = isReaderFullscreen && Boolean(selectedAmaliah);
    if (!activeFullscreen) {
      document.body.style.overflow = '';
      return;
    }

    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isReaderFullscreen, selectedAmaliah]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedAmaliah) return;
      if (e.key === 'Escape') {
        if (showTOC) {
          setShowTOC(false);
        } else if (isReaderFullscreen) {
          setIsReaderFullscreen(false);
        }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        handleNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        handlePrevPage();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedAmaliah, currentPage, showTOC, isReaderFullscreen]);

  const renderArabicLine = (line: string, i: number) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={i} className="h-3" />;
    }

    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      return (
        <div key={i} className="my-4 flex justify-center" dir="ltr">
          <span className="inline-block rounded-full border border-[#D4C5A9] bg-[#F5EEDC] px-3.5 py-1 text-center font-sans text-xs sm:text-sm font-bold text-[#8C2727]">
            {trimmed.slice(1, -1)}
          </span>
        </div>
      );
    }

    const hasArabic = /[\u0600-\u06FF]/.test(trimmed);
    if (!hasArabic) {
      return (
        <p
          key={i}
          className="mb-4 text-sm md:text-base text-zinc-600 font-sans italic text-center leading-relaxed"
          dir="ltr"
        >
          {trimmed}
        </p>
      );
    }

    const isRefrainRed =
      trimmed.startsWith('عَطِّرِ اللَّهُمَّ') ||
      trimmed.startsWith('اَلْجَنَّةُ وَنَعِيمُهَا') ||
      trimmed.startsWith('بِسْمِ اللهِ الرَّحْمَنِ') ||
      trimmed.startsWith('بِسْمِ اللّٰهِ الرَّحْمٰنِ') ||
      trimmed.startsWith('أَعُوذُ بِاللهِ') ||
      (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
      selectedAmaliah?.id === 'sholawat';

    if (trimmed.includes('   ')) {
      const parts = trimmed.split(/\s{3,}/);
      return (
        <div
          key={i}
          className={`flex flex-col sm:flex-row justify-between items-center gap-1 sm:gap-2 mb-5 w-full px-2 md:px-10 leading-[2.2] ${
            isRefrainRed ? 'text-[#B91C1C] font-bold' : ''
          }`}
          dir="rtl"
        >
          <span className="text-center sm:text-right flex-1">{parts[0]}</span>
          <span className="text-[#B91C1C] mx-2 sm:mx-4 font-bold text-xl sm:text-2xl">۞</span>
          <span className="text-center sm:text-left flex-1">{parts.slice(1).join(' ')}</span>
        </div>
      );
    }

    return (
      <p
        key={i}
        className={`mb-5 leading-[2.4] ${
          isRefrainRed ? 'text-[#B91C1C] text-center font-bold' : 'text-right sm:text-justify'
        }`}
        dir="rtl"
      >
        {trimmed}
      </p>
    );
  };

  return (
    <div className="text-[var(--text-main)] font-sans">
      <AnimatePresence mode="wait">
        {!selectedAmaliah ? (
          <motion.div
            key="list"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <div className="mb-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-3xl sm:text-4xl font-black tracking-tighter uppercase mb-1">Amaliah Nahdliyah</h1>
                  <p className="text-emerald-500 text-xs font-bold uppercase tracking-[0.25em]">
                    Tuntunan Ibadah, Sholat, Kitab Maulid, & Doa Harian
                  </p>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold w-fit">
                  ✓ Sesuai Rujukan Resmi Kemenag RI & PBNU
                </div>
              </div>

              {/* Banner Rujukan Kemenag RI */}
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-950/60 via-teal-950/40 to-zinc-950 border border-emerald-500/30 text-xs text-zinc-300 flex items-start gap-3 shadow-md">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0 mt-0.5">
                  <Book size={18} />
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-white text-sm">Standarisasi Rujukan Kitab Kementerian Agama Republik Indonesia (Kemenag RI)</p>
                  <p className="text-zinc-400 text-[11px] leading-relaxed">
                    Seluruh bacaan amaliah dalam menu ini (Risalah Tuntunan Sholat Fardhu, Kumpulan Doa Sehari-hari, Tahlilan Lengkap Nahdliyin, Maulid Ad-Diba'i, serta Maulid Al-Barzanji) diselaraskan dengan naskah resmi pedoman ibadah Direktorat Jenderal Bimbingan Masyarakat Islam Kemenag RI dan tradisi Ahlussunnah wal Jama'ah An-Nahdliyah.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {AMALIAH_DATA.map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleSelectAmaliah(item)}
                  className="flex flex-col items-start p-6 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-[32px] hover:bg-[var(--bg-sidebar)] hover:border-[var(--accent-primary)]/50 transition-all group text-left relative overflow-hidden"
                >
                  <div className="absolute -right-10 -top-10 w-40 h-40 bg-[var(--accent-primary)]/5 rounded-full blur-3xl group-hover:bg-[var(--accent-primary)]/10 transition-colors" />
                  <div className="w-14 h-14 rounded-2xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/20 flex items-center justify-center text-[var(--accent-primary)] mb-4 group-hover:scale-110 transition-transform relative z-10">
                    <Book size={28} />
                  </div>
                  <h3 className="text-xl font-black text-[var(--text-main)] mb-1 relative z-10">{item.title}</h3>
                  <p className="text-xs text-zinc-400 mb-3 flex-1 relative z-10 leading-relaxed">{item.description}</p>
                  
                  {item.source && (
                    <div className="mb-4 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-bold text-emerald-400 relative z-10 line-clamp-1 w-full">
                      {item.source}
                    </div>
                  )}

                  <div className="flex items-center text-[var(--accent-primary)] text-xs font-black uppercase tracking-widest mt-auto relative z-10">
                    Buka Kitab <ChevronRight size={16} className="ml-1 group-hover:translate-x-1 transition-transform" />
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              isReaderFullscreen
                ? 'fixed inset-0 z-[850] w-screen h-[100dvh] bg-[#13110E]/95 backdrop-blur-md overflow-y-auto px-2 sm:px-6 lg:px-10 py-3 sm:py-5'
                : 'pt-12 relative'
            )}
          >
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2.5',
                isReaderFullscreen
                  ? 'sticky top-0 z-30 max-w-5xl mx-auto mb-5 bg-zinc-950/90 backdrop-blur-md border border-zinc-800 rounded-2xl px-3 sm:px-4 py-2.5 shadow-2xl'
                  : 'mb-8 sticky top-4 z-50'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsReaderFullscreen(false);
                    setSelectedAmaliah(null);
                  }}
                  className="flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors bg-[var(--bg-header)] backdrop-blur-md px-3.5 sm:px-4 py-2.5 rounded-2xl border border-[var(--border-main)] shadow-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft size={16} />
                  <span className="text-xs font-black uppercase tracking-widest hidden sm:inline">Kembali</span>
                </button>

                {isReaderFullscreen && (
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-white truncate">
                      {selectedAmaliah.title}
                    </p>
                    <p className="text-[10px] text-zinc-400 truncate tabular-nums">
                      Hal. {currentPage + 1} / {selectedAmaliah.pages.length} ·{' '}
                      {selectedAmaliah.pages[currentPage]?.title}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="hidden sm:inline-flex items-center rounded-2xl bg-zinc-900/90 backdrop-blur-md border border-zinc-800 p-1 shadow-xl">
                  <button
                    type="button"
                    onClick={() => setArabicFontSize((s) => Math.max(24, s - 2))}
                    aria-label="Perkecil huruf Arab"
                    className="p-2 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <Minus size={13} />
                  </button>
                  <span className="px-1.5 text-[10px] font-bold text-zinc-300 tabular-nums">
                    {arabicFontSize}px
                  </span>
                  <button
                    type="button"
                    onClick={() => setArabicFontSize((s) => Math.min(48, s + 2))}
                    aria-label="Perbesar huruf Arab"
                    className="p-2 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <Plus size={13} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsReaderFullscreen((prev) => !prev)}
                  title={
                    isReaderFullscreen
                      ? 'Perkecil bacaan ke ukuran normal (ESC)'
                      : 'Perbesar bacaan ke layar penuh'
                  }
                  aria-label={
                    isReaderFullscreen
                      ? 'Perkecil bacaan ke ukuran normal'
                      : 'Perbesar bacaan ke layar penuh'
                  }
                  className={cn(
                    'flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-2xl border shadow-xl text-xs font-black uppercase tracking-widest transition-all whitespace-nowrap shrink-0 cursor-pointer',
                    isReaderFullscreen
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50'
                      : 'bg-zinc-900/90 hover:bg-zinc-800 text-white border-zinc-700/80'
                  )}
                >
                  {isReaderFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span className="hidden sm:inline">
                    {isReaderFullscreen ? 'Perkecil Normal' : 'Full Layar'}
                  </span>
                  {isReaderFullscreen && (
                    <span className="hidden md:inline-block px-1.5 py-0.5 rounded bg-black/25 text-[9px] font-bold">
                      ESC
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowTOC(true)}
                  className="flex items-center gap-2 text-[var(--accent-primary)] hover:text-[var(--accent-primary)]/80 transition-colors bg-zinc-900/90 backdrop-blur-md px-3.5 sm:px-4 py-2.5 rounded-2xl border border-[var(--accent-primary)]/20 shadow-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <List size={16} />
                  <span className="text-xs font-black uppercase tracking-widest">Daftar Isi</span>
                </button>
              </div>
            </div>

            <AnimatePresence>
              {showTOC && selectedAmaliah.pages && (
                <>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setShowTOC(false)}
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[900]"
                  />
                  <motion.div
                    initial={{ x: '100%' }}
                    animate={{ x: 0 }}
                    exit={{ x: '100%' }}
                    transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                    className="fixed top-0 right-0 h-full w-full max-w-sm bg-zinc-900 border-l border-zinc-800 z-[910] overflow-y-auto shadow-2xl"
                  >
                    <div className="p-6 sticky top-0 bg-zinc-900/90 backdrop-blur-md border-b border-zinc-800 flex items-center justify-between z-10">
                      <h3 className="text-lg font-black uppercase tracking-widest text-white">Daftar Isi</h3>
                      <button onClick={() => setShowTOC(false)} className="p-2 bg-zinc-800 rounded-full text-zinc-400 hover:text-white cursor-pointer">
                        <X size={20} />
                      </button>
                    </div>
                    <div className="p-4 flex flex-col gap-2">
                      {selectedAmaliah.pages.map((page, idx) => (
                        <button
                          key={idx}
                          onClick={() => jumpToPage(idx)}
                          className={`text-left p-4 rounded-2xl transition-all flex items-center justify-between cursor-pointer ${
                            currentPage === idx 
                              ? 'bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-[var(--accent-primary)]' 
                              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:bg-zinc-800 hover:text-white'
                          }`}
                        >
                          <span className="font-bold">{page.title}</span>
                          <span className="text-xs font-black opacity-50">{idx + 1}</span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>

            <div
              className={cn(
                'bg-[#FDFBF7] border-[8px] border-[#E8DFCE] rounded-[24px] p-4 sm:p-8 md:p-16 relative overflow-hidden shadow-2xl shadow-[var(--bg-primary)]/20 mx-auto',
                isReaderFullscreen ? 'max-w-5xl' : 'max-w-4xl'
              )}
            >
              <div className="absolute inset-0 opacity-[0.12] pointer-events-none bg-[radial-gradient(#B8A484_0.65px,transparent_0.65px)] [background-size:14px_14px]" />
              
              <div className="absolute inset-3 sm:inset-6 border-2 border-[#D4C5A9] rounded-[12px] pointer-events-none" />
              <div className="absolute inset-4 sm:inset-7 border border-[#D4C5A9] rounded-[8px] pointer-events-none" />
              
              <div className="text-center relative z-10 mb-10 mt-8">
                <h2 className="text-2xl md:text-3xl font-black text-[#B91C1C] mb-3 font-serif">{selectedAmaliah.title}</h2>
                <h3 className="text-xl text-[#2C3E2D] font-bold font-serif">{selectedAmaliah.pages[currentPage].title}</h3>
                {selectedAmaliah.pages[currentPage].subtitle && (
                  <p className="text-xs sm:text-sm text-[#6B5A45] max-w-2xl mx-auto mt-2 leading-relaxed font-sans">
                    {selectedAmaliah.pages[currentPage].subtitle}
                  </p>
                )}
                <div className="w-48 h-0.5 bg-[#D4C5A9] mx-auto mt-5" />
                <div className="w-24 h-0.5 bg-[#D4C5A9] mx-auto mt-1" />

                {selectedAmaliah.pages[currentPage].items && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2 font-sans">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6855] mr-1">
                      Tampilan:
                    </span>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#8C2727] text-white border border-[#8C2727]">
                      Arab
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLatin(prev => !prev)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                        showLatin
                          ? 'bg-[#2C3E2D] text-white border-[#2C3E2D]'
                          : 'bg-[#F5EEDC] text-[#6B5A45] border-[#D4C5A9] hover:bg-[#EDE2CA]'
                      }`}
                    >
                      {showLatin ? '✓ Latin' : 'Latin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTranslation(prev => !prev)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                        showTranslation
                          ? 'bg-[#2C3E2D] text-white border-[#2C3E2D]'
                          : 'bg-[#F5EEDC] text-[#6B5A45] border-[#D4C5A9] hover:bg-[#EDE2CA]'
                      }`}
                    >
                      {showTranslation ? '✓ Terjemahan' : 'Terjemahan'}
                    </button>
                  </div>
                )}
              </div>

              {selectedAmaliah.pages[currentPage].items ? (
                <div className="relative z-10 px-1 sm:px-6 space-y-7">
                  {selectedAmaliah.pages[currentPage].items!.map((verse, idx) => {
                    const counterKey = `${selectedAmaliah.id}-${currentPage}-${idx}`;
                    const currentCount = tasbihCounts[counterKey] || 0;
                    const targetCount = verse.countTarget || 0;
                    const isCompleted = targetCount > 0 && currentCount >= targetCount;

                    return (
                      <div
                        key={counterKey}
                        className="border-b border-[#D4C5A9]/70 pb-7 last:border-b-0 last:pb-0"
                      >
                        {(verse.label || verse.countBadge || targetCount > 0) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 font-sans">
                            <div className="flex flex-wrap items-center gap-2">
                              {verse.label && (
                                <span className="text-xs sm:text-sm font-bold text-[#8C2727]">
                                  {verse.label}
                                </span>
                              )}
                              {verse.countBadge && (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F5EEDC] text-[#8C2727] border border-[#D4C5A9]">
                                  {verse.countBadge}
                                </span>
                              )}
                            </div>

                            {targetCount > 0 && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => incrementTasbih(counterKey)}
                                  className={`px-3 py-1 rounded-full text-xs font-bold border transition-all active:scale-95 ${
                                    isCompleted
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-[#8C2727] text-white border-[#8C2727] hover:bg-[#701D1D]'
                                  }`}
                                >
                                  Hitung: {currentCount}/{targetCount}
                                </button>
                                {currentCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => resetTasbih(counterKey)}
                                    title="Reset hitungan"
                                    className="p-1.5 rounded-full bg-[#F5EEDC] text-[#6B5A45] border border-[#D4C5A9] hover:bg-[#EDE2CA]"
                                  >
                                    <RotateCcw size={13} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <div
                          className="font-arabic text-[#1A1A1A] leading-[2.35] text-right space-y-2"
                          style={{ fontSize: `${arabicFontSize}px` }}
                          dir="rtl"
                        >
                          {verse.arabic.split('\n').map((arabicLine, lineIdx) => (
                            <p key={lineIdx} className="leading-[2.35]">
                              {arabicLine}
                            </p>
                          ))}
                        </div>

                        {showLatin && verse.latin && (
                          <div className="mt-4 pt-3 border-t border-dashed border-[#D4C5A9]/60 font-sans" dir="ltr">
                            <span className="inline-block text-[10px] font-black uppercase tracking-wider text-[#8C2727] bg-[#F5EEDC] border border-[#D4C5A9] px-2 py-0.5 rounded mr-2 align-middle">
                              Latin
                            </span>
                            <div className="mt-1.5 text-sm sm:text-base text-[#5A4632] italic leading-relaxed space-y-1">
                              {verse.latin.split('\n').map((latinLine, lineIdx) => (
                                <p key={lineIdx}>{latinLine}</p>
                              ))}
                            </div>
                          </div>
                        )}

                        {showTranslation && verse.translation && (
                          <div className="mt-3 font-sans" dir="ltr">
                            <span className="inline-block text-[10px] font-black uppercase tracking-wider text-[#2C3E2D] bg-[#E8EFE8] border border-[#C5D6C5] px-2 py-0.5 rounded mr-2 align-middle">
                              Terjemahan
                            </span>
                            <div className="mt-1.5 text-sm sm:text-base text-[#2C3E2D] leading-relaxed space-y-1">
                              {verse.translation.split('\n').map((transLine, lineIdx) => (
                                <p key={lineIdx}>{transLine}</p>
                              ))}
                            </div>
                          </div>
                        )}

                        {verse.note && (
                          <p className="mt-3 text-xs text-[#6B5A45] bg-[#F5EEDC]/70 border border-[#D4C5A9] rounded-xl px-3.5 py-2 font-sans leading-relaxed" dir="ltr">
                            <span className="font-bold text-[#8C2727]">Catatan:</span> {verse.note}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="prose prose-lg max-w-none mx-auto font-arabic relative z-10 text-[#1A1A1A] px-2 sm:px-8"
                  style={{ fontSize: `${arabicFontSize}px` }}
                >
                  {selectedAmaliah.pages[currentPage].content.split('\n').map((line, i) => renderArabicLine(line, i))}
                </div>
              )}

              <div className="flex items-center justify-between mt-20 pt-8 border-t-2 border-[#D4C5A9] relative z-10 px-4">
                <button
                  onClick={handlePrevPage}
                  disabled={currentPage === 0}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-black uppercase tracking-widest text-[#8C2727] disabled:opacity-30 hover:text-[#B91C1C] transition-colors"
                >
                  <ChevronLeft size={20} />
                  <span className="hidden md:inline">Halaman Sebelumnya</span>
                </button>
                
                <div className="text-lg font-bold text-[#1A1A1A] font-serif border-2 border-[#D4C5A9] w-12 h-12 flex items-center justify-center rounded-full bg-[#F5EEDC]">
                  {currentPage + 1}
                </div>

                <button
                  onClick={handleNextPage}
                  disabled={currentPage === selectedAmaliah.pages.length - 1}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-black uppercase tracking-widest text-[#8C2727] disabled:opacity-30 hover:text-[#B91C1C] transition-colors"
                >
                  <span className="hidden md:inline">Halaman Selanjutnya</span>
                  <ChevronRight size={20} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
