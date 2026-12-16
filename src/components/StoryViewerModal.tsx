import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageOff,
  Loader2,
  Music,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { StoryItem } from '../utils/berandaFeedUtils';
import { formatDisplayDate } from '../utils/dateUtils';
import { ConfirmDialog } from './ConfirmDialog';

interface StoryViewerModalProps {
  stories: StoryItem[];
  initialIndex: number;
  currentUid?: string | null;
  isAdmin?: boolean;
  onClose: () => void;
  onDeleteStory?: (story: StoryItem) => Promise<void>;
}

const STORY_DURATION_MS = 5000;

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  stories,
  initialIndex,
  currentUid,
  isAdmin = false,
  onClose,
  onDeleteStory,
}) => {
  const [index, setIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, stories.length - 1))
  );
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const currentStory = stories[index];

  useEffect(() => {
    setMediaError(false);
    setMediaLoaded(false);
    setProgress(0);
  }, [index, currentStory?.id]);

  useEffect(() => {
    if (
      !currentStory ||
      paused ||
      confirmDeleteOpen ||
      currentStory.mediaType === 'video' ||
      (!mediaLoaded && !mediaError)
    ) {
      return;
    }

    const stepMs = 50;
    const increment = (stepMs / STORY_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev + increment >= 100) {
          if (index < stories.length - 1) {
            setIndex((i) => i + 1);
          } else {
            onClose();
          }
          return 0;
        }
        return prev + increment;
      });
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [currentStory, index, stories.length, paused, confirmDeleteOpen, mediaLoaded, mediaError, onClose]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') {
        if (index < stories.length - 1) setIndex((i) => i + 1);
        else onClose();
      }
      if (e.key === 'ArrowLeft') {
        if (index > 0) setIndex((i) => i - 1);
      }
      if (e.key === ' ' && currentStory?.mediaType !== 'video') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [index, stories.length, currentStory?.mediaType, onClose]);

  if (!currentStory) return null;

  const canDelete =
    Boolean(onDeleteStory) &&
    (isAdmin || (Boolean(currentUid) && currentStory.authorUid === currentUid));

  const goPrev = () => {
    if (index > 0) setIndex((i) => i - 1);
  };

  const goNext = () => {
    if (index < stories.length - 1) setIndex((i) => i + 1);
    else onClose();
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteStory) return;
    setDeleting(true);
    try {
      await onDeleteStory(currentStory);
      setConfirmDeleteOpen(false);
      if (stories.length <= 1) {
        onClose();
      } else if (index >= stories.length - 1) {
        setIndex(Math.max(0, stories.length - 2));
      }
    } finally {
      setDeleting(false);
    }
  };

  const modalContent = (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[830] bg-black/95 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-md h-[86dvh] max-h-[760px] rounded-2xl overflow-hidden bg-zinc-950 border border-white/10 flex flex-col shadow-2xl"
        >
          {/* Clickable Progress Bars + Header */}
          <div className="absolute top-0 left-0 right-0 z-20 p-3 pt-3.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent space-y-3">
            <div className="flex items-center gap-1.5">
              {stories.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setIndex(idx)}
                  aria-label={`Lihat story ke-${idx + 1}`}
                  className="py-1 flex-1 cursor-pointer focus:outline-none"
                >
                  <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-75"
                      style={{
                        width:
                          idx < index
                            ? '100%'
                            : idx === index
                            ? currentStory.mediaType === 'video'
                              ? '100%'
                              : `${progress}%`
                            : '0%',
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0 border border-white/20">
                  {currentStory.authorPhoto ? (
                    <img
                      src={currentStory.authorPhoto}
                      alt={currentStory.authorName}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    currentStory.authorName?.charAt(0).toUpperCase() || 'K'
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {currentStory.authorName}
                  </p>
                  <p className="text-[11px] text-white/75 flex items-center gap-1.5 truncate">
                    <span>{formatDisplayDate(currentStory.createdAt) || 'Baru saja'}</span>
                    {currentStory.status === 'scheduled' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300 inline-flex items-center gap-1">
                          <Clock size={10} /> Terjadwal
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {currentStory.mediaType !== 'video' && (
                  <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    aria-label={paused ? 'Lanjutkan' : 'Jeda'}
                  >
                    {paused ? <Play size={16} /> : <Pause size={16} />}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    disabled={deleting}
                    className="p-2 rounded-lg text-rose-300 hover:text-rose-200 hover:bg-rose-500/20 transition-colors cursor-pointer"
                    aria-label="Hapus Story"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Tutup Story"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          </div>

          {/* Media Canvas */}
          <div className="relative flex-1 flex items-center justify-center bg-zinc-950 select-none">
            {!mediaLoaded && !mediaError && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                <Loader2 size={28} className="animate-spin text-white/60" />
              </div>
            )}

            {mediaError ? (
              <div className="p-6 text-center space-y-2 text-white/70">
                <ImageOff size={32} className="mx-auto text-white/50" />
                <p className="text-xs font-semibold">Media story tidak tersedia</p>
              </div>
            ) : currentStory.mediaType === 'video' ? (
              <video
                src={currentStory.mediaUrl}
                className="w-full h-full object-contain"
                controls
                autoPlay
                playsInline
                onLoadedData={() => setMediaLoaded(true)}
                onEnded={goNext}
                onError={() => {
                  setMediaError(true);
                  setMediaLoaded(true);
                }}
              />
            ) : (
              <img
                src={currentStory.mediaUrl}
                alt={`Story ${currentStory.authorName}`}
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
                onLoad={() => setMediaLoaded(true)}
                onError={() => {
                  setMediaError(true);
                  setMediaLoaded(true);
                }}
              />
            )}

            {/* Tap navigation zones */}
            {currentStory.mediaType !== 'video' && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Story sebelumnya"
                  className="absolute inset-y-16 left-0 w-1/3 z-10 cursor-pointer focus:outline-none"
                />
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Story berikutnya"
                  className="absolute inset-y-16 right-0 w-2/3 z-10 cursor-pointer focus:outline-none"
                />
              </>
            )}

            {index > 0 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Story sebelumnya"
                className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/50 text-white items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronLeft size={18} />
              </button>
            )}

            {index < stories.length - 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label="Story berikutnya"
                className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/50 text-white items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronRight size={18} />
              </button>
            )}
          </div>

          {/* Music Footer (if present) */}
          {currentStory.music && (
            <div className="px-4 py-3 bg-zinc-900/90 border-t border-white/10 flex items-center gap-2.5 text-white">
              <Music size={15} className="text-emerald-400 shrink-0" />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold truncate">{currentStory.music.title}</p>
                <p className="text-[11px] text-white/60 truncate">{currentStory.music.artist}</p>
              </div>
              {currentStory.music.previewUrl && (
                <audio
                  src={currentStory.music.previewUrl}
                  autoPlay
                  loop
                  controls
                  className="h-7 w-28"
                />
              )}
            </div>
          )}
        </motion.div>

        <ConfirmDialog
          isOpen={confirmDeleteOpen}
          title="Hapus Story"
          message="Apakah Anda yakin ingin menghapus story ini?"
          confirmLabel="Hapus"
          isDestructive
          onConfirm={handleConfirmDelete}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      </div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default StoryViewerModal;
