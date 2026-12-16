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
        if (op.options) {
          batch.set(op.ref, op.data, op.options);
        } else {
          batch.set(op.ref, op.data);
        }
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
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
