import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  Check,
  Clock,
  Heart,
  ImageOff,
  MessageCircle,
  Music,
  Quote,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { cn } from '../lib/utils';
import { isLiteraryCategory, type QuotedPostSnapshot } from '../utils/berandaFeedUtils';

export interface PostPreviewData {
  id?: string;
  authorUid?: string;
  authorName?: string;
  authorPhoto?: string;
  authorInstitution?: string;
  isVerified?: boolean;
  title?: string;
  content?: string;
  threadParts?: string[];
  tags?: string[];
  quotedPost?: QuotedPostSnapshot | null;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  category?: string;
  subGenre?: string;
  status?: 'published' | 'scheduled';
  scheduledAt?: any;
  createdAt?: string;
  likes?: string[];
  favorites?: string[];
  comments?: any[];
  citationCount?: number;
  readCount?: number;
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
  onQuote?: () => void;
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
  onQuote,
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
  const literaryMode = isLiteraryCategory(post.category);
  const threadParts = Array.isArray(post.threadParts)
    ? post.threadParts.filter((part) => typeof part === 'string' && part.trim().length > 0)
    : [];
  const totalParts = 1 + threadParts.length;
  const citationCount = Math.max(0, Number(post.citationCount || 0));
  const readCount = Math.max(0, Number(post.readCount || 0));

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
              {isDraft ? 'Pratinjau Draf Karya' : post.title || 'Pustaka & Mimbar Pelajar'}
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              {isDraft
                ? 'Tampilan akhir saat diterbitkan ke Pustaka & Mimbar Pelajar'
                : `${post.category || 'Karya'}${post.subGenre ? ` · ${post.subGenre}` : ''} · Oleh ${post.authorName || 'Kader Pelajar'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
            aria-label="Tutup mode baca"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Reader Body */}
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
              <div className="flex items-center gap-1.5 flex-wrap">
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
                {post.authorInstitution && (
                  <>
                    <span className="text-xs text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-xs text-[var(--text-muted)] truncate">
                      {post.authorInstitution}
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] mt-0.5">
                {post.category && (
                  <>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {post.category}
                    </span>
                    {post.subGenre && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--text-main)]/80 font-medium">
                          {post.subGenre}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    post.status === 'scheduled' && 'text-amber-600 dark:text-amber-400 font-medium'
                  )}
                >
                  {post.status === 'scheduled' && <Clock size={12} />}
                  {formatPostTime()}
                </span>
                {!isDraft && (citationCount > 0 || readCount > 0) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Dikutip {citationCount} · Dibaca {readCount}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Title */}
          {post.title && (
            <h2
              className={cn(
                'font-bold text-[var(--text-main)] tracking-tight leading-snug',
                literaryMode ? 'text-xl font-serif' : 'text-lg sm:text-xl'
              )}
            >
              {post.title}
            </h2>
          )}

          {/* Primary Content */}
          {post.content && (
            <div className="space-y-1">
              {totalParts > 1 && (
                <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                  Utas 1/{totalParts}
                </p>
              )}
              <p
                className={cn(
                  'text-[var(--text-main)] leading-relaxed whitespace-pre-wrap',
                  literaryMode ? 'font-serif text-[16px]' : 'text-sm sm:text-[15px]'
                )}
              >
                {post.content}
              </p>
            </div>
          )}

          {/* Full Thread Parts */}
          {threadParts.length > 0 && (
            <div className="space-y-3">
              {threadParts.map((part, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1.5"
                >
                  <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                    Utas {idx + 2}/{totalParts}
                  </p>
                  <p
                    className={cn(
                      'text-[var(--text-main)] leading-relaxed whitespace-pre-wrap',
                      literaryMode ? 'font-serif text-[15.5px]' : 'text-sm sm:text-[15px]'
                    )}
                  >
                    {part}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Quoted Work Reference */}
          {post.quotedPost && (
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Quote size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-semibold text-[var(--text-main)]">
                  Mengutip {post.quotedPost.authorName}
                </span>
                {post.quotedPost.category && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {post.quotedPost.category}
                    </span>
                  </>
                )}
              </div>
              {post.quotedPost.title && (
                <p className="text-xs font-bold text-[var(--text-main)]">{post.quotedPost.title}</p>
              )}
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {post.quotedPost.excerpt}
              </p>
            </div>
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
                  alt={post.title || `Lampiran ${post.authorName || 'karya'}`}
                  className="w-full max-h-[62dvh] object-contain"
                  referrerPolicy="no-referrer"
                  onError={() => setMediaBroken(true)}
                />
              )}
            </div>
          )}

          {/* Tags */}
          {post.tags && post.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium pt-1">
              {post.tags.map((t) => (
                <span key={t}>{t.startsWith('#') ? t : `#${t}`}</span>
              ))}
            </div>
          )}

          {!post.content && !post.mediaUrl && threadParts.length === 0 && (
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
                {onQuote && post.status !== 'scheduled' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuote();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)] hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                  >
                    <Quote size={14} />
                    <span>Kutip</span>
                  </button>
                )}
                {onFavorite && (
                  <button
                    type="button"
                    onClick={onFavorite}
                    aria-label="Simpan ke Pustaka"
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                      isFavorite
                        ? 'bg-amber-500/12 border-amber-500/30 text-amber-600 dark:text-amber-400'
                        : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-amber-600'
                    )}
                  >
                    <Bookmark size={14} fill={isFavorite ? 'currentColor' : 'none'} />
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
