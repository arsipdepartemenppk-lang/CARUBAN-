import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Heart,
  ImageOff,
  MessageCircle,
  Music,
  Send,
  Share2,
  Star,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { cn } from '../lib/utils';

export interface PostPreviewData {
  id?: string;
  authorUid?: string;
  authorName?: string;
  authorPhoto?: string;
  isVerified?: boolean;
  content?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  category?: string;
  status?: 'published' | 'scheduled';
  scheduledAt?: any;
  createdAt?: string;
  likes?: string[];
  favorites?: string[];
  comments?: any[];
}

interface PostPreviewModalProps {
  isOpen: boolean;
  post: PostPreviewData | null;
  currentUid?: string | null;
  isDraft?: boolean;
  isPublishingDraft?: boolean;
  onClose: () => void;
  onPublishDraft?: () => void;
  onLike?: () => void | Promise<void>;
  onFavorite?: () => void | Promise<void>;
  onShare?: () => void | Promise<void>;
}

export const PostPreviewModal: React.FC<PostPreviewModalProps> = ({
  isOpen,
  post,
  currentUid,
  isDraft = false,
  isPublishingDraft = false,
  onClose,
  onPublishDraft,
  onLike,
  onFavorite,
  onShare,
}) => {
  const [mediaBroken, setMediaBroken] = useState(false);

  useEffect(() => {
    setMediaBroken(false);
  }, [post?.mediaUrl, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !post) return null;

  const isLiked = Boolean(currentUid && post.likes?.includes(currentUid));
  const isFavorite = Boolean(currentUid && post.favorites?.includes(currentUid));

  const formatPostTime = () => {
    if (post.status === 'scheduled' && post.scheduledAt) {
      const raw = post.scheduledAt?.toDate?.() || post.scheduledAt;
      const date = new Date(raw);
      if (!Number.isNaN(date.getTime())) {
        return `Terjadwal · ${date.toLocaleString('id-ID', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })}`;
      }
    }
    if (isDraft) return 'Pratinjau draf';
    try {
      return formatDistanceToNow(new Date(post.createdAt || Date.now()), {
        addSuffix: true,
        locale: id,
      });
    } catch {
      return 'Baru saja';
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[820] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-main)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--text-main)] truncate">
              {isDraft ? 'Pratinjau Draf Kiriman' : 'Pratinjau Kiriman'}
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              {isDraft
                ? 'Tampilan akhir saat dipublikasikan ke linimasa kader'
                : `Oleh ${post.authorName || 'Kader Pelajar'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
            aria-label="Tutup pratinjau kiriman"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Author Row */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0 border border-[var(--border-main)]">
              {post.authorPhoto ? (
                <img
                  src={post.authorPhoto}
                  alt={post.authorName || 'Kader'}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                (post.authorName || 'K').charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-[var(--text-main)] truncate">
                  {post.authorName || 'Kader Pelajar'}
                </span>
                {post.isVerified && (
                  <span
                    title="Terverifikasi"
                    className="w-4 h-4 rounded-full bg-sky-600 text-white inline-flex items-center justify-center shrink-0"
                  >
                    <Check size={10} />
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] mt-0.5">
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    post.status === 'scheduled' && 'text-amber-600 dark:text-amber-400 font-medium'
                  )}
                >
                  {post.status === 'scheduled' && <Clock size={12} />}
                  {formatPostTime()}
                </span>
                {post.category && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                      {post.category}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Text Content */}
          {post.content && (
            <p className="text-sm sm:text-[15px] text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">
              {post.content}
            </p>
          )}

          {/* Full Uncropped Media Preview */}
          {post.mediaUrl && (
            <div className="rounded-xl overflow-hidden border border-[var(--border-main)] bg-zinc-950 flex items-center justify-center">
              {mediaBroken ? (
                <div className="py-12 px-4 flex flex-col items-center justify-center gap-2 text-zinc-400">
                  <ImageOff size={28} />
                  <span className="text-xs">Lampiran media tidak dapat dimuat</span>
                </div>
              ) : post.mediaType === 'video' ? (
                <video
                  src={post.mediaUrl}
                  className="w-full max-h-[60dvh] object-contain"
                  controls
                  playsInline
                  onError={() => setMediaBroken(true)}
                />
              ) : post.mediaType === 'audio' ? (
                <div className="p-6 w-full flex flex-col items-center gap-3 bg-[var(--bg-app)]">
                  <Music size={28} className="text-emerald-600 dark:text-emerald-400" />
                  <audio src={post.mediaUrl} controls className="w-full" />
                </div>
              ) : (
                <img
                  src={post.mediaUrl}
                  alt={`Lampiran ${post.authorName || 'kiriman'}`}
                  className="w-full max-h-[62dvh] object-contain"
                  referrerPolicy="no-referrer"
                  onError={() => setMediaBroken(true)}
                />
              )}
            </div>
          )}

          {!post.content && !post.mediaUrl && (
            <p className="text-xs text-[var(--text-muted)] italic">
              Belum ada teks atau lampiran media pada draf ini.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {isDraft ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
              >
                Kembali Edit
              </button>
              {onPublishDraft && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPublishDraft();
                  }}
                  disabled={isPublishingDraft}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Send size={14} />
                  <span>{isPublishingDraft ? 'Mengirim...' : 'Publikasikan Sekarang'}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                {onLike && (
                  <button
                    type="button"
                    onClick={onLike}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                      isLiked
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                        : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    <Heart size={14} fill={isLiked ? 'currentColor' : 'none'} />
                    <span className="tabular-nums">{post.likes?.length || 0}</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)]">
                  <MessageCircle size={14} />
                  <span className="tabular-nums">{post.comments?.length || 0}</span>
                </span>
                {onFavorite && (
                  <button
                    type="button"
                    onClick={onFavorite}
                    aria-label="Tandai Bintang"
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                      isFavorite
                        ? 'bg-amber-500/12 border-amber-500/30 text-amber-600 dark:text-amber-400'
                        : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-amber-600'
                    )}
                  >
                    <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {onShare && (
                  <button
                    type="button"
                    onClick={onShare}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    <Share2 size={14} />
                    <span>Bagikan</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default PostPreviewModal;
