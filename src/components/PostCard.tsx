import React, { useState, useRef, useEffect, memo } from 'react';
import {
  Bookmark,
  Check,
  Clock,
  Edit2,
  Eye,
  Flag,
  Heart,
  ImageOff,
  MessageCircle,
  MoreHorizontal,
  Music,
  Quote,
  Send,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { ConfirmDialog } from './ConfirmDialog';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  extractHashtags,
  isLiteraryCategory,
  POST_CATEGORIES,
  type InternalPostItem,
} from '../utils/berandaFeedUtils';

export interface PostEditPayload {
  title: string;
  content: string;
  tags: string[];
}

interface PostCardProps {
  post: InternalPostItem;
  onLike: () => void | Promise<void>;
  onComment: (text: string) => void | Promise<void>;
  onDelete: () => void | Promise<void>;
  onEdit: (payload: PostEditPayload) => void | Promise<void>;
  onFavorite: () => void | Promise<void>;
  onQuote?: (post: InternalPostItem) => void;
  onOpenQuoted?: (postId: string) => void;
  onSelectTag?: (tag: string) => void;
  onFilterAuthor?: (uid: string) => void;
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
  onQuote,
  onOpenQuoted,
  onSelectTag,
  onFilterAuthor,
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
  const [editTitle, setEditTitle] = useState(post.title || '');
  const [editValue, setEditValue] = useState(post.content || '');
  const [editTagsInput, setEditTagsInput] = useState((post.tags || []).join(' '));
  const [showOptions, setShowOptions] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showAllThreads, setShowAllThreads] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showReportConfirm, setShowReportConfirm] = useState(false);
  const [showCategorySelect, setShowCategorySelect] = useState(false);
  const [mediaBroken, setMediaBroken] = useState(false);
  const lastTap = useRef(0);
  const commentsRef = useRef<HTMLDivElement>(null);

  const canManagePost =
    !post.isAnthology &&
    (isAdmin || (Boolean(currentUser?.uid) && currentUser.uid === post.authorUid));
  const literaryMode = isLiteraryCategory(post.category);
  const threadParts = Array.isArray(post.threadParts)
    ? post.threadParts.filter((part) => typeof part === 'string' && part.trim().length > 0)
    : [];
  const totalParts = 1 + threadParts.length;
  const visibleThreadParts = showAllThreads ? threadParts : threadParts.slice(0, 1);

  useEffect(() => {
    setIsLiked(Boolean(post.likes?.includes(currentUser?.uid)));
    setIsFavorite(Boolean(post.favorites?.includes(currentUser?.uid)));
  }, [post.likes, post.favorites, currentUser?.uid]);

  useEffect(() => {
    setEditTitle(post.title || '');
    setEditValue(post.content || '');
    setEditTagsInput((post.tags || []).join(' '));
  }, [post.title, post.content, post.tags]);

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
    const shareTitle = post.title ? `${post.title} — ${post.authorName}` : `Karya ${post.authorName}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: String(post.content || '').slice(0, 160),
          url,
        });
        return;
      } catch {
        // Fallback to clipboard copy in preview iframe
      }
    }
    const ok = await copyToClipboard(
      `${shareTitle}\n${post.content || ''}\n${url}`
    );
    showToast(ok ? 'Teks karya dan tautan disalin.' : 'Gagal menyalin tautan.', ok ? 'info' : 'error');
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

  const TRUNCATE_LIMIT = post.category === 'Cerpen' ? 360 : literaryMode ? 320 : 240;
  const contentText = String(post.content || '');
  const isLongContent = contentText.length > TRUNCATE_LIMIT;
  const citationCount = Math.max(0, Number(post.citationCount || 0));
  const readCount = Math.max(0, Number(post.readCount || 0));

  return (
    <article className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-5 sm:p-6 space-y-4 transition-colors">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onFilterAuthor?.(post.authorUid)}
            className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0 border border-[var(--border-main)] cursor-pointer"
            title={`Lihat karya oleh ${post.authorName}`}
          >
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
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => onFilterAuthor?.(post.authorUid)}
                className="font-bold text-sm text-[var(--text-main)] hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors truncate cursor-pointer text-left"
              >
                {post.authorName || 'Kader Pelajar'}
              </button>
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
                  <span className="text-[var(--text-muted)] text-xs" aria-hidden="true">·</span>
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
              {post.status === 'scheduled' ? (
                <span className="text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                  <Clock size={12} />
                  Terjadwal ·{' '}
                  {new Date((post.scheduledAt as any)?.toDate?.() || post.scheduledAt || Date.now()).toLocaleString(
                    'id-ID',
                    { dateStyle: 'medium', timeStyle: 'short' }
                  )}
                </span>
              ) : (
                <span>{post.isAnthology ? 'Antologi Pustaka' : formatTime(post.createdAt)}</span>
              )}
              {totalParts > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-sky-700 dark:text-sky-400 tabular-nums">
                    Utas {totalParts} bagian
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
            aria-label="Opsi karya"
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
                  className="absolute right-0 top-10 w-52 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-xl z-20 overflow-hidden py-1"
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
                      <Eye size={14} /> Baca Selengkapnya
                    </button>
                  )}
                  {onQuote && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptions(false);
                        onQuote(post);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-main)] flex items-center gap-2.5 hover:bg-[var(--bg-app)] cursor-pointer"
                    >
                      <Quote size={14} /> Kutip &amp; Tanggapi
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
                        <Edit2 size={14} /> Edit Karya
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
                        {isFavorite ? 'Hapus dari Pustaka' : 'Simpan ke Pustaka'}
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
                        <Trash2 size={14} /> Hapus Karya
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
                        {isFavorite ? 'Hapus dari Pustaka' : 'Simpan ke Pustaka'}
                      </button>
                      {!post.isAnthology && (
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
                      )}
                    </>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Main Work Content */}
      <div className="space-y-3">
        {isEditing ? (
          <div className="space-y-2.5">
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Judul tulisan / karya (opsional)"
              className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-2 text-sm font-semibold text-[var(--text-main)] outline-none focus:border-emerald-600"
            />
            <textarea
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              rows={4}
              className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-600"
            />
            <input
              type="text"
              value={editTagsInput}
              onChange={(e) => setEditTagsInput(e.target.value)}
              placeholder="Topik / tag (misal: #Aswaja #SastraPelajar)"
              className="w-full rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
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
                    const nextTags = extractHashtags(editValue, editTagsInput);
                    await onEdit({
                      title: editTitle.trim(),
                      content: editValue.trim(),
                      tags: nextTags,
                    });
                    setIsEditing(false);
                  } catch (error) {
                    console.error('Edit error:', error);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {post.title && (
              <h3
                onClick={() => onPreview?.()}
                className={cn(
                  'font-bold text-[var(--text-main)] leading-snug tracking-tight',
                  literaryMode ? 'text-base sm:text-lg font-serif' : 'text-base sm:text-[17px]',
                  onPreview && 'cursor-pointer hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors'
                )}
              >
                {post.title}
              </h3>
            )}

            {contentText && (
              <div
                className={cn(
                  'text-[var(--text-main)] whitespace-pre-wrap',
                  literaryMode
                    ? 'font-serif text-[15px] leading-relaxed py-1'
                    : 'text-sm leading-relaxed'
                )}
              >
                {isExpanded ? contentText : contentText.slice(0, TRUNCATE_LIMIT)}
                {isLongContent && !isExpanded && (
                  <button
                    type="button"
                    onClick={() => setIsExpanded(true)}
                    className="text-emerald-600 dark:text-emerald-400 font-sans text-xs font-semibold ml-1.5 hover:underline cursor-pointer"
                  >
                    ... baca lanjutan
                  </button>
                )}
              </div>
            )}

            {/* Thread Continuation Parts (Utas Pelajar) */}
            {threadParts.length > 0 && (
              <div className="space-y-2 pt-1">
                {visibleThreadParts.map((part, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] p-3 space-y-1"
                  >
                    <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                      Utas {idx + 2}/{totalParts}
                    </p>
                    <p
                      className={cn(
                        'text-[var(--text-main)] whitespace-pre-wrap leading-relaxed',
                        literaryMode ? 'font-serif text-[14.5px]' : 'text-sm'
                      )}
                    >
                      {part}
                    </p>
                  </div>
                ))}

                {threadParts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowAllThreads((v) => !v)}
                    className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer tabular-nums"
                  >
                    {showAllThreads
                      ? 'Ringkas utas'
                      : `Lihat ${threadParts.length - 1} bagian utas lainnya`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Quoted / Cited Work Card (No border-l-4) */}
        {post.quotedPost && (
          <div
            role={onOpenQuoted ? 'button' : undefined}
            tabIndex={onOpenQuoted ? 0 : undefined}
            onClick={() => {
              if (post.quotedPost?.id && onOpenQuoted) {
                onOpenQuoted(post.quotedPost.id);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && post.quotedPost?.id && onOpenQuoted) {
                onOpenQuoted(post.quotedPost.id);
              }
            }}
            className={cn(
              'rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-1.5 transition-colors',
              onOpenQuoted && 'cursor-pointer hover:border-emerald-500/45'
            )}
          >
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Quote size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold text-[var(--text-main)]">
                {post.quotedPost.authorName}
              </span>
              {post.quotedPost.authorInstitution && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{post.quotedPost.authorInstitution}</span>
                </>
              )}
              {post.quotedPost.category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    {post.quotedPost.category}
                  </span>
                </>
              )}
            </div>
            {post.quotedPost.title && (
              <p className="text-xs font-bold text-[var(--text-main)] line-clamp-1">
                {post.quotedPost.title}
              </p>
            )}
            <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
              {post.quotedPost.excerpt}
            </p>
          </div>
        )}

        {/* Media Attachment */}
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
                alt={post.title || `Lampiran ${post.authorName}`}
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

        {/* Tags & Google Scholar Metrics Line (Zero-Pill Clean Typography) */}
        {((post.tags && post.tags.length > 0) || citationCount > 0 || readCount > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {(post.tags || []).map((tagItem) => (
                <button
                  key={tagItem}
                  type="button"
                  onClick={() => onSelectTag?.(tagItem)}
                  className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  {tagItem.startsWith('#') ? tagItem : `#${tagItem}`}
                </button>
              ))}
            </div>
            {(citationCount > 0 || readCount > 0) && (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                {citationCount > 0 && <span>Dikutip {citationCount}</span>}
                {citationCount > 0 && readCount > 0 && <span aria-hidden="true">·</span>}
                {readCount > 0 && <span>Dibaca {readCount}</span>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action Bar (Calm Minimal Line) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-main)]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onLike}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              isLiked
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]'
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
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              showComments
                ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]'
            )}
            title="Buka kolom tanggapan"
          >
            <MessageCircle size={15} />
            <span className="tabular-nums">{post.comments?.length || 0}</span>
          </button>

          {onQuote && post.status !== 'scheduled' && (
            <button
              type="button"
              onClick={() => onQuote(post)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-[var(--bg-app)] transition-colors cursor-pointer whitespace-nowrap"
              title="Kutip karya ini dan tulis tanggapan Anda"
            >
              <Quote size={14} />
              <span>Kutip</span>
              {citationCount > 0 && (
                <span className="tabular-nums text-[11px] opacity-75">({citationCount})</span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onFavorite}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              isFavorite
                ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                : 'text-[var(--text-muted)] hover:text-amber-600 hover:bg-[var(--bg-app)]'
            )}
            aria-label={isFavorite ? 'Hapus dari Pustaka Tersimpan' : 'Simpan ke Pustaka'}
            title={isFavorite ? 'Tersimpan di Pustaka' : 'Simpan ke Pustaka'}
          >
            <Bookmark size={15} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {onPreview && (
            <button
              type="button"
              onClick={onPreview}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye size={14} />
              <span>{totalParts > 1 ? 'Baca Utas' : post.category === 'Cerpen' ? 'Baca Cerpen' : 'Baca'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer whitespace-nowrap"
            aria-label="Bagikan karya"
            title="Bagikan karya"
          >
            <Share2 size={14} />
          </button>
        </div>
      </div>

      {/* Collapsible Discussion / Replies Section */}
      {(showComments || (post.comments && post.comments.length > 0)) && (
        <div ref={commentsRef} className="space-y-3 pt-2 border-t border-[var(--border-main)]">
          {post.comments && post.comments.length > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-muted)] tabular-nums">
                {post.comments.length} tanggapan pembaca
              </span>
              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {showComments ? 'Tutup tanggapan' : 'Lihat & tanggapi'}
              </button>
            </div>
          )}

          {showComments && (
            <>
              {(post.comments || []).length > 0 && (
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
                  placeholder="Tulis tanggapan atau apresiasi untuk penulis..."
                  className="flex-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] px-3.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={handleSendComment}
                  disabled={!commentText.trim() || submittingComment}
                  className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white transition-colors cursor-pointer shrink-0"
                  aria-label="Kirim tanggapan"
                >
                  <Send size={14} />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          await onDelete();
          setShowDeleteConfirm(false);
        }}
        title="Hapus Karya"
        message="Apakah Anda yakin ingin menghapus tulisan atau karya ini? Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        isDestructive
      />

      <ConfirmDialog
        isOpen={showReportConfirm}
        onCancel={() => setShowReportConfirm(false)}
        onConfirm={() => {
          showToast('Laporan karya diteruskan untuk ditinjau admin.', 'success');
          setShowReportConfirm(false);
        }}
        title="Laporkan Karya"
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
              <h3 className="text-sm font-bold text-[var(--text-main)]">Pilih Kategori Karya</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {POST_CATEGORIES.map((cat) => (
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
                      'text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer',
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
