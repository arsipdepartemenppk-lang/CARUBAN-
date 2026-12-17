import {
  doc,
  DocumentReference,
  SetOptions,
  WriteBatch,
  writeBatch,
  Firestore,
} from 'firebase/firestore';

export type BatchedWriteOp =
  | {
      type: 'set';
      ref: DocumentReference;
      data: Record<string, any>;
      options?: SetOptions;
    }
  | {
      type: 'update';
      ref: DocumentReference;
      data: Record<string, any>;
    }
  | {
      type: 'delete';
      ref: DocumentReference;
    };

// Keep margin under Firestore's hard 500 operations/batch limit.
const MAX_OPS_PER_BATCH = 450;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function commitBatchedWrites(
  db: Firestore,
  ops: BatchedWriteOp[]
): Promise<number> {
  if (ops.length === 0) return 0;

  let committed = 0;
  for (let i = 0; i < ops.length; i += MAX_OPS_PER_BATCH) {
    const chunk = ops.slice(i, i + MAX_OPS_PER_BATCH);
    const batch: WriteBatch = writeBatch(db);

    for (const op of chunk) {
      if (op.type === 'set') {
        const cleanData = stripUndefinedDeep(op.data);
        if (op.options) {
          batch.set(op.ref, cleanData, op.options);
        } else {
          batch.set(op.ref, cleanData);
        }
      } else if (op.type === 'update') {
        batch.update(op.ref, stripUndefinedDeep(op.data));
      } else {
        batch.delete(op.ref);
      }
    }

    await batch.commit();
    committed += chunk.length;
  }

  return committed;
}

export function makeDocRef(db: Firestore, collectionName: string, id?: string): DocumentReference {
  return id ? doc(db, collectionName, id) : doc(db, collectionName, crypto.randomUUID().replace(/-/g, ''));
}
