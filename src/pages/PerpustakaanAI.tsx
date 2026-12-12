import React, { Suspense, useState, useRef, useEffect, useMemo, useDeferredValue } from 'react';
import { useSearchParams } from 'react-router-dom';
import { lazyWithRetry } from '../components/LazyRoute';
import {
  Send,
  BookOpen,
  Trash2,
  Search,
  CheckCircle,
  ChevronRight,
  ChevronLeft,
  X,
  MessageSquareText,
  BookOpenCheck,
  RefreshCw,
  ExternalLink,
  FolderOpen,
  Download,
  AlertCircle,
  Loader2,
  Star,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import ReactMarkdown from 'react-markdown';
import { useFavorites } from '../hooks/useFavorites';
import { useToast } from '../components/Toast';
import { authFetch } from '../utils/authFetch';
import { downloadBookPdfWithFallback } from '../utils/archivePdfLoader';
import { buildFavoriteRoute } from '../utils/favoriteNavigation';

import {
  DIGITAL_BOOKS,
  DigitalBook,
  fetchPublic10kBooks,
  type BookCategory,
} from '../data/perpustakaanData';
const PdfBookReader = lazyWithRetry(() => import('../components/PdfBookReader'));
import {
  DRIVE_LIBRARY_FOLDER_URL,
  clearDriveAccessToken,
  connectGoogleDrive,
  downloadDriveBookFile,
  fetchDriveBookPayload,
  fetchDriveLibraryBooks,
  fetchPublicDriveLibraryBooks,
  getDriveAccessToken,
  getDriveReaderFormat,
  initDriveAuth,
  isDriveBookPdfReadable,
  type DriveLibraryResult,
} from '../services/googleDriveLibrary';

interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
  sources?: { title: string; uri: string; type?: 'official' | 'web' }[];
  verified?: boolean;
}

const LOCAL_SHELVES: {
  key: string;
  heading: string;
}[] = [
  { key: 'Rak Pedoman Organisasi', heading: 'Rak Pedoman Organisasi' },
  { key: 'Rak Kaderisasi & Organisasi Pelajar NU', heading: 'Rak Kaderisasi & Organisasi Pelajar NU' },
  { key: 'Rak Khazanah Aswaja', heading: 'Rak Khazanah Aswaja (Koleksi Utama)' },
  { key: 'Rak Sejarah Nasional & Nusantara', heading: 'Rak Sejarah Nasional & Nusantara' },
  { key: 'Rak Sejarah Islam & Peradaban Dunia', heading: 'Rak Sejarah Islam & Peradaban Dunia' },
  { key: 'Rak Kitab Pesantren & Perbandingan Madzhab', heading: 'Rak Kitab Pesantren & Perbandingan Madzhab' },
  { key: "Rak Sejarah Kenabian & Isra'iliyyat", heading: "Rak Sejarah Kenabian, Isra'iliyyat & Para Utusan" },
  { key: 'Rak Pemikiran Para Filsuf Islam', heading: 'Rak Pemikiran Para Filsuf Islam' },
  { key: 'Rak Khazanah Aswaja & Fikih Pesantren', heading: 'Rak Khazanah Aswaja & Fikih Pesantren' },
  { key: 'Rak Karya Ulama & Tokoh NU', heading: 'Rak Karya Ulama & Tokoh NU' },
  { key: 'Rak Pemikiran Islam Nusantara & Kebangsaan', heading: 'Rak Pemikiran Islam Nusantara & Kebangsaan' },
  { key: 'Rak Akhlak, Tafsir & Literasi Pelajar', heading: 'Rak Akhlak, Tafsir & Literasi Pelajar' },
  { key: 'Rak Sains, Sastra & Literasi Umum', heading: 'Rak Sains, Sastra & Literasi Umum' },
];

const CATEGORY_FILTERS: readonly ('Semua' | 'Favorite' | BookCategory)[] = [
  'Semua',
  'Favorite',
  'Koleksi Google Drive',
  'Pedoman IPNU',
  'Pedoman IPPNU',
  'Khazanah Aswaja',
  'Sejarah & Tokoh NU',
  'Sejarah Nasional & Nusantara',
  'Sejarah Islam & Peradaban',
  'Sejarah Dunia & Peradaban',
  'Kitab Pesantren',
  'Perbandingan Madzhab',
  "Sejarah Kenabian & Isra'iliyyat",
  'Pemikiran Filsuf Islam',
  'Fikih, Akhlak & Pendidikan',
  'Sains, Sastra & Literasi Umum',
];

const GoogleSignInButton: React.FC<{
  onClick: () => void;
  loading?: boolean;
  label?: string;
}> = ({ onClick, loading = false, label = 'Sign in with Google' }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={loading}
    className="inline-flex items-center justify-center gap-3 h-10 px-4 rounded-md bg-white hover:bg-zinc-100 active:bg-zinc-200 text-[#1f1f1f] border border-[#747775]/40 text-sm font-medium shadow-sm transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
  >
    {loading ? (
      <Loader2 size={18} className="animate-spin text-zinc-700" />
    ) : (
      <svg
        width="18"
        height="18"
        viewBox="0 0 48 48"
        aria-hidden="true"
        className="shrink-0 block"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    )}
    <span>{loading ? 'Menghubungkan...' : label}</span>
  </button>
);

