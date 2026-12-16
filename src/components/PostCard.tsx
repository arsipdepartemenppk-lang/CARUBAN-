import React, { useState, useRef, useEffect, memo } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  MoreHorizontal,
  Trash2,
  Edit2,
  Check,
  Clock,
  Music,
  Flag,
  Tag,
  Star,
  Bookmark,
  Send,
  ImageOff,
  Eye,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { ConfirmDialog } from './ConfirmDialog';
import { copyToClipboard } from '../utils/clipboardUtils';

interface PostCardProps {
  post: any;
  onLike: () => void | Promise<void>;
  onComment: (text: string) => void | Promise<void>;
  onDelete: () => void | Promise<void>;
  onEdit: (newContent: string) => void | Promise<void>;
  onFavorite: () => void | Promise<void>;
  onUpdateCategory?: (category: string) => void | Promise<void>;
  onPreview?: () => void;
  currentUser: any;
  isDark: boolean;
  isAdmin?: boolean;
}

const PostCardComponent: React.FC<PostCardProps> = ({
  post,
  onLike,
  onComment,
  onDelete,
  onEdit,
  onFavorite,
  onUpdateCategory,
  onPreview,
  currentUser,
  isDark,
  isAdmin = false,
}) => {
  const { showToast } = useToast();
  const [isLiked, setIsLiked] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [showHeart, setShowHeart] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(post.content || '');
  const [showOptions, setShowOptions] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showReportConfirm, setShowReportConfirm] = useState(false);
  const [showCategorySelect, setShowCategorySelect] = useState(false);
  const [mediaBroken, setMediaBroken] = useState(false);
  const lastTap = useRef(0);
  const commentsRef = useRef<HTMLDivElement>(null);

  const CATEGORIES = ['Informasi', 'Kegiatan', 'Diskusi', 'Lainnya'];
  const canManagePost = isAdmin || (Boolean(currentUser?.uid) && currentUser.uid === post.authorUid);

  useEffect(() => {
    setIsLiked(Boolean(post.likes?.includes(currentUser?.uid)));
    setIsFavorite(Boolean(post.favorites?.includes(currentUser?.uid)));
  }, [post.likes, post.favorites, currentUser?.uid]);

  useEffect(() => {
    setEditValue(post.content || '');
  }, [post.content]);

  const handleTap = async () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (!isLiked) {
        try {
          await onLike();
          setShowHeart(true);
          setTimeout(() => setShowHeart(false), 900);
        } catch (error) {
          console.error('Like error:', error);
        }
      }
    }
    lastTap.current = now;
  };

  const handleShare = async () => {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Kiriman ${post.authorName} · Caruban Core`,
          text: String(post.content || '').slice(0, 140),
          url,
        });
        return;
      } catch {
        // User cancelled or share unsupported in iframe -> fall back to clipboard
      }
    }
    const ok = await copyToClipboard(`${post.authorName}: ${post.content}\n${url}`);
    showToast(ok ? 'Teks dan tautan disalin.' : 'Gagal menyalin tautan.', ok ? 'info' : 'error');
  };

  const formatTime = (dateStr: string) => {
    try {
      return formatDistanceToNow(new Date(dateStr), { addSuffix: true, locale: id });
    } catch {
      return 'Baru saja';
    }
  };

  const handleSendComment = async () => {
    const clean = commentText.trim();
    if (!clean || submittingComment) return;
    setSubmittingComment(true);
    try {
      await onComment(clean);
      setCommentText('');
      if (!showComments) setShowComments(true);
    } catch (error) {
      console.error('Comment error:', error);
    } finally {
      setSubmittingComment(false);
    }
  };

  const TRUNCATE_LIMIT = 200;
  const contentText = String(post.content || '');
  const isLongContent = contentText.length > TRUNCATE_LIMIT;

  return (
    <article className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-4 sm:p-5 space-y-3.5 transition-colors">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0 border border-[var(--border-main)]">
            {post.authorPhoto ? (
              <img
                src={post.authorPhoto}
                alt={post.authorName}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              post.authorName?.charAt(0).toUpperCase() || 'K'
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h4 className="font-bold text-sm text-[var(--text-main)] truncate">
                {post.authorName || 'Kader Pelajar'}
              </h4>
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
              {post.status === 'scheduled' ? (
                <span className="text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                  <Clock size={12} />
                  Terjadwal ·{' '}
                  {new Date(post.scheduledAt?.toDate?.() || post.scheduledAt).toLocaleString(
                    'id-ID',
                    { dateStyle: 'medium', timeStyle: 'short' }
                  )}
                </span>
              ) : (
                <span>{formatTime(post.createdAt)}</span>
              )}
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

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
            aria-label="Opsi kiriman"
          >
            <MoreHorizontal size={18} />
          </button>

          <AnimatePresence>
            {showOptions && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowOptions(false)} />
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-10 w-48 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-xl z-20 overflow-hidden py-1"
                >
                  {onPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptions(false);
                        onPreview();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                    >
                      <Eye size={14} /> Pratinjau Kiriman
                    </button>
                  )}
                  {canManagePost ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditing(true);
                          setShowOptions(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                      >
                        <Edit2 size={14} /> Edit Kiriman
                      </button>
                      {onUpdateCategory && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowCategorySelect(true);
                            setShowOptions(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                        >
                          <Tag size={14} /> Ubah Kategori
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await onFavorite();
                          setShowOptions(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                      >
                        <Bookmark size={14} />{' '}
                        {isFavorite ? 'Hapus dari Bintang' : 'Tandai Bintang'}
                      </button>
                      {post.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowDeleteConfirm(true);
                            setShowOptions(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-2.5 hover:bg-amber-500/10 cursor-pointer"
                        >
                          <Clock size={14} /> Batalkan Jadwal
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirm(true);
                          setShowOptions(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2.5 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 size={14} /> Hapus Kiriman
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await onFavorite();
                          setShowOptions(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                      >
                        <Bookmark size={14} />{' '}
                        {isFavorite ? 'Hapus dari Bintang' : 'Tandai Bintang'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowReportConfirm(true);
                          setShowOptions(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                      >
                        <Flag size={14} /> Laporkan
                      </button>
                    </>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Content */}
      <div className="space-y-3">
        {isEditing ? (
          <div className="space-y-2.5">
            <textarea
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              rows={3}
              className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await onEdit(editValue);
                    setIsEditing(false);
                  } catch (error) {
                    console.error('Edit error:', error);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </div>
        ) : (
          contentText && (
            <p className="text-sm text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">
              {isExpanded ? contentText : contentText.slice(0, TRUNCATE_LIMIT)}
              {isLongContent && !isExpanded && (
                <button
                  type="button"
                  onClick={() => setIsExpanded(true)}
                  className="text-emerald-600 dark:text-emerald-400 font-semibold ml-1 hover:underline cursor-pointer"
                >
                  ... selengkapnya
                </button>
              )}
            </p>
          )
        )}

        {post.mediaUrl && (
          <div
            onClick={handleTap}
            className="relative rounded-xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-app)] cursor-pointer"
          >
            {mediaBroken ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
                <ImageOff size={24} />
                <span className="text-xs">Lampiran foto tidak dapat dimuat</span>
              </div>
            ) : post.mediaType === 'video' ? (
              <video
                src={post.mediaUrl}
                className="w-full h-auto max-h-[460px] object-contain bg-black"
                controls
                playsInline
                onError={() => setMediaBroken(true)}
              />
            ) : post.mediaType === 'audio' ? (
              <div className="p-5 flex flex-col items-center gap-3">
                <Music size={28} className="text-emerald-600 dark:text-emerald-400" />
                <audio src={post.mediaUrl} controls className="w-full" />
              </div>
            ) : (
              <img
                src={post.mediaUrl}
                alt={`Dokumentasi ${post.authorName}`}
                className="w-full h-auto max-h-[500px] object-cover"
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setMediaBroken(true)}
              />
            )}

            {onPreview && !mediaBroken && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPreview();
                }}
                className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white text-[11px] font-semibold backdrop-blur-sm transition-colors cursor-pointer"
              >
                <Eye size={13} />
                <span>Pratinjau</span>
              </button>
            )}

            <AnimatePresence>
              {showHeart && (
                <motion.div
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1.25, opacity: 1 }}
                  exit={{ scale: 0.8, opacity: 0 }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                >
                  <Heart size={64} fill="#10b981" className="text-emerald-500 drop-shadow-xl" />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Action Bar */}
      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-main)]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onLike}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              isLiked
                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
            <span className="tabular-nums">{post.likes?.length || 0}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !showComments;
              setShowComments(next);
              if (next) {
                setTimeout(() => {
                  commentsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }, 80);
              }
            }}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              showComments
                ? 'bg-sky-500/12 border-sky-500/30 text-sky-700 dark:text-sky-400'
                : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <MessageCircle size={15} />
            <span className="tabular-nums">{post.comments?.length || 0}</span>
          </button>

          <button
            type="button"
            onClick={onFavorite}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              isFavorite
                ? 'bg-amber-500/12 border-amber-500/30 text-amber-600 dark:text-amber-400'
                : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-amber-600'
            )}
            aria-label="Tandai Bintang"
          >
            <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {onPreview && (
            <button
              type="button"
              onClick={onPreview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye size={14} />
              <span className="hidden sm:inline">Pratinjau</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Share2 size={14} />
            <span className="hidden sm:inline">Bagikan</span>
          </button>
        </div>
      </div>

      {/* Comments Section */}
      <div ref={commentsRef} className="space-y-3 pt-2 border-t border-[var(--border-main)]">
        {post.comments?.length > 0 && (
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-muted)] tabular-nums">
              {post.comments.length} komentar
            </span>
            <button
              type="button"
              onClick={() => setShowComments((v) => !v)}
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {showComments ? 'Sembunyikan' : 'Lihat komentar'}
            </button>
          </div>
        )}

        {showComments && (post.comments || []).length > 0 && (
          <div className="space-y-2.5">
            {(post.comments || []).map((comment: any, idx: number) => (
              <div key={idx} className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                  {comment.userPhoto ? (
                    <img
                      src={comment.userPhoto}
                      alt={comment.userName}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    comment.userName?.charAt(0).toUpperCase() || 'K'
                  )}
                </div>
                <div className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-main)]">
                      {comment.userName}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {formatTime(comment.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-main)] mt-0.5 leading-relaxed">
                    {comment.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSendComment();
              }
            }}
            placeholder="Tulis komentar..."
            className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
          />
          <button
            type="button"
            onClick={handleSendComment}
            disabled={!commentText.trim() || submittingComment}
            className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white transition-colors cursor-pointer shrink-0"
            aria-label="Kirim komentar"
          >
            <Send size={14} />
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          await onDelete();
          setShowDeleteConfirm(false);
        }}
        title="Hapus Kiriman"
        message="Apakah Anda yakin ingin menghapus kiriman ini? Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        isDestructive
      />

      <ConfirmDialog
        isOpen={showReportConfirm}
        onCancel={() => setShowReportConfirm(false)}
        onConfirm={() => {
          showToast('Laporan kiriman diteruskan untuk ditinjau admin.', 'success');
          setShowReportConfirm(false);
        }}
        title="Laporkan Kiriman"
        message="Apakah Anda yakin ingin melaporkan kiriman ini kepada admin?"
        confirmLabel="Laporkan"
      />

      <AnimatePresence>
        {showCategorySelect && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setShowCategorySelect(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className={cn(
                'relative w-full max-w-xs rounded-2xl p-5 border shadow-2xl space-y-3',
                isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-slate-200'
              )}
            >
              <h3 className="text-sm font-bold text-[var(--text-main)]">Pilih Kategori Kiriman</h3>
              <div className="space-y-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={async () => {
                      if (onUpdateCategory) {
                        await onUpdateCategory(cat);
                        setShowCategorySelect(false);
                      }
                    }}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer',
                      post.category === cat
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-app)] text-[var(--text-main)] hover:border-emerald-500/40'
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowCategorySelect(false)}
                className="w-full py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </article>
  );
};

export const PostCard = memo(PostCardComponent);
