import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Music, Check, Loader2, Clock, Calendar, Eye, Edit2, Pause, Play } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import MusicPicker from './MusicPicker';
import { cn } from '../lib/utils';

interface StoryEditorProps {
  file: File;
  type: 'image' | 'video';
  authorName?: string;
  authorPhoto?: string;
  isAdmin?: boolean;
  onShare: (
    file: File,
    type: 'image' | 'video',
    music?: { title: string; artist: string; previewUrl: string },
    scheduledAt?: string
  ) => Promise<void>;
  onClose: () => void;
}

const PREVIEW_DURATION_MS = 5000;

export default function StoryEditor({
  file,
  type,
  authorName = 'Kader',
  authorPhoto = '',
  isAdmin = false,
  onShare,
  onClose,
}: StoryEditorProps) {
  const [music, setMusic] = useState<{ title: string; artist: string; previewUrl: string } | undefined>();
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showSchedulePicker, setShowSchedulePicker] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [previewPaused, setPreviewPaused] = useState(false);

  const mediaUrl = useMemo(() => {
    if (!file) return '';
    try {
      return URL.createObjectURL(file);
    } catch (e) {
      console.error('Error creating object URL:', e);
      return '';
    }
  }, [file]);

  useEffect(() => {
    return () => {
      if (mediaUrl) {
        URL.revokeObjectURL(mediaUrl);
      }
    };
  }, [mediaUrl]);

  useEffect(() => {
    if (!isPreviewMode || type === 'video' || previewPaused) {
      return;
    }
    const stepMs = 50;
    const increment = (stepMs / PREVIEW_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      setPreviewProgress((prev) => (prev + increment >= 100 ? 0 : prev + increment));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPreviewMode, type, previewPaused]);

  const handleShare = async () => {
    if (!file || isUploading) return;
    setIsUploading(true);
    setErrorMessage(null);
    try {
      await onShare(file, type, music, scheduledAt);
      onClose();
    } catch (error: any) {
      setErrorMessage(error?.message || 'Gagal mengunggah story. Silakan coba lagi.');
    } finally {
      setIsUploading(false);
    }
  };

  if (!file) return null;

  const content = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[820] bg-black flex flex-col"
    >
      {/* Top Action Bar */}
      <div className="absolute top-0 left-0 right-0 p-4 flex items-center justify-between gap-2 z-20 bg-gradient-to-b from-black/75 to-transparent">
        <button
          type="button"
          onClick={onClose}
          className="p-2 text-white bg-black/50 rounded-full transition hover:bg-black/75 cursor-pointer"
          aria-label="Tutup editor story"
        >
          <X size={22} />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPreviewProgress(0);
              setPreviewPaused(false);
              setIsPreviewMode((v) => !v);
            }}
            className={cn(
              'px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border',
              isPreviewMode
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-black/60 text-white border-white/15 hover:bg-black/80'
            )}
          >
            {isPreviewMode ? <Edit2 size={15} /> : <Eye size={15} />}
            <span>{isPreviewMode ? 'Kembali Edit' : 'Pratinjau'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            disabled={isUploading || !mediaUrl}
            className="px-5 py-2 bg-emerald-600 text-white rounded-full text-xs font-bold flex items-center gap-1.5 transition hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
          >
            {isUploading ? <Loader2 className="animate-spin" size={16} /> : <Check size={16} />}
            <span>{isUploading ? 'Mengunggah...' : 'Bagikan'}</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="absolute top-16 left-4 right-4 z-30 mx-auto max-w-md rounded-xl border border-rose-500/40 bg-rose-950/90 px-4 py-3 text-xs font-medium text-rose-100 backdrop-blur-md">
          {errorMessage}
        </div>
      )}

      {/* Main Canvas: Edit View vs Live Story Frame Preview */}
      <div className="flex-1 flex items-center justify-center bg-zinc-950 p-2 sm:p-6">
        {isPreviewMode ? (
          <div className="relative w-full max-w-md h-[82dvh] max-h-[740px] rounded-2xl overflow-hidden bg-black border border-white/15 flex flex-col shadow-2xl">
            {/* Simulated Story Viewer Top Progress + Header */}
            <div className="absolute top-0 left-0 right-0 z-20 p-3 pt-3.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent space-y-3">
              <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-75"
                  style={{ width: type === 'video' ? '100%' : `${previewProgress}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0 border border-white/20">
                    {authorPhoto ? (
                      <img
                        src={authorPhoto}
                        alt={authorName}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      authorName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{authorName}</p>
                    <p className="text-[11px] text-white/75 truncate">
                      {scheduledAt
                        ? `Terjadwal · ${new Date(scheduledAt).toLocaleString('id-ID', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}`
                        : 'Pratinjau · Baru saja'}
                    </p>
                  </div>
                </div>
                {type !== 'video' && (
                  <button
                    type="button"
                    onClick={() => setPreviewPaused((p) => !p)}
                    className="p-1.5 rounded-lg text-white/85 hover:bg-white/10 cursor-pointer"
                    aria-label={previewPaused ? 'Putar pratinjau' : 'Jeda pratinjau'}
                  >
                    {previewPaused ? <Play size={15} /> : <Pause size={15} />}
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 flex items-center justify-center bg-black">
              {type === 'image' ? (
                <img
                  src={mediaUrl}
                  alt="Pratinjau story"
                  className="w-full h-full object-contain"
                />
              ) : (
                <video
                  src={mediaUrl}
                  className="w-full h-full object-contain"
                  controls
                  autoPlay
                  loop
                  playsInline
                />
              )}
            </div>

            {music && (
              <div className="px-4 py-3 bg-zinc-900/95 border-t border-white/10 flex items-center gap-2.5 text-white">
                <Music size={15} className="text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="font-semibold truncate">{music.title}</p>
                  <p className="text-[11px] text-white/60 truncate">{music.artist}</p>
                </div>
                {music.previewUrl && (
                  <audio
                    src={music.previewUrl}
                    autoPlay
                    loop
                    controls
                    className="h-7 w-28"
                  />
                )}
              </div>
            )}
          </div>
        ) : type === 'image' ? (
          <img src={mediaUrl} alt="Story preview" className="max-h-full max-w-full object-contain" />
        ) : (
          <video src={mediaUrl} className="max-h-full max-w-full" controls autoPlay loop muted playsInline />
        )}
      </div>

      {/* Bottom Controls (in Edit Mode) */}
      {!isPreviewMode && (
        <div className="absolute bottom-8 left-4 right-4 flex flex-col items-center gap-4">
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setShowMusicPicker(true)}
              className="flex items-center gap-2 px-5 py-2.5 bg-black/65 text-white rounded-full backdrop-blur-xl border border-white/15 shadow-2xl transition hover:bg-black/85 cursor-pointer"
            >
              <Music size={18} className="text-emerald-400" />
              <span className="text-xs font-bold truncate max-w-[160px]">
                {music ? `${music.title} - ${music.artist}` : 'Tambah Musik'}
              </span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowSchedulePicker(true)}
                className={cn(
                  'flex items-center gap-2 px-5 py-2.5 bg-black/65 text-white rounded-full backdrop-blur-xl border border-white/15 shadow-2xl transition hover:bg-black/85 cursor-pointer',
                  scheduledAt && 'border-amber-500 text-amber-400'
                )}
              >
                <Clock size={18} className={scheduledAt ? 'text-amber-400' : 'text-emerald-400'} />
                <span className="text-xs font-bold">
                  {scheduledAt
                    ? new Date(scheduledAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Jadwal'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {showSchedulePicker && (
          <div className="fixed inset-0 z-[840] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSchedulePicker(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="relative w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl"
            >
              <div className="w-12 h-12 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-500 mx-auto mb-4">
                <Calendar size={24} />
              </div>
              <h3 className="text-base font-bold mb-1 text-center text-white">Jadwalkan Story</h3>
              <p className="text-xs text-neutral-400 mb-5 text-center">
                Story akan tampil otomatis di beranda pada waktu yang ditentukan.
              </p>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-300">Pilih Waktu</label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    min={new Date().toISOString().slice(0, 16)}
                    className="w-full p-3 rounded-xl border border-neutral-800 bg-black/50 text-white text-xs outline-none focus:border-amber-500 transition-all font-semibold"
                  />
                </div>
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSchedulePicker(false);
                      setScheduledAt('');
                    }}
                    className="flex-1 py-2.5 rounded-xl font-semibold text-xs transition-all bg-neutral-800 text-white hover:bg-neutral-700 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSchedulePicker(false)}
                    className="flex-1 py-2.5 bg-amber-500 text-white rounded-xl font-semibold text-xs hover:bg-amber-400 transition-all cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {showMusicPicker && (
        <MusicPicker
          onSelect={(m) => {
            setMusic(m);
            setShowMusicPicker(false);
          }}
          onClose={() => setShowMusicPicker(false)}
        />
      )}
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