const MessageBubble = React.memo(({ msg }: { msg: ChatMessage }) => (
  <motion.div
    initial={{ opacity: 0, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.16 }}
    className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}
  >
    <div
      className={cn(
        'max-w-[85%] sm:max-w-[78%] px-4 py-3.5 rounded-2xl text-sm leading-relaxed',
        msg.role === 'user'
          ? 'bg-emerald-600 text-white rounded-br-sm'
          : 'bg-white dark:bg-zinc-900/90 text-slate-800 dark:text-zinc-100 border border-slate-200 dark:border-white/[0.06] shadow-sm dark:shadow-none rounded-bl-sm'
      )}
    >
      {msg.role === 'ai' && msg.verified && (
        <div className="flex items-center gap-1.5 mb-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle size={13} />
          <span>Respon Terverifikasi Pustaka</span>
        </div>
      )}

      <div className="prose prose-slate dark:prose-invert prose-sm max-w-none prose-p:my-2 prose-headings:font-semibold prose-a:text-emerald-600 dark:prose-a:text-emerald-400">
        <ReactMarkdown>{msg.text}</ReactMarkdown>
      </div>

      {msg.sources && msg.sources.length > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/[0.06] space-y-1.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Sumber Referensi</p>
          <div className="flex flex-col gap-1.5">
            {msg.sources.map((source, idx) =>
              source.uri && /^https?:\/\//i.test(source.uri) ? (
                <a
                  key={idx}
                  href={source.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300 flex items-center gap-2 transition-colors truncate"
                >
                  <BookOpen size={12} className="shrink-0 opacity-80" />
                  <span className="truncate flex-1">{source.title}</span>
                  {source.type === 'official' && (
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">Resmi</span>
                  )}
                </a>
              ) : (
                <div
                  key={idx}
                  className="text-xs text-slate-700 dark:text-zinc-300 flex items-center gap-2 truncate"
                >
                  <BookOpen size={12} className="shrink-0 opacity-80 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate flex-1">{source.title}</span>
                  {source.type === 'official' && (
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">Resmi</span>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  </motion.div>
));

const BookShelfCard: React.FC<{
  book: DigitalBook;
  onSelect: (book: DigitalBook) => void;
  fullWidth?: boolean;
  isStarred?: boolean;
  onToggleStar?: (book: DigitalBook) => void;
}> = ({ book, onSelect, fullWidth = false, isStarred = false, onToggleStar }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [book.coverImage]);

  return (
    <div
      className={cn(
        'group relative',
        fullWidth ? 'w-full' : 'w-40 sm:w-44 shrink-0 snap-start'
      )}
    >
      {onToggleStar && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar(book);
          }}
          title={isStarred ? 'Hapus dari Favorite' : 'Simpan ke Favorite'}
          aria-label={isStarred ? 'Hapus dari Favorite' : 'Simpan ke Favorite'}
          className={cn(
            'absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-all cursor-pointer shadow-sm',
            isStarred
              ? 'bg-amber-500/90 text-white border-amber-300 opacity-100'
              : 'bg-zinc-950/60 text-zinc-200 border-white/15 opacity-80 group-hover:opacity-100 hover:bg-amber-500 hover:text-white hover:border-amber-300'
          )}
        >
          <Star size={14} className={cn(isStarred && 'fill-white')} />
        </button>
      )}

      <button
        type="button"
        onClick={() => onSelect(book)}
        className="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 rounded-xl cursor-pointer"
      >
        <div className="relative aspect-[3/4] w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-zinc-950 border border-slate-200/90 dark:border-white/[0.08] p-1.5 flex items-center justify-center shadow-md shadow-slate-900/10 dark:shadow-xl dark:shadow-black/60 transition-transform duration-300 ease-out group-hover:scale-[1.03] group-hover:-translate-y-1">
          {!imgError && book.coverImage ? (
            <img
              src={book.coverImage}
              alt={`Sampul ${book.title}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="max-w-full max-h-full w-auto h-auto object-contain rounded-sm transition-opacity duration-300"
            />
          ) : (
            <div
              className={cn(
                'w-full h-full rounded-lg bg-gradient-to-br flex flex-col justify-between p-3.5',
                book.coverGradient
              )}
            >
              <BookOpen size={20} className="text-zinc-200/80" />
              <span className="text-xs font-medium text-zinc-100 line-clamp-4 leading-relaxed">
                {book.title}
              </span>
            </div>
          )}

          {/* Realistic subtle book spine crease & highlight without obscuring cover artwork */}
          <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/15 dark:from-black/40 via-black/5 dark:via-black/10 to-transparent pointer-events-none" />
          <div className="absolute inset-0 ring-1 ring-inset ring-black/5 dark:ring-white/10 rounded-xl pointer-events-none" />
        </div>

        <h3 className="mt-2.5 text-sm font-medium text-slate-900 dark:text-zinc-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-300 leading-snug line-clamp-2 transition-colors">
          {book.title}
        </h3>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400 truncate">
          {book.sourceType === 'gdrive' && book.subtitle ? book.subtitle : book.category}
        </p>
      </button>
    </div>
  );
};

const ShelfCarousel: React.FC<{
  title: string;
  books: DigitalBook[];
  onSelectBook: (book: DigitalBook) => void;
  isBookStarred?: (bookId: string) => boolean;
  onToggleStarBook?: (book: DigitalBook) => void;
}> = ({ title, books, onSelectBook, isBookStarred, onToggleStarBook }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [gridPage, setGridPage] = useState(1);

  const SHELF_GRID_PAGE_SIZE = 30;
  const ROW_PREVIEW_LIMIT = 24;

  if (books.length === 0) return null;

  const totalGridPages = Math.max(1, Math.ceil(books.length / SHELF_GRID_PAGE_SIZE));
  const safeGridPage = Math.min(gridPage, totalGridPages);
  const visibleRowBooks = books.slice(0, ROW_PREVIEW_LIMIT);
  const visibleGridBooks = books.slice(
    (safeGridPage - 1) * SHELF_GRID_PAGE_SIZE,
    safeGridPage * SHELF_GRID_PAGE_SIZE
  );

  const scrollRow = (direction: 'left' | 'right') => {
    if (!rowRef.current) return;
    const distance = direction === 'left' ? -340 : 340;
    rowRef.current.scrollBy({ left: distance, behavior: 'smooth' });
  };

  return (
    <section className="space-y-3.5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
            {title}
          </h2>
          <span className="text-xs text-slate-500 dark:text-zinc-500 tabular-nums shrink-0">
            {books.length.toLocaleString('id-ID')} buku
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {books.length > 4 && (
            <button
              type="button"
              onClick={() => {
                setExpanded((v) => !v);
                setGridPage(1);
              }}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-transparent text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap cursor-pointer"
            >
              {expanded
                ? 'Mode Baris'
                : books.length > ROW_PREVIEW_LIMIT
                ? `Lihat Semua (${books.length.toLocaleString('id-ID')})`
                : 'Lihat Grid'}
            </button>
          )}
          {!expanded && (
            <div className="hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollRow('left')}
                aria-label={`Geser kiri ${title}`}
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => scrollRow('right')}
                aria-label={`Geser kanan ${title}`}
                className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </div>
      </div>

      {expanded ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-6">
            {visibleGridBooks.map((book) => (
              <BookShelfCard
                key={book.id}
                book={book}
                onSelect={onSelectBook}
                fullWidth
                isStarred={isBookStarred?.(book.id)}
                onToggleStar={onToggleStarBook}
              />
            ))}
          </div>

          {totalGridPages > 1 && (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
              <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                Halaman {safeGridPage.toLocaleString('id-ID')} dari{' '}
                {totalGridPages.toLocaleString('id-ID')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeGridPage <= 1}
                  onClick={() => setGridPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={safeGridPage >= totalGridPages}
                  onClick={() => setGridPage((p) => Math.min(totalGridPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          ref={rowRef}
          className="flex gap-4 sm:gap-5 overflow-x-auto pb-2 scroll-smooth snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {visibleRowBooks.map((book) => (
            <BookShelfCard
              key={book.id}
              book={book}
              onSelect={onSelectBook}
              isStarred={isBookStarred?.(book.id)}
              onToggleStar={onToggleStarBook}
            />
          ))}
        </div>
      )}
    </section>
  );
};

type SapaanMode = 'Rekan/Rekanita' | 'Rekan' | 'Rekanita';

const buildCatalogSummary = (
  extraDriveBooks: DigitalBook[] = [],
  totalArchiveCount = DIGITAL_BOOKS.length
) => {
  const coreAndCurated = [...extraDriveBooks.slice(0, 15), ...DIGITAL_BOOKS.slice(0, 30)]
    .map((b) => `- [${b.shelf}] "${b.title}" (${b.category})`)
    .join('\n');
  return `${coreAndCurated}\n\n(Total katalog perpustakaan: ${totalArchiveCount.toLocaleString('id-ID')} koleksi buku & arsip digital.)`;
};

const retrieveRelevantChapters = (
  userMsg: string,
  extraDriveBooks: DigitalBook[] = [],
  allCatalogBooks: DigitalBook[] = DIGITAL_BOOKS
) => {
  const normalizedQuery = userMsg.toLowerCase();
  const terms = normalizedQuery
    .split(/\W+/)
    .filter((w) => w.length >= 2);

  const scored: {
    score: number;
    book: DigitalBook;
    chapterTitle: string;
    content: string;
  }[] = [];

  for (const book of [...extraDriveBooks, ...allCatalogBooks]) {
    if (book.chapters.length === 0) {
      const quickMeta = `${book.title} ${book.author} ${book.category} ${book.description || ''}`.toLowerCase();
      let score = 0;
      if (quickMeta.includes(normalizedQuery)) score += 6;
      for (const term of terms) {
        if (quickMeta.includes(term)) score += 2;
      }
      if (score > 0) {
        scored.push({
          score,
          book,
          chapterTitle: book.shelf,
          content: `${book.description}${book.driveWebViewLink ? ` (Tautan: ${book.driveWebViewLink})` : ''}`,
        });
      }
      continue;
    }

    const bookMeta = `${book.title} ${book.subtitle || ''} ${book.category} ${book.shelf} ${book.description}`.toLowerCase();
    for (const ch of book.chapters) {
      const chText = `${ch.title} ${ch.subtitle || ''} ${ch.content}`.toLowerCase();
      let score = 0;

      if (bookMeta.includes(normalizedQuery)) score += 6;
      if (chText.includes(normalizedQuery)) score += 8;

      for (const term of terms) {
        if (bookMeta.includes(term)) score += 2;
        if (ch.title.toLowerCase().includes(term)) score += 3;
        if (ch.content.toLowerCase().includes(term)) score += 1;
      }

      if (score > 0) {
        scored.push({
          score,
          book,
          chapterTitle: ch.title,
          content: ch.content,
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 5);

  const relevantContext: string[] = [];
  const internalSources: { title: string; uri: string; type: 'official' }[] = [];

  for (const item of top) {
    const snippet =
      item.content.length > 1200 ? item.content.slice(0, 1200) + '...' : item.content;
    relevantContext.push(
      `[RAK: ${item.book.shelf} | BUKU: ${item.book.title} | BAB: ${item.chapterTitle}]\n${snippet}`
    );
    if (!internalSources.some((s) => s.title === item.book.title)) {
      internalSources.push({
        title: item.book.title,
        uri: item.book.sourceUrl || '#',
        type: 'official',
      });
    }
  }

  return { relevantContext, internalSources };
};

const CATALOG_PAGE_SIZE = 40;

const PerpustakaanAI: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const { favorites, isFavorite, toggleFavorite } = useFavorites();
  const [activeTab, setActiveTab] = useState<'koleksi' | 'chat'>('koleksi');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | 'Favorite' | BookCategory>('Semua');
  const [sapaanMode, setSapaanMode] = useState<SapaanMode>('Rekan/Rekanita');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchDoc, setSearchDoc] = useState('');
  const deferredSearchDoc = useDeferredValue(searchDoc);
  const [catalogPage, setCatalogPage] = useState(1);
  const [public10kBooks, setPublic10kBooks] = useState<DigitalBook[]>([]);
  const [loadingPublic10k, setLoadingPublic10k] = useState(true);
  const [selectedBook, setSelectedBook] = useState<DigitalBook | null>(null);
  const [nonPdfBook, setNonPdfBook] = useState<DigitalBook | null>(null);
  const [downloadingNonPdf, setDownloadingNonPdf] = useState(false);
  const handledOpenBookIdRef = useRef<string | null>(null);

  // Google Drive Library state (access token cached in memory only)
  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveAccessToken());
  const [driveConnectedEmail, setDriveConnectedEmail] = useState<string | null>(null);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveData, setDriveData] = useState<DriveLibraryResult | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const DRIVE_CATALOG_CACHE_KEY = 'caruban_drive_catalog_cache_v1';

  const loadPublicDriveBooks = async (forceRefresh = false) => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        try {
          const cached = localStorage.getItem(DRIVE_CATALOG_CACHE_KEY);
          if (cached) {
            setDriveData(JSON.parse(cached));
          }
        } catch {
          // Ignore
        }
        return;
      }
      const result = await fetchPublicDriveLibraryBooks(forceRefresh);
      setDriveData(result);
      try {
        localStorage.setItem(DRIVE_CATALOG_CACHE_KEY, JSON.stringify(result));
      } catch {
        // Ignore storage quota
      }
    } catch (err: unknown) {
      try {
        const cached = localStorage.getItem(DRIVE_CATALOG_CACHE_KEY);
        if (cached) {
          setDriveData(JSON.parse(cached));
          return;
        }
      } catch {
        // Ignore
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      const msg = err instanceof Error ? err.message : '';
      setDriveError(msg || 'Gagal memuat koleksi ebook dari Google Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  const loadDriveBooks = async (tokenToUse: string) => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      const result = await fetchDriveLibraryBooks(tokenToUse);
      setDriveData(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_UNAUTHORIZED') {
        clearDriveAccessToken();
        setDriveToken(null);
        await loadPublicDriveBooks(true);
      } else if (msg.startsWith('DRIVE_ACCESS_ERROR:')) {
        const detail = msg.replace('DRIVE_ACCESS_ERROR:', '');
        setDriveError(
          `Akun Google ini belum memiliki akses ke folder perpustakaan (${detail}). Pastikan Anda login dengan akun yang diberi akses atau folder telah dibagikan.`
        );
      } else {
        setDriveError(msg || 'Gagal memuat koleksi ebook dari Google Drive.');
      }
    } finally {
      setDriveLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoadingPublic10k(true);
    fetchPublic10kBooks()
      .then((books) => {
        if (active) setPublic10kBooks(books);
      })
      .catch(() => {
        // Keep base 159 curated books even if static JSON fails
      })
      .finally(() => {
        if (active) setLoadingPublic10k(false);
      });

    // Load public Drive library immediately on mount so full source ebooks are ready
    loadPublicDriveBooks(false);

    const unsub = initDriveAuth(
      (user, token) => {
        setDriveToken(token);
        setDriveConnectedEmail(user.email);
      },
      () => {
        setDriveToken(null);
        setDriveConnectedEmail(null);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (driveToken) {
      loadDriveBooks(driveToken);
    }
  }, [driveToken]);

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    setDriveError(null);
    try {
      const { user, accessToken } = await connectGoogleDrive();
      setDriveToken(accessToken);
      setDriveConnectedEmail(user.email);
      await loadDriveBooks(accessToken);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user')) {
        setDriveError(msg);
      }
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleSend = async (message: string = input) => {
    if (!message.trim() || loading) return;
    const userMsg = message.trim();
    const isFirstTurn = messages.length === 0;
    const conversationHistory = messages
      .filter((m) => m.text.trim().length > 0)
      .slice(-8)
      .map((m) => ({
        role: m.role === 'ai' ? 'model' : 'user',
        text: m.text,
      }));

    setInput('');
    setActiveTab('chat');

    setMessages((prev) => [...prev, { role: 'user', text: userMsg }, { role: 'ai', text: '' }]);
    setLoading(true);

    const driveBooksList = driveData?.books || [];
    const { relevantContext, internalSources } = retrieveRelevantChapters(
      userMsg,
      driveBooksList,
      allLocalBooks
    );
    const catalogIndex = buildCatalogSummary(driveBooksList, allLocalBooks.length);

    const contextStr =
      relevantContext.length > 0
        ? `\n\nKUTIPAN DOKUMEN RESMI RELEVAN DARI PUSTAKA INTERNAL:\n${relevantContext.join('\n\n')}`
        : '\n\n(Tidak ditemukan kutipan langsung dari bab buku internal untuk kata kunci ini.)';

    const greetingRule = isFirstTurn
      ? `INI ADALAH PERCAKAPAN PERTAMA: Wajib buka jawabanmu dengan salam khas "Assalamu'alaikum warahmatullahi wabarakatuh. Salam Belajar, Berjuang, Bertaqwa." diikuti sapaan "${sapaanMode}".`
      : `INI ADALAH PERCAKAPAN LANJUTAN: Langsung sapa dengan "${sapaanMode}" secara sopan dan ringkas tanpa mengulang salam pembuka panjang.`;

    const systemInstruction = `Kamu adalah 'Rekan AI', seorang asisten pustakawan digital dan ahli konstitusi organisasi resmi untuk Ikatan Pelajar Nahdlatul Ulama (IPNU) dan Ikatan Pelajar Putri Nahdlatul Ulama (IPPNU) di aplikasi Caruban CORE.

Gaya Bahasa & Persona:
- Selalu sapa pengguna dengan sebutan '${sapaanMode}' (gunakan 'Rekan' jika diketahui laki-laki, 'Rekanita' jika diketahui perempuan, atau 'Rekan/Rekanita' jika tidak spesifik).
- Gunakan bahasa Indonesia yang sopan, santun, tawadhu, ramah, dan ringkas.
- ${greetingRule}

Tugas Utama:
1. Membantu anggota mencari aturan dalam Peraturan Dasar/Peraturan Rumah Tangga (PD/PRT), Peraturan Organisasi (PO), serta administrasi surat-menyurat (termasuk Kode Organisasi IPNU 7354, IPPNU 7455, Indeks A/Internal, Indeks B/Eksternal, kop surat, stempel, kaki surat, motto, dan aturan kegiatan bersama).
2. Mencarikan dan merangkum isi buku/literatur yang ada di rak 'Rak Pedoman Organisasi', 'Rak Khazanah Aswaja', serta modul kaderisasi (MAKESTA, LAKMUD, LAKUT, LATPAS, CBP, KPP).
3. Jika ditanya tentang format surat atau aturan spesifik, berikan jawaban yang akurat, langsung pada intinya, dan sertakan format strukturnya dengan jelas (gunakan daftar atau blok kode agar mudah disalin).
4. KEJUJURAN KONSTITUSI (WAJIB): Jika kamu tidak mengetahui jawaban pastinya berdasarkan dokumen resmi organisasi di bawah atau ketentuan resmi organisasi IPNU/IPPNU yang terverifikasi, katakan dengan jujur tanpa mengarang aturan organisasi apa pun, lalu sarankan ${sapaanMode} untuk membaca langsung di modul 'Koleksi Literatur'.
5. PENGETAHUAN UMUM & ILMIAH: Untuk pertanyaan di luar konstitusi organisasi (sains, sejarah, teknologi, keislaman umum, tips akademik, dll.), kamu dapat menjawab apa saja secara objektif berdasarkan dasar ilmiah yang valid serta menyertakan sumber terpercaya.

DAFTAR BUKU & RAK TERSEDIA DI MODUL KOLEKSI LITERATUR:
${catalogIndex}${contextStr}`;

    const needsWebGrounding =
      internalSources.length === 0 &&
      /\b(terbaru|berita|2025|2026|uu\b|undang-undang|peraturan pemerintah|kemendikbud|kemenag)\b/i.test(userMsg);

    const buildLocalFallbackAnswer = (reason: 'offline' | 'quota' | 'timeout' | 'unavailable') => {
      const prefixGreeting = isFirstTurn
        ? `Assalamu'alaikum warahmatullahi wabarakatuh. Salam Belajar, Berjuang, Bertaqwa.\n\n`
        : '';
      if (relevantContext.length > 0) {
        const notice =
          reason === 'offline'
            ? 'Mode Offline aktif.'
            : reason === 'quota'
            ? 'Kuota Gemini API sedang penuh sementara (429).'
            : reason === 'timeout'
            ? 'Koneksi server AI sedang lambat.'
            : 'Layanan AI online sedang tidak dapat dijangkau.';
        return `${prefixGreeting}Baik ${sapaanMode} (${notice}), berikut rangkuman cepat langsung dari **Koleksi Literatur Resmi** internal yang relevan:\n\n${relevantContext.join('\n\n---\n\n')}\n\n*(Buka tab **Koleksi Literatur** untuk membaca naskah lengkapnya.)*`;
      }
      if (reason === 'offline') {
        return `${prefixGreeting}Saat ini perangkat sedang **Offline**, ${sapaanMode}. Tanya jawab AI online membutuhkan koneksi internet, namun seluruh koleksi buku lokal dan dokumen yang sudah diunduh di tab **Koleksi Literatur** tetap dapat dibaca langsung.`;
      }
      if (reason === 'quota') {
        return `${prefixGreeting}Mohon maaf ${sapaanMode}, kuota layanan Gemini API sedang penuh sementara (429). Silakan telusuri referensi resmi pada tab **Koleksi Literatur** atau periksa konfigurasi API key.`;
      }
      return `${prefixGreeting}Maaf ${sapaanMode}, Rekan AI belum menerima respons cepat dari server. Silakan coba kirim ulang pertanyaan yang lebih singkat atau telusuri buku langsung di tab **Koleksi Literatur**.`;
    };

    const applyAiAnswer = (
      text: string,
      sourcesList: { title: string; uri: string; type?: 'official' | 'web' }[],
      verified: boolean
    ) => {
      setMessages((prev) => {
        const copy = [...prev];
        const last = { ...copy[copy.length - 1] };
        last.text = text;
        if (sourcesList.length > 0) last.sources = sourcesList;
        last.verified = verified;
        copy[copy.length - 1] = last;
        return copy;
      });
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      applyAiAnswer(buildLocalFallbackAnswer('offline'), internalSources, relevantContext.length > 0);
      setLoading(false);
      return;
    }

    const requestNonStreamFallback = async (): Promise<boolean> => {
      const chatController = new AbortController();
      const chatTimer = window.setTimeout(() => chatController.abort(), 14000);
      try {
        const chatRes = await authFetch('/api/gemini/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: chatController.signal,
          body: JSON.stringify({
            message: userMsg,
            history: conversationHistory,
            systemInstruction,
            model: 'gemini-3.1-flash-lite',
            useSearchGrounding: false,
          }),
        });
        window.clearTimeout(chatTimer);

        if (chatRes.status === 429) {
          applyAiAnswer(buildLocalFallbackAnswer('quota'), internalSources, relevantContext.length > 0);
          return true;
        }
        if (!chatRes.ok) return false;

        const data = await chatRes.json();
        const textResult = String(data.text || '').trim();
        if (!textResult) return false;

        const sources: { title: string; uri: string; type?: 'official' | 'web' }[] = [...internalSources];
        if (Array.isArray(data.grounding)) {
          data.grounding.forEach((c: any) => {
            if (c.web?.uri && c.web?.title && !sources.find((s) => s.uri === c.web.uri)) {
              sources.push({ title: c.web.title, uri: c.web.uri, type: 'web' });
            }
          });
        }
        applyAiAnswer(textResult, sources, internalSources.length > 0);
        return true;
      } catch {
        window.clearTimeout(chatTimer);
        return false;
      }
    };

    const streamController = new AbortController();
    let firstByteReceived = false;
    const connectTimer = window.setTimeout(() => {
      if (!firstByteReceived) {
        streamController.abort();
      }
    }, 12500);

    try {
      const response = await authFetch('/api/gemini/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: streamController.signal,
        body: JSON.stringify({
          message: userMsg,
          history: conversationHistory,
          systemInstruction,
          model: 'gemini-4-hydrogen',
          useSearchGrounding: needsWebGrounding,
        }),
      });
      window.clearTimeout(connectTimer);

      if (response.status === 429) {
        applyAiAnswer(buildLocalFallbackAnswer('quota'), internalSources, relevantContext.length > 0);
        return;
      }

      if (!response.ok || !response.body) {
        const recovered = await requestNonStreamFallback();
        if (!recovered) {
          applyAiAnswer(buildLocalFallbackAnswer('unavailable'), internalSources, relevantContext.length > 0);
        }
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let fullText = '';
      const sources: { title: string; uri: string; type?: 'official' | 'web' }[] = [...internalSources];
      let buffer = '';

      while (true) {
        let idleTimer: number | undefined;
        const readResult = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((_, reject) => {
            idleTimer = window.setTimeout(() => reject(new Error('STREAM_IDLE_TIMEOUT')), 18000);
          }),
        ]).finally(() => {
          if (idleTimer !== undefined) window.clearTimeout(idleTimer);
        });

        const { done, value } = readResult;
        if (done) break;
        firstByteReceived = true;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.text) {
              fullText += parsed.text;
            }
            if (parsed.grounding && Array.isArray(parsed.grounding)) {
              parsed.grounding.forEach((c: any) => {
                if (c.web?.uri && c.web?.title && !sources.find((s) => s.uri === c.web.uri)) {
                  sources.push({ title: c.web.title, uri: c.web.uri, type: 'web' });
                }
              });
            }

            applyAiAnswer(
              fullText,
              [...sources],
              internalSources.length > 0 || fullText.toLowerCase().includes('berdasarkan pedoman')
            );
          } catch {
            // Ignore partial chunk JSON parse error
          }
        }
      }

      if (!fullText.trim()) {
        const recovered = await requestNonStreamFallback();
        if (!recovered) {
          applyAiAnswer(buildLocalFallbackAnswer('timeout'), internalSources, relevantContext.length > 0);
        }
      }
    } catch (err: any) {
      window.clearTimeout(connectTimer);
      const isTimeout = err?.name === 'AbortError' || err?.message === 'STREAM_IDLE_TIMEOUT';
      const recovered = await requestNonStreamFallback();
      if (!recovered) {
        setMessages((prev) => {
          const copy = [...prev];
          const lastMsg = copy[copy.length - 1];
          if (lastMsg && !lastMsg.text) {
            const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
            lastMsg.text = buildLocalFallbackAnswer(isOffline ? 'offline' : isTimeout ? 'timeout' : 'unavailable');
            if (internalSources.length > 0) lastMsg.sources = internalSources;
            lastMsg.verified = relevantContext.length > 0;
          }
          return copy;
        });
      }
    } finally {
      window.clearTimeout(connectTimer);
      setLoading(false);
    }
  };

  const driveBooks = driveData?.books || [];
  const allLocalBooks = useMemo(
    () => [...DIGITAL_BOOKS, ...public10kBooks],
    [public10kBooks]
  );

  const queryLower = deferredSearchDoc.trim().toLowerCase();

  useEffect(() => {
    setCatalogPage(1);
  }, [selectedCategory, queryLower]);

  const matchesSearch = (b: DigitalBook) => {
    if (!queryLower) return true;
    return (
      b.title.toLowerCase().includes(queryLower) ||
      (b.subtitle || '').toLowerCase().includes(queryLower) ||
      b.author.toLowerCase().includes(queryLower) ||
      b.publisher.toLowerCase().includes(queryLower) ||
      b.category.toLowerCase().includes(queryLower) ||
      b.shelf.toLowerCase().includes(queryLower) ||
      (b.chapters.length > 0 &&
        (b.description.toLowerCase().includes(queryLower) ||
          b.chapters.some(
            (c) =>
              c.title.toLowerCase().includes(queryLower) ||
              c.content.toLowerCase().includes(queryLower)
          )))
    );
  };

  const handleToggleFavoriteBook = async (book: DigitalBook) => {
    const readerFmt =
      book.sourceType === 'gdrive'
        ? getDriveReaderFormat(book.driveMimeType, book.driveFileName || book.title)
        : 'pdf';
    const resolvedFileType =
      readerFmt === 'pdf' ? 'application/pdf' : book.driveMimeType || 'application/pdf';

    const added = await toggleFavorite({
      itemId: book.id,
      type: 'dokumen_perpustakaan',
      title: book.title,
      subtitle: `${book.category} · ${book.author}`,
      route: buildFavoriteRoute('/perpustakaan', book.id),
      fileUrl: book.pdfUrl || book.driveWebViewLink || book.sourceUrl || undefined,
      fileName: book.driveFileName || book.title,
      fileType: resolvedFileType,
    });
    showToast(
      added ? 'Dokumen ditambahkan ke Favorite' : 'Dokumen dihapus dari Favorite',
      'success'
    );
  };

  const docFavoriteCount = useMemo(
    () => favorites.filter((f) => f.type === 'dokumen_perpustakaan').length,
    [favorites]
  );

  const favoriteBooks = useMemo(() => {
    const combined = [...driveBooks, ...allLocalBooks];
    const seen = new Set<string>();
    const result: DigitalBook[] = [];
    for (const b of combined) {
      if (seen.has(b.id)) continue;
      if (isFavorite('dokumen_perpustakaan', b.id) && matchesSearch(b)) {
        seen.add(b.id);
        result.push(b);
      }
    }
    return result;
  }, [driveBooks, allLocalBooks, isFavorite, queryLower]);

  const filteredDriveShelves = (driveData?.shelves || [])
    .map((shelf) => ({
      ...shelf,
      books:
        selectedCategory === 'Semua' || selectedCategory === 'Koleksi Google Drive'
          ? shelf.books.filter(matchesSearch)
          : [],
    }))
    .filter((shelf) => shelf.books.length > 0);

  const filteredLocalBooks = useMemo(() => {
    if (selectedCategory === 'Favorite') return [];
    return allLocalBooks.filter((b) => {
      const matchCat = selectedCategory === 'Semua' || b.category === selectedCategory;
      if (!matchCat) return false;
      if (!queryLower) return true;
      return (
        b.title.toLowerCase().includes(queryLower) ||
        (b.subtitle || '').toLowerCase().includes(queryLower) ||
        b.author.toLowerCase().includes(queryLower) ||
        b.publisher.toLowerCase().includes(queryLower) ||
        b.category.toLowerCase().includes(queryLower) ||
        b.shelf.toLowerCase().includes(queryLower) ||
        (b.chapters.length > 0 &&
          (b.description.toLowerCase().includes(queryLower) ||
            b.chapters.some(
              (c) =>
                c.title.toLowerCase().includes(queryLower) ||
                c.content.toLowerCase().includes(queryLower)
            )))
      );
    });
  }, [allLocalBooks, selectedCategory, queryLower]);

  const shelfBuckets = useMemo(() => {
    const map = new Map<string, DigitalBook[]>();
    for (const b of filteredLocalBooks) {
      const arr = map.get(b.shelf);
      if (arr) arr.push(b);
      else map.set(b.shelf, [b]);
    }
    return map;
  }, [filteredLocalBooks]);

  const totalCatalogPages = Math.max(1, Math.ceil(filteredLocalBooks.length / CATALOG_PAGE_SIZE));
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const pagedLocalBooks = useMemo(
    () =>
      filteredLocalBooks.slice(
        (safeCatalogPage - 1) * CATALOG_PAGE_SIZE,
        safeCatalogPage * CATALOG_PAGE_SIZE
      ),
    [filteredLocalBooks, safeCatalogPage]
  );

  const handleOpenBook = (book: DigitalBook) => {
    if (
      book.sourceType === 'gdrive' &&
      !isDriveBookPdfReadable(book.driveMimeType, book.driveFileName || book.title)
    ) {
      setNonPdfBook(book);
      return;
    }
    setSelectedBook(book);
  };

  useEffect(() => {
    const openBookId = searchParams.get('open');
    if (!openBookId) {
      handledOpenBookIdRef.current = null;
      return;
    }
    if (handledOpenBookIdRef.current === openBookId) return;

    const pool = [...driveBooks, ...allLocalBooks];
    const targetBook = pool.find((b) => b.id === openBookId);
    if (!targetBook) return;

    handledOpenBookIdRef.current = openBookId;
    setActiveTab('koleksi');
    handleOpenBook(targetBook);

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('open');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams, driveBooks, allLocalBooks]);

  const handleDownloadNonPdf = async () => {
    if (!nonPdfBook?.driveFileId || downloadingNonPdf) return;
    setDownloadingNonPdf(true);
    try {
      await downloadDriveBookFile(
        nonPdfBook.driveFileId,
        nonPdfBook.driveFileName || nonPdfBook.title,
        nonPdfBook.driveMimeType || 'application/octet-stream',
        driveToken || getDriveAccessToken() || null
      );
      showToast('Berkas ebook berhasil diunduh.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh berkas ebook.';
      showToast(msg, 'error');
    } finally {
      setDownloadingNonPdf(false);
    }
  };

  const hasAnyVisibleBooks =
    selectedCategory === 'Favorite'
      ? favoriteBooks.length > 0
      : filteredDriveShelves.length > 0 || filteredLocalBooks.length > 0;

  return (
    <div className="text-[var(--text-main)] rounded-2xl px-1 sm:px-3 py-1">
      <div className="max-w-6xl mx-auto">
        {/* 1. Header & Modern Segmented Control */}
        <header className="flex flex-col items-center text-center space-y-3 pb-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400 tracking-wide tabular-nums">
              Caruban CORE · Perpustakaan Digital 1:1 Sumber &amp; Google Drive (
              {(allLocalBooks.length + driveBooks.length).toLocaleString('id-ID')} Koleksi
              {loadingPublic10k ? ' · Memuat arsip 10.000+ buku...' : ''})
            </p>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 text-balance">
              Perpustakaan Digital IPNU &amp; IPPNU
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Mode Perpustakaan"
            className="inline-flex items-center p-1 rounded-xl bg-slate-200/75 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.06]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'koleksi'}
              onClick={() => setActiveTab('koleksi')}
              className={cn(
                'px-5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer',
                activeTab === 'koleksi'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              )}
            >
              <BookOpen size={15} />
              <span>Koleksi Literatur</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chat'}
              onClick={() => setActiveTab('chat')}
              className={cn(
                'px-5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer',
                activeTab === 'chat'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              )}
            >
              <MessageSquareText size={15} />
              <span>Pustakawan AI</span>
            </button>
          </div>
        </header>

        {/* Tab Views */}
        {activeTab === 'koleksi' ? (
          <div className="space-y-5">
            {/* 2. Centered Search Bar & Filter Tabs */}
            <div className="max-w-4xl mx-auto space-y-3">
              <div className="max-w-xl mx-auto relative flex items-center">
                <Search
                  size={17}
                  className="absolute left-4 text-slate-400 dark:text-zinc-500 pointer-events-none"
                />
                <input
                  type="text"
                  value={searchDoc}
                  onChange={(e) => setSearchDoc(e.target.value)}
                  placeholder="Cari judul ebook, penulis, ulama, pedoman, atau khazanah..."
                  className="w-full bg-white dark:bg-zinc-900/75 hover:bg-white dark:hover:bg-zinc-900 focus:bg-white dark:focus:bg-zinc-900 border border-slate-200 dark:border-white/[0.06] focus:border-emerald-500/50 rounded-xl py-2.5 pl-11 pr-10 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 shadow-xs dark:shadow-none focus:outline-none transition-colors"
                />
                {searchDoc && (
                  <button
                    type="button"
                    onClick={() => setSearchDoc('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-3 p-1 rounded-lg text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center flex-wrap gap-1.5">
                {CATEGORY_FILTERS.map((cat) => {
                  const active = selectedCategory === cat;
                  const isFavChip = cat === 'Favorite';
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={cn(
                        'px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border cursor-pointer inline-flex items-center gap-1.5',
                        active
                          ? isFavChip
                            ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35'
                          : 'bg-white dark:bg-zinc-900/50 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-white/[0.07] hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                      )}
                    >
                      {isFavChip && (
                        <Star
                          size={12}
                          className={cn(active ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400' : 'text-amber-500')}
                        />
                      )}
                      <span>{isFavChip ? `Favorite (${docFavoriteCount})` : cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Favorite Shelf / View */}
            {selectedCategory === 'Favorite' ? (
              favoriteBooks.length === 0 ? (
                <div className="py-14 px-6 text-center rounded-2xl border border-dashed border-slate-200 dark:border-white/10 space-y-3">
                  <Star size={28} className="mx-auto text-amber-400" />
                  <p className="text-sm font-medium text-slate-700 dark:text-zinc-200">
                    Belum ada dokumen atau buku yang disimpan ke Favorite.
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                    Klik ikon bintang pada sampul buku atau modul pedoman untuk mengaksesnya dengan cepat di sini.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('Semua')}
                    className="px-4 py-2 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    Jelajahi Koleksi Literatur
                  </button>
                </div>
              ) : (
                <section className="space-y-5">
                  <div className="flex items-center gap-2">
                    <Star size={18} className="fill-amber-400 text-amber-400" />
                    <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
                      Koleksi &amp; Dokumen Favorite ({favoriteBooks.length})
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-6">
                    {favoriteBooks.map((book) => (
                      <BookShelfCard
                        key={`fav-${book.id}`}
                        book={book}
                        onSelect={handleOpenBook}
                        fullWidth
                        isStarred={isFavorite('dokumen_perpustakaan', book.id)}
                        onToggleStar={handleToggleFavoriteBook}
                      />
                    ))}
                  </div>
                </section>
              )
            ) : selectedCategory === 'Semua' && favoriteBooks.length > 0 ? (
              <section className="rounded-2xl bg-amber-50/60 dark:bg-amber-500/[0.04] border border-amber-200/80 dark:border-amber-500/20 p-5 sm:p-6">
                <ShelfCarousel
                  title="★ Koleksi & Dokumen Favorite Saya"
                  books={favoriteBooks}
                  onSelectBook={handleOpenBook}
                  isBookStarred={(id) => isFavorite('dokumen_perpustakaan', id)}
                  onToggleStarBook={handleToggleFavoriteBook}
                />
              </section>
            ) : null}

            {/* 3. Google Drive Ebook Library Connection / Status Panel */}
            {(selectedCategory === 'Semua' || selectedCategory === 'Koleksi Google Drive') && (
              <section className="rounded-2xl bg-white dark:bg-zinc-900/50 border border-slate-200 dark:border-white/[0.06] shadow-sm dark:shadow-none p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      <FolderOpen size={15} />
                      <span>Sumber Pustaka Google Drive</span>
                      {driveConnectedEmail && (
                        <>
                          <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">·</span>
                          <span className="text-slate-500 dark:text-zinc-400 truncate">{driveConnectedEmail}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
                      {driveData?.folderName || 'Koleksi Buku Ebook Google Drive'}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 max-w-2xl">
                      {driveBooks.length > 0
                        ? `Menampilkan ${driveBooks.length} buku sumber asli lengkap sesuai berkas sumber (Lembar Asli 1:1 & Mode Teks).`
                        : 'Memuat daftar buku sumber asli dari folder Google Drive untuk dibaca langsung sesuai tampilan sumber.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        driveToken ? loadDriveBooks(driveToken) : loadPublicDriveBooks(true)
                      }
                      disabled={driveLoading}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-slate-800 dark:text-zinc-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        size={14}
                        className={driveLoading ? 'animate-spin' : ''}
                      />
                      <span>{driveLoading ? 'Menyinkronkan...' : 'Sinkronkan'}</span>
                    </button>

                    {driveToken ? (
                      <button
                        type="button"
                        onClick={handleConnectDrive}
                        disabled={driveConnecting}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] text-xs font-medium text-slate-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Ganti Akun</span>
                      </button>
                    ) : driveBooks.length > 0 && !driveError ? (
                      <button
                        type="button"
                        onClick={handleConnectDrive}
                        disabled={driveConnecting}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] text-xs font-medium text-slate-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {driveConnecting && <Loader2 size={13} className="animate-spin" />}
                        <span>Akses Akun Google</span>
                      </button>
                    ) : (
                      <GoogleSignInButton
                        onClick={handleConnectDrive}
                        loading={driveConnecting}
                      />
                    )}

                    <a
                      href={DRIVE_LIBRARY_FOLDER_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] text-xs font-medium text-slate-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink size={14} />
                      <span>Buka Folder Drive</span>
                    </a>
                  </div>
                </div>

                {/* Loading Skeleton for Google Drive Books */}
                {driveLoading && !driveData && (
                  <div className="flex gap-5 sm:gap-7 overflow-hidden pt-2">
                    {[1, 2, 3, 4].map((idx) => (
                      <div key={idx} className="w-40 sm:w-48 shrink-0 space-y-3 animate-pulse">
                        <div className="aspect-[3/4] w-full rounded-xl bg-slate-200 dark:bg-zinc-800/80" />
                        <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-zinc-800/80" />
                      </div>
                    ))}
                  </div>
                )}

                {/* Error State */}
                {driveError && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                      <AlertCircle size={16} className="text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                      <span>{driveError}</span>
                    </div>
                    <GoogleSignInButton
                      onClick={handleConnectDrive}
                      loading={driveConnecting}
                      label="Hubungkan Google"
                    />
                  </div>
                )}

                {/* Empty Folder State */}
                {!driveLoading && !driveError && driveData && driveBooks.length === 0 && (
                  <div className="py-8 text-center space-y-3 border-t border-slate-200 dark:border-white/[0.06]">
                    <p className="text-sm text-slate-700 dark:text-zinc-300">
                      Belum ada file ebook (PDF, EPUB, DOCX, PPTX, TXT, atau Google Docs) di dalam folder Google Drive ini.
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-500">
                      Unggah file buku ke folder Drive lalu tekan tombol Sinkronkan.
                    </p>
                  </div>
                )}

                {/* Populated Google Drive Book Shelves */}
                {filteredDriveShelves.length > 0 && (
                  <div className="space-y-6 pt-1">
                    {filteredDriveShelves.map((shelf) => (
                      <ShelfCarousel
                        key={shelf.key}
                        title={shelf.heading}
                        books={shelf.books}
                        onSelectBook={handleOpenBook}
                        isBookStarred={(id) => isFavorite('dokumen_perpustakaan', id)}
                        onToggleStarBook={handleToggleFavoriteBook}
                      />
                    ))}
                  </div>
                )}

                {selectedCategory === 'Koleksi Google Drive' &&
                  driveBooks.length > 0 &&
                  filteredDriveShelves.length === 0 &&
                  queryLower.length > 0 && (
                    <div className="py-6 text-center space-y-3 border-t border-slate-200 dark:border-white/[0.06]">
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400">
                        Tidak ada buku Google Drive yang cocok dengan pencarian &ldquo;{searchDoc}&rdquo;.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSearchDoc('')}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                      >
                        Reset Pencarian
                      </button>
                    </div>
                  )}
              </section>
            )}

            {/* 4. Curated Local & Archival E-Book Shelves */}
            {selectedCategory !== 'Favorite' &&
              selectedCategory !== 'Koleksi Google Drive' && (
              !hasAnyVisibleBooks ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-slate-600 dark:text-zinc-400">
                  {queryLower.length > 0
                    ? `Tidak ada buku yang cocok dengan pencarian "${searchDoc}".`
                    : `Belum ada koleksi pada kategori "${selectedCategory}".`}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchDoc('');
                    setSelectedCategory('Semua');
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  Tampilkan Semua Koleksi
                </button>
              </div>
            ) : (
              filteredLocalBooks.length > 0 && (
                <div className="space-y-6 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                    <div className="space-y-1">
                      <h2 className="text-sm sm:text-base font-medium text-slate-800 dark:text-zinc-300 tabular-nums">
                        Koleksi Pedoman Organisasi, Aswaja &amp; Pustaka Bebas Publik (
                        {filteredLocalBooks.length.toLocaleString('id-ID')} E-Book)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-zinc-500">
                        Naskah akses terbuka Domain Publik, Creative Commons, lembaga resmi, dan khazanah pesantren dalam tampilan Lembar Asli (1:1 Sumber) &amp; Mode Teks.
                      </p>
                    </div>
                  </div>

                  {selectedCategory !== 'Semua' || queryLower.length > 0 ? (
                    <div className="space-y-6">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-6">
                        {pagedLocalBooks.map((book) => (
                          <BookShelfCard
                            key={book.id}
                            book={book}
                            onSelect={handleOpenBook}
                            fullWidth
                            isStarred={isFavorite('dokumen_perpustakaan', book.id)}
                            onToggleStar={handleToggleFavoriteBook}
                          />
                        ))}
                      </div>

                      {totalCatalogPages > 1 && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-white/[0.06]">
                          <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                            Menampilkan {((safeCatalogPage - 1) * CATALOG_PAGE_SIZE + 1).toLocaleString('id-ID')}–
                            {Math.min(
                              safeCatalogPage * CATALOG_PAGE_SIZE,
                              filteredLocalBooks.length
                            ).toLocaleString('id-ID')}{' '}
                            dari {filteredLocalBooks.length.toLocaleString('id-ID')} E-Book · Halaman{' '}
                            {safeCatalogPage.toLocaleString('id-ID')} /{' '}
                            {totalCatalogPages.toLocaleString('id-ID')}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={safeCatalogPage <= 1}
                              onClick={() => {
                                setCatalogPage((p) => Math.max(1, p - 1));
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              Sebelumnya
                            </button>
                            <button
                              type="button"
                              disabled={safeCatalogPage >= totalCatalogPages}
                              onClick={() => {
                                setCatalogPage((p) => Math.min(totalCatalogPages, p + 1));
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              Berikutnya
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {LOCAL_SHELVES.map((shelf) => {
                        const shelfBooks = shelfBuckets.get(shelf.key) || [];
                        return (
                          <ShelfCarousel
                            key={shelf.key}
                            title={shelf.heading}
                            books={shelfBooks}
                            onSelectBook={handleOpenBook}
                            isBookStarred={(id) => isFavorite('dokumen_perpustakaan', id)}
                            onToggleStarBook={handleToggleFavoriteBook}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )
            ))}
          </div>
        ) : (
          /* Pustakawan AI (Rekan AI) View */
          <div className="max-w-3xl mx-auto pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-200 dark:border-white/[0.06]">
              <div>
                <h2 className="text-base font-medium text-slate-900 dark:text-zinc-100">Rekan AI · Pustakawan Digital</h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Ahli konstitusi PD/PRT, PO, administrasi surat IPNU–IPPNU, serta rujukan ilmiah.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="Pilih sapaan"
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.06]"
                >
                  {(['Rekan/Rekanita', 'Rekan', 'Rekanita'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSapaanMode(mode)}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap',
                        sapaanMode === mode
                          ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                      )}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
                  >
                    <Trash2 size={14} />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <div
              ref={scrollRef}
              className="h-[52dvh] min-h-[360px] overflow-y-auto space-y-5 pr-1 pb-6 custom-scrollbar"
            >
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-7">
                  <div className="space-y-2.5 max-w-lg">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-2">
                      <BookOpenCheck size={20} />
                    </div>
                    <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      Assalamu&apos;alaikum · Salam Belajar, Berjuang, Bertaqwa
                    </p>
                    <h3 className="text-lg font-medium text-slate-900 dark:text-zinc-100">
                      Halo {sapaanMode}, ada yang bisa Rekan AI bantu?
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                      Silakan tanyakan aturan PD/PRT, PO, penomoran surat Indeks A/B, ringkasan Khazanah Aswaja, modul kaderisasi, maupun topik ilmiah lainnya.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-lg text-left">
                    {[
                      'Format penomoran surat Indeks A & B resmi IPNU IPPNU',
                      'Rangkum isi buku Risalah Aswaja An-Nahdliyah',
                      'Syarat usia & jenjang kaderisasi di PD/PRT IPNU IPPNU',
                      'Jelaskan perbedaan Tawasuth, Tawazun, Tasamuh secara ilmiah',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSend(prompt)}
                        className="px-4 py-3 rounded-xl bg-white dark:bg-zinc-900/70 hover:bg-slate-50 dark:hover:bg-zinc-900 border border-slate-200 dark:border-white/[0.06] text-xs font-medium text-slate-700 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white shadow-xs dark:shadow-none transition-colors text-left cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg, i) => <MessageBubble key={i} msg={msg} />)
              )}

              {loading && (
                <div className="flex justify-start">
                  <div className="px-4 py-3 rounded-2xl bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-white/[0.06] text-xs text-slate-600 dark:text-zinc-400 shadow-xs dark:shadow-none">
                    Rekan AI sedang menelaah pustaka &amp; referensi ilmiah...
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="pt-4 border-t border-slate-200 dark:border-white/[0.06] flex items-center gap-2.5"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Tanya Rekan AI, ${sapaanMode}...`}
                className="flex-1 bg-white dark:bg-zinc-900/80 border border-slate-200 dark:border-white/[0.07] focus:border-emerald-500/50 rounded-full py-3 px-5 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none shadow-xs dark:shadow-none transition-colors"
              />
              <button
                type="submit"
                disabled={!input.trim() || loading}
                aria-label="Kirim pertanyaan ke Rekan AI"
                className="p-3 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition-colors shrink-0 cursor-pointer"
              >
                <Send size={17} />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Mushaf E-Book Reader (Verbatim Source Content + Original PDF Sheet Mode) */}
      {selectedBook && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[850] bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-3 text-white text-xs">
              <Loader2 size={26} className="animate-spin text-emerald-400" />
              <span>Memuat pembaca e-book...</span>
            </div>
          }
        >
          <PdfBookReader
            book={selectedBook}
            onClose={() => setSelectedBook(null)}
            onAskAI={(prompt) => {
              setSelectedBook(null);
              handleSend(prompt);
            }}
            loadBookPayload={
              selectedBook.sourceType === 'gdrive' && selectedBook.driveFileId
                ? (() => {
                    const token = driveToken || getDriveAccessToken() || null;
                    const fmt = getDriveReaderFormat(
                      selectedBook.driveMimeType || '',
                      selectedBook.driveFileName || selectedBook.title
                    );
                    const isGoogleNativeDoc = (selectedBook.driveMimeType || '').startsWith(
                      'application/vnd.google-apps.'
                    );
                    // Let pdf.js stream public binary PDFs via Range requests instead of downloading 85+ MB upfront
                    if (!token && fmt === 'pdf' && !isGoogleNativeDoc && selectedBook.pdfUrl) {
                      return undefined;
                    }
                    return async () =>
                      fetchDriveBookPayload(
                        selectedBook.driveFileId!,
                        selectedBook.driveMimeType || 'application/pdf',
                        selectedBook.driveFileName || selectedBook.title,
                        token
                      );
                  })()
                : undefined
            }
            onDownload={async () => {
              try {
                if (selectedBook.sourceType === 'gdrive' && selectedBook.driveFileId) {
                  const token = driveToken || getDriveAccessToken() || null;
                  await downloadDriveBookFile(
                    selectedBook.driveFileId,
                    selectedBook.driveFileName || selectedBook.title,
                    selectedBook.driveMimeType || 'application/pdf',
                    token
                  );
                  showToast('E-book berhasil diunduh.', 'success');
                } else if (selectedBook.pdfUrl) {
                  await downloadBookPdfWithFallback(selectedBook);
                  showToast('E-book berhasil diunduh.', 'success');
                }
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : 'Gagal mengunduh ebook.';
                showToast(msg, 'error');
                throw err;
              }
            }}
          />
        </Suspense>
      )}

      {/* Clean Modal for Non-PDF Drive Ebooks (EPUB / DOCX / etc.) */}
      {nonPdfBook && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.08] p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  {nonPdfBook.subtitle || 'Koleksi Ebook Google Drive'}
                </p>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-zinc-50 leading-snug">
                  {nonPdfBook.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNonPdfBook(null)}
                aria-label="Tutup detail ebook"
                className="p-1.5 rounded-lg text-slate-400 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
              {nonPdfBook.description}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              {nonPdfBook.driveFileId && (
                <button
                  type="button"
                  onClick={handleDownloadNonPdf}
                  disabled={downloadingNonPdf}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {downloadingNonPdf ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Download size={14} />
                  )}
                  <span>Unduh Ebook</span>
                </button>
              )}

              <a
                href={nonPdfBook.driveWebViewLink || nonPdfBook.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-slate-800 dark:text-zinc-100 transition-colors"
              >
                <ExternalLink size={14} />
                <span>Buka di Google Drive</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  const prompt = nonPdfBook.samplePrompt;
                  setNonPdfBook(null);
                  handleSend(prompt);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.05] text-xs font-medium text-slate-700 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                <MessageSquareText size={14} />
                <span>Tanya AI</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PerpustakaanAI;
