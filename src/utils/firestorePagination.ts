import {
  Query,
  QueryConstraint,
  QueryDocumentSnapshot,
  DocumentData,
  getDocs,
  getCountFromServer,
  limit,
  query,
  startAfter,
} from 'firebase/firestore';

export const DEFAULT_PAGE_SIZE = 50;

export interface PaginatedResult<T> {
  items: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function fetchFirestorePage<T>(
  baseQuery: Query<DocumentData>,
  mapDoc: (snap: QueryDocumentSnapshot<DocumentData>) => T,
  options?: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }
): Promise<PaginatedResult<T>> {
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const constraints: QueryConstraint[] = [];
  if (options?.cursor) {
    constraints.push(startAfter(options.cursor));
  }
  constraints.push(limit(pageSize + 1));

  const paginatedQuery = query(baseQuery, ...constraints);
  const snap = await getDocs(paginatedQuery);

  const hasMore = snap.docs.length > pageSize;
  const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
  const items = pageDocs.map(mapDoc);
  const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

  return { items, lastDoc, hasMore };
}

export async function safeGetCountFromServer(
  targetQuery: Query<DocumentData>
): Promise<number | null> {
  try {
    const snap = await getCountFromServer(targetQuery);
    return snap.data().count;
  } catch {
    return null;
  }
}
