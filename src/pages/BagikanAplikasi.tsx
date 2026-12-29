import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MessageSquareText,
  Share2,
  X,
  Check,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useToast } from '../components/Toast';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  SHARE_SLIDES,
  buildShareAppUrl,
  buildShareCaption,
  buildWhatsAppShareUrl,
  canNavigatorShareFiles,
  isShareAbortError,
  type ShareSlideId,
} from '../utils/shareAppConfig';
import { renderSharePosterToBlob } from '../utils/sharePosterCanvas';

interface GeneratedPoster {
  blob: Blob;
  objectUrl: string;
}

export default function BagikanAplikasi() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [activeIndex, setActiveIndex] = useState(0);
  const [posters, setPosters] = useState<Partial<Record<ShareSlideId, GeneratedPoster>>>({});
  const [isRendering, setIsRendering] = useState(true);
  const [isSharing, setIsSharing] = useState(false);
  const [showMessageSheet, setShowMessageSheet] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const dragStartXRef = useRef<number | null>(null);
  const createdUrlsRef = useRef<string[]>([]);

  const appUrl = useMemo(() => buildShareAppUrl(), []);
  const activeSlide = SHARE_SLIDES[activeIndex];
  const activePoster = posters[activeSlide.id];
  const activeCaption = useMemo(
    () => buildShareCaption(activeSlide, appUrl),
    [activeSlide, appUrl]
  );

  // Render all 3 posters locally on mount so previews & shared PNGs are 100% identical
  useEffect(() => {
    let cancelled = false;
    setIsRendering(true);

    const generateAll = async () => {
      const nextEntries: Partial<Record<ShareSlideId, GeneratedPoster>> = {};
      for (const slide of SHARE_SLIDES) {
        try {
          const blob = await renderSharePosterToBlob(slide, appUrl);
          if (cancelled) return;
          const objectUrl = URL.createObjectURL(blob);
          createdUrlsRef.current.push(objectUrl);
          nextEntries[slide.id] = { blob, objectUrl };
          setPosters((prev) => ({ ...prev, [slide.id]: { blob, objectUrl } }));
        } catch (err) {
          console.error(`Gagal merender poster ${slide.id}:`, err);
        }
      }
      if (!cancelled) {
        setIsRendering(false);
        if (Object.keys(nextEntries).length === 0) {
          showToast('Poster pratinjau gagal dibuat. Coba muat ulang halaman.', 'error');
        }
      }
    };

    generateAll();

    return () => {
      cancelled = true;
      createdUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      createdUrlsRef.current = [];
    };
  }, [appUrl, showToast]);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : SHARE_SLIDES.length - 1));
  }, []);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => (prev < SHARE_SLIDES.length - 1 ? prev + 1 : 0));
  }, []);

  // Keyboard arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showMessageSheet) {
        if (e.key === 'Escape') setShowMessageSheet(false);
        return;
      }
      if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goPrev, goNext, showMessageSheet]);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const downloadPoster = useCallback(
    (poster?: GeneratedPoster, fileName?: string) => {
      const target = poster || activePoster;
      if (!target) {
        showToast('Poster sedang disiapkan, mohon tunggu sebentar.', 'info');
        return false;
      }
      const a = document.createElement('a');
      a.href = target.objectUrl;
      a.download = fileName || activeSlide.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    },
    [activePoster, activeSlide.fileName, showToast]
  );

  const handleCopyCaption = useCallback(async () => {
    const ok = await copyToClipboard(activeCaption);
    if (ok) {
      setCopiedCaption(true);
      showToast('Pesan & tautan aplikasi disalin ke clipboard.', 'success');
      window.setTimeout(() => setCopiedCaption(false), 2000);
    } else {
      showToast('Gagal menyalin pesan.', 'error');
    }
  }, [activeCaption, showToast]);

  const handleShare = useCallback(async () => {
    if (isSharing) return;
    setIsSharing(true);

    try {
      let poster = activePoster;
      if (!poster) {
        const blob = await renderSharePosterToBlob(activeSlide, appUrl);
        const objectUrl = URL.createObjectURL(blob);
        createdUrlsRef.current.push(objectUrl);
        poster = { blob, objectUrl };
        setPosters((prev) => ({ ...prev, [activeSlide.id]: poster }));
      }

      const file = new File([poster.blob], activeSlide.fileName, {
        type: 'image/png',
        lastModified: Date.now(),
      });

      // Primary path (ATM NU Online): native share poster image + caption + link
      if (canNavigatorShareFiles(file)) {
        await navigator.share({
          files: [file],
          title: activeSlide.title,
          text: activeCaption,
        });
        showToast('Poster & tautan berhasil dibagikan.', 'success');
        return;
      }

      // Secondary path: Web Share API text/url without file support
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: activeSlide.title,
          text: activeCaption,
          url: appUrl,
        });
        downloadPoster(poster, activeSlide.fileName);
        showToast('Tautan dibagikan & poster PNG ikut diunduh untuk lampiran.', 'info');
        return;
      }

      // Desktop fallback: download PNG, copy caption, and open preview sheet
      downloadPoster(poster, activeSlide.fileName);
      await copyToClipboard(activeCaption);
      setShowMessageSheet(true);
      showToast(
        'Poster diunduh & pesan disalin. Kirim langsung lewat WhatsApp di bawah.',
        'success'
      );
    } catch (err) {
      if (!isShareAbortError(err)) {
        console.error('Share app error:', err);
        downloadPoster(activePoster, activeSlide.fileName);
        await copyToClipboard(activeCaption);
        setShowMessageSheet(true);
        showToast(
          'Berbagi otomatis tidak tersedia — poster diunduh & pesan disalin.',
          'info'
        );
      }
    } finally {
      setIsSharing(false);
    }
  }, [activeCaption, activePoster, activeSlide, appUrl, downloadPoster, isSharing, showToast]);

  const handlePointerDown = (e: React.PointerEvent) => {
    dragStartXRef.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragStartXRef.current === null) return;
    const deltaX = e.clientX - dragStartXRef.current;
    dragStartXRef.current = null;
    if (deltaX <= -48) goNext();
    else if (deltaX >= 48) goPrev();
  };

  const prevIdx = (activeIndex - 1 + SHARE_SLIDES.length) % SHARE_SLIDES.length;
  const nextIdx = (activeIndex + 1) % SHARE_SLIDES.length;
  const prevSlide = SHARE_SLIDES[prevIdx];
  const nextSlide = SHARE_SLIDES[nextIdx];

  return (
    <div className="min-h-screen h-[100dvh] flex flex-col bg-[#060908] text-white overflow-hidden select-none">
      {/* Top Bar — Inspired by NU Online Share App screen */}
      <header className="shrink-0 h-14 px-3 sm:px-5 bg-[#064E3B] border-b border-emerald-400/15 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10 active:bg-white/15 transition-colors cursor-pointer shrink-0"
            aria-label="Kembali"
          >
            <ChevronLeft size={22} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[16px] font-bold tracking-tight truncate leading-tight">
              Bagikan Aplikasi
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowMessageSheet(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title="Pratinjau Pesan WhatsApp"
          >
            <MessageSquareText size={15} />
            <span className="hidden sm:inline">Pratinjau Pesan</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (downloadPoster()) {
                showToast(`Poster "${activeSlide.label}" berhasil diunduh.`, 'success');
              }
            }}
            disabled={!activePoster}
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Unduh poster"
            title="Unduh Poster PNG"
          >
            <Download size={16} />
          </button>
        </div>
      </header>

      {/* Center Swipeable Poster Carousel */}
      <main
        className="flex-1 relative flex flex-col items-center justify-center px-3 sm:px-8 py-4 overflow-hidden touch-pan-y"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        {/* Subtle atmospheric emerald glow behind active card */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.16),transparent_62%)]"
        />

        {/* Desktop Previous / Next arrows */}
        <button
          type="button"
          onClick={goPrev}
          aria-label="Poster sebelumnya"
          className="hidden sm:flex absolute left-4 lg:left-8 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
        >
          <ChevronLeft size={20} />
        </button>

        <button
          type="button"
          onClick={goNext}
          aria-label="Poster berikutnya"
          className="hidden sm:flex absolute right-4 lg:right-8 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
        >
          <ChevronRight size={20} />
        </button>

        {/* Carousel Stage with subtle side peek previews */}
        <div className="relative w-full max-w-5xl flex-1 flex items-center justify-center min-h-0">
          {/* Left peek preview */}
          <button
            type="button"
            onClick={goPrev}
            tabIndex={-1}
            aria-label={`Lihat ${prevSlide.label}`}
            className="hidden sm:block absolute left-0 md:left-6 -translate-x-1/2 opacity-30 hover:opacity-55 scale-75 transition-all duration-300 rounded-2xl overflow-hidden shadow-2xl cursor-pointer max-h-[58vh]"
          >
            {posters[prevSlide.id] ? (
              <img
                src={posters[prevSlide.id]!.objectUrl}
                alt={prevSlide.label}
                className="max-h-[58vh] w-auto object-contain block pointer-events-none"
              />
            ) : (
              <div className={cn('w-48 bg-emerald-950/60', prevSlide.aspectClass)} />
            )}
          </button>

          {/* Active Hero Slide */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeSlide.id}
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 flex flex-col items-center justify-center max-h-full w-full"
            >
              <div
                className={cn(
                  'relative rounded-2xl overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.65)] ring-1 ring-white/15 bg-emerald-950/60 flex items-center justify-center',
                  activeSlide.id === 'showcase-wide'
                    ? 'w-full max-w-[680px] aspect-[16/9]'
                    : activeSlide.id === 'qr-card'
                    ? 'h-[60vh] sm:h-[64vh] max-h-[560px] aspect-[4/5]'
                    : 'h-[62vh] sm:h-[66vh] max-h-[580px] aspect-[9/16]'
                )}
              >
                {activePoster ? (
                  <img
                    src={activePoster.objectUrl}
                    alt={`${activeSlide.title} — ${activeSlide.label}`}
                    className="w-full h-full object-contain block pointer-events-none"
                    draggable={false}
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2.5 text-emerald-200/80 p-6">
                    <Loader2 size={26} className="animate-spin text-emerald-400" />
                    <span className="text-xs font-medium">
                      {isRendering ? 'Menyiapkan poster...' : 'Poster tidak tersedia'}
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-3 text-center space-y-0.5">
                <p className="text-xs font-bold text-white/95 tracking-tight">
                  {activeSlide.label} · {activeSlide.formatBadge}
                </p>
                <p className="text-[11px] text-emerald-100/65">{activeSlide.subtitle}</p>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Right peek preview */}
          <button
            type="button"
            onClick={goNext}
            tabIndex={-1}
            aria-label={`Lihat ${nextSlide.label}`}
            className="hidden sm:block absolute right-0 md:right-6 translate-x-1/2 opacity-30 hover:opacity-55 scale-75 transition-all duration-300 rounded-2xl overflow-hidden shadow-2xl cursor-pointer max-h-[58vh]"
          >
            {posters[nextSlide.id] ? (
              <img
                src={posters[nextSlide.id]!.objectUrl}
                alt={nextSlide.label}
                className="max-h-[58vh] w-auto object-contain block pointer-events-none"
              />
            ) : (
              <div className={cn('w-48 bg-emerald-950/60', nextSlide.aspectClass)} />
            )}
          </button>
        </div>
      </main>

      {/* Bottom Dots + Full-Width Primary Share Button (ATM NU Online) */}
      <footer className="shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black via-black/90 to-transparent flex flex-col items-center gap-3.5 z-20">
        {/* Pagination Dots */}
        <div className="flex items-center gap-2.5" role="tablist" aria-label="Pilih desain poster">
          {SHARE_SLIDES.map((slide, idx) => {
            const isCurrent = idx === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={slide.label}
                onClick={() => setActiveIndex(idx)}
                className={cn(
                  'h-2 rounded-full transition-all duration-200 cursor-pointer',
                  isCurrent ? 'w-6 bg-emerald-400' : 'w-2 bg-white/30 hover:bg-white/50'
                )}
              />
            );
          })}
        </div>

        {/* Full-Width Emerald Share CTA */}
        <div className="w-full max-w-md flex items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            disabled={isSharing || (isRendering && !activePoster)}
            className="flex-1 h-12 rounded-xl bg-[#0B7B61] hover:bg-[#0E9374] active:scale-[0.99] disabled:opacity-60 text-white font-bold text-[15px] flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-950/50 transition-all cursor-pointer"
          >
            {isSharing ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                <span>Menyiapkan...</span>
              </>
            ) : (
              <>
                <Share2 size={18} />
                <span>Bagikan</span>
              </>
            )}
          </button>
        </div>
      </footer>

      {/* Slide-up WhatsApp Message Preview Sheet (mirrors Screenshot 3) */}
      <AnimatePresence>
        {showMessageSheet && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowMessageSheet(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#111B18] border border-white/10 shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
            >
              <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">Pratinjau Pesan WhatsApp</h2>
                  <p className="text-[11px] text-emerald-100/65">
                    {activeSlide.label} · {activeSlide.formatBadge}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMessageSheet(false)}
                  className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  aria-label="Tutup pratinjau"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-3">
                {/* WhatsApp-style green bubble preview */}
                <div className="rounded-2xl bg-[#005C4B] p-1.5 shadow-md space-y-2">
                  {activePoster && (
                    <div className="rounded-xl overflow-hidden bg-emerald-950/60 flex items-center justify-center max-h-60">
                      <img
                        src={activePoster.objectUrl}
                        alt={activeSlide.label}
                        className="w-full max-h-60 object-contain block"
                      />
                    </div>
                  )}
                  <div className="px-2 pb-1.5 space-y-1.5 select-text">
                    <p className="text-[13px] font-bold text-white leading-snug">
                      {activeSlide.title}
                    </p>
                    <p className="text-[12.5px] text-white/95 leading-snug">
                      {activeSlide.tagline}
                    </p>
                    <p className="text-[12.5px] text-white/90 leading-relaxed pt-1">
                      {activeSlide.description}
                    </p>
                    <p className="text-[12.5px] text-white/95 pt-1">{activeSlide.ctaLine}</p>
                    <p className="text-[12.5px] text-[#53BDEB] underline break-all">
                      {appUrl}
                    </p>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCaption}
                    className="h-10 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedCaption ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                    <span>{copiedCaption ? 'Tersalin' : 'Salin Pesan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (downloadPoster()) {
                        showToast('Poster PNG berhasil diunduh.', 'success');
                      }
                    }}
                    disabled={!activePoster}
                    className="h-10 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Unduh PNG</span>
                  </button>
                </div>

                <a
                  href={buildWhatsAppShareUrl(activeCaption)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-xl bg-[#0B7B61] hover:bg-[#0E9374] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <ExternalLink size={15} />
                  <span>Buka di WhatsApp</span>
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
