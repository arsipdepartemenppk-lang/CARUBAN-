import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';

export type FavoriteDocumentType =
  | 'surat_masuk'
  | 'surat_keluar'
  | 'template_surat'
  | 'dokumen_perpustakaan';

export interface FavoriteDocument {
  id: string;
  itemId: string;
  type: FavoriteDocumentType;
  title: string;
  subtitle?: string;
  route: string;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  createdAt: string;
}

export type ToggleFavoriteInput = Omit<FavoriteDocument, 'id' | 'createdAt'>;

const buildFavoriteDocId = (type: FavoriteDocumentType, itemId: string): string => {
  const safeItemId = itemId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return `${type}__${safeItemId}`.slice(0, 160);
};

const getStorageKey = (uid?: string | null) =>
  `caruban_favorites_${uid || 'guest'}`;

const readCachedFavorites = (uid?: string | null): FavoriteDocument[] => {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeCachedFavorites = (uid: string | null | undefined, items: FavoriteDocument[]) => {
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
};

export function useFavorites() {
  const { user } = useFirebase();
  const [favorites, setFavorites] = useState<FavoriteDocument[]>(() =>
    readCachedFavorites(user?.uid)
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const cached = readCachedFavorites(user?.uid);
    setFavorites(cached);

    if (!user?.uid) {
      setLoading(false);
      return;
    }

    const favRef = collection(db, 'users', user.uid, 'favorites');
    const q = query(favRef, orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FavoriteDocument, 'id'>),
        }));
        setFavorites(items);
        writeCachedFavorites(user.uid, items);
        setLoading(false);
      },
      (err) => {
        console.warn('Favorites snapshot fallback to local cache:', err?.message || err);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [user?.uid]);

  const favoriteIdSet = useMemo(() => {
    const set = new Set<string>();
    favorites.forEach((f) => set.add(f.id));
    return set;
  }, [favorites]);

  const isFavorite = useCallback(
    (type: FavoriteDocumentType, itemId: string) =>
      favoriteIdSet.has(buildFavoriteDocId(type, itemId)),
    [favoriteIdSet]
  );

  const toggleFavorite = useCallback(
    async (input: ToggleFavoriteInput): Promise<boolean> => {
      const docId = buildFavoriteDocId(input.type, input.itemId);
      const exists = favoriteIdSet.has(docId);

      if (exists) {
        setFavorites((prev) => {
          const next = prev.filter((f) => f.id !== docId);
          writeCachedFavorites(user?.uid, next);
          return next;
        });

        if (user?.uid) {
          try {
            await deleteDoc(doc(db, 'users', user.uid, 'favorites', docId));
          } catch (err) {
            console.warn('Failed to remove favorite from Firestore:', err);
          }
        }
        return false;
      }

      const payload: Omit<FavoriteDocument, 'id'> = {
        itemId: String(input.itemId).slice(0, 160),
        type: input.type,
        title: String(input.title || 'Dokumen').slice(0, 300),
        route: String(input.route || '/').slice(0, 120),
        createdAt: new Date().toISOString(),
        ...(input.subtitle ? { subtitle: String(input.subtitle).slice(0, 300) } : {}),
        ...(input.fileUrl && input.fileUrl.length <= 1500
          ? { fileUrl: input.fileUrl }
          : {}),
        ...(input.fileName ? { fileName: String(input.fileName).slice(0, 240) } : {}),
        ...(input.fileType ? { fileType: String(input.fileType).slice(0, 120) } : {}),
      };

      const newItem: FavoriteDocument = { id: docId, ...payload };
      setFavorites((prev) => {
        const next = [newItem, ...prev.filter((f) => f.id !== docId)];
        writeCachedFavorites(user?.uid, next);
        return next;
      });

      if (user?.uid) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'favorites', docId), payload);
        } catch (err) {
          console.warn('Failed to save favorite to Firestore:', err);
        }
      }
      return true;
    },
    [favoriteIdSet, user?.uid]
  );

  const removeFavoriteById = useCallback(
    async (docId: string) => {
      setFavorites((prev) => {
        const next = prev.filter((f) => f.id !== docId);
        writeCachedFavorites(user?.uid, next);
        return next;
      });
      if (user?.uid) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'favorites', docId));
        } catch (err) {
          console.warn('Failed to delete favorite from Firestore:', err);
        }
      }
    },
    [user?.uid]
  );

  return {
    favorites,
    loading,
    isFavorite,
    toggleFavorite,
    removeFavoriteById,
  };
}
