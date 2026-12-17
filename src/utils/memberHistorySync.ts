import { collection, doc, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../firebase';
import { BatchedWriteOp, commitBatchedWrites } from './firestoreBatch';
import {
  comparePeriodesDesc,
  KelengkapanArsipSk,
  normalizeInstitutionMatchKey,
  normalizePersonNameKey,
} from './masterPkUtils';
import { decryptMemberRecord } from './memberUserSync';

export interface RiwayatJabatanKader {
  id: string;
  tingkatan: 'PK' | 'PAC' | 'PC' | 'PR' | 'PAR';
  organisasi: 'IPNU' | 'IPPNU';
  lembagaId: string;
  namaLembaga: string;
  jabatan: string;
  bidang?: string;
  masaKhidmat: string;
  nomorSp?: string;
  kelengkapanArsip?: KelengkapanArsipSk;
  tanggalMulai?: string;
  tanggalBerakhir?: string;
  sumber: 'drive_sk' | 'master_pk' | 'workspace_sk';
  recordedAt: string;
}

export interface StrukturHistoryEntryInput {
  nama: string;
  jabatan: string;
  bidang?: string;
}

export interface SyncMemberHistoryBatch {
  entries: StrukturHistoryEntryInput[];
  tingkatan: 'PK' | 'PAC' | 'PC' | 'PR' | 'PAR';
  organisasi: 'IPNU' | 'IPPNU';
  lembagaId: string;
  namaLembaga: string;
  masaKhidmat: string;
  nomorSp?: string;
  kelengkapanArsip?: KelengkapanArsipSk;
  tanggalMulai?: string;
  tanggalBerakhir?: string;
  sumber: 'drive_sk' | 'master_pk' | 'workspace_sk';
}

const PATRON_ROLE_REGEX = /^(pelindung|dewan\s+pembina|pembina|majelis\s+pembina)$/i;

function buildHistoryEntryId(params: {
  tingkatan: string;
  organisasi: string;
  namaLembaga: string;
  masaKhidmat: string;
  jabatan: string;
}): string {
  const instKey = normalizeInstitutionMatchKey(params.namaLembaga) || 'lembaga';
  const mkKey = String(params.masaKhidmat || 'periode').replace(/[^0-9a-z]/gi, '');
  const jabKey = normalizePersonNameKey(params.jabatan).replace(/\s+/g, '_').slice(0, 32);
  return `${params.tingkatan}_${params.organisasi}_${instKey}_${mkKey}_${jabKey}`.slice(0, 120);
}

export async function syncStrukturPeriodsToMemberHistory(
  batches: SyncMemberHistoryBatch[]
): Promise<{ matchedMembers: number; linkedEntries: number }> {
  const validBatches = batches.filter(
    (b) => Array.isArray(b.entries) && b.entries.length > 0 && String(b.namaLembaga || '').trim()
  );
  if (validBatches.length === 0) {
    return { matchedMembers: 0, linkedEntries: 0 };
  }

  const membersSnap = await getDocs(query(collection(db, 'members'), limit(1500)));
  if (membersSnap.empty) {
    return { matchedMembers: 0, linkedEntries: 0 };
  }

  type IndexedMember = {
    docId: string;
    organisasi: string;
    sekolahKey: string;
    history: RiwayatJabatanKader[];
    dirty: boolean;
  };

  const byName = new Map<string, IndexedMember[]>();

  for (const d of membersSnap.docs) {
    const decrypted = decryptMemberRecord(d.data(), d.id);
    if (!decrypted) continue;
    const nameKey = normalizePersonNameKey(decrypted.namaLengkap);
    if (!nameKey || nameKey.length < 3) continue;

    const record: IndexedMember = {
      docId: d.id,
      organisasi: String(decrypted.organisasi || '').toUpperCase(),
      sekolahKey: normalizeInstitutionMatchKey(decrypted.namaSekolah),
      history: Array.isArray(decrypted.riwayatJabatan)
        ? ([...decrypted.riwayatJabatan] as RiwayatJabatanKader[])
        : [],
      dirty: false,
    };

    const list = byName.get(nameKey) || [];
    list.push(record);
    byName.set(nameKey, list);
  }

  const nowIso = new Date().toISOString();
  let linkedEntries = 0;

  for (const batch of validBatches) {
    const instKey = normalizeInstitutionMatchKey(batch.namaLembaga);
    for (const entry of batch.entries) {
      const cleanJabatan = String(entry.jabatan || '').trim();
      const cleanNama = String(entry.nama || '').trim();
      if (!cleanJabatan || !cleanNama || PATRON_ROLE_REGEX.test(cleanJabatan)) continue;

      const nameKey = normalizePersonNameKey(cleanNama);
      if (!nameKey || nameKey.length < 3) continue;

      const candidates = byName.get(nameKey);
      if (!candidates || candidates.length === 0) continue;

      let chosen: IndexedMember | undefined;
      if (candidates.length === 1) {
        const single = candidates[0];
        if (!single.organisasi || single.organisasi === batch.organisasi) {
          chosen = single;
        }
      } else {
        chosen =
          candidates.find(
            (c) =>
              (!c.organisasi || c.organisasi === batch.organisasi) &&
              instKey &&
              c.sekolahKey === instKey
          ) ||
          candidates.find((c) => c.organisasi === batch.organisasi) ||
          candidates[0];
      }

      if (!chosen) continue;

      const entryId = buildHistoryEntryId({
        tingkatan: batch.tingkatan,
        organisasi: batch.organisasi,
        namaLembaga: batch.namaLembaga,
        masaKhidmat: batch.masaKhidmat,
        jabatan: cleanJabatan,
      });

      const nextRecord: RiwayatJabatanKader = {
        id: entryId,
        tingkatan: batch.tingkatan,
        organisasi: batch.organisasi,
        lembagaId: batch.lembagaId,
        namaLembaga: batch.namaLembaga,
        jabatan: cleanJabatan,
        ...(entry.bidang ? { bidang: entry.bidang } : {}),
        masaKhidmat: batch.masaKhidmat || '-',
        ...(batch.nomorSp ? { nomorSp: batch.nomorSp } : {}),
        ...(batch.kelengkapanArsip ? { kelengkapanArsip: batch.kelengkapanArsip } : {}),
        ...(batch.tanggalMulai ? { tanggalMulai: batch.tanggalMulai } : {}),
        ...(batch.tanggalBerakhir ? { tanggalBerakhir: batch.tanggalBerakhir } : {}),
        sumber: batch.sumber,
        recordedAt: nowIso,
      };

      const existingIdx = chosen.history.findIndex((h) => h.id === entryId);
      if (existingIdx >= 0) {
        const prev = chosen.history[existingIdx];
        if (
          prev.jabatan !== nextRecord.jabatan ||
          prev.nomorSp !== nextRecord.nomorSp ||
          prev.kelengkapanArsip !== nextRecord.kelengkapanArsip ||
          prev.tanggalBerakhir !== nextRecord.tanggalBerakhir ||
          prev.namaLembaga !== nextRecord.namaLembaga
        ) {
          chosen.history[existingIdx] = nextRecord;
          chosen.dirty = true;
          linkedEntries++;
        }
      } else {
        chosen.history.push(nextRecord);
        chosen.dirty = true;
        linkedEntries++;
      }
    }
  }

  const ops: BatchedWriteOp[] = [];
  for (const list of byName.values()) {
    for (const member of list) {
      if (!member.dirty) continue;
      const sorted = [...member.history]
        .sort((a, b) =>
          comparePeriodesDesc(
            {
              tanggalBerakhir: a.tanggalBerakhir,
              tanggalDitetapkan: a.tanggalMulai,
              masaKhidmat: a.masaKhidmat,
              kelengkapanArsip: a.kelengkapanArsip,
            },
            {
              tanggalBerakhir: b.tanggalBerakhir,
              tanggalDitetapkan: b.tanggalMulai,
              masaKhidmat: b.masaKhidmat,
              kelengkapanArsip: b.kelengkapanArsip,
            }
          )
        )
        .slice(0, 50);

      ops.push({
        type: 'update',
        ref: doc(db, 'members', member.docId),
        data: {
          riwayatJabatan: sorted,
          updatedAt: nowIso,
        },
      });
    }
  }

  let updatedMembersCount = 0;
  if (ops.length > 0) {
    try {
      await commitBatchedWrites(db, ops);
      updatedMembersCount = ops.length;
    } catch (batchErr) {
      console.warn('Member history batch fallback to individual updates:', batchErr);
      for (const op of ops) {
        try {
          await commitBatchedWrites(db, [op]);
          updatedMembersCount++;
        } catch (singleErr) {
          console.warn(`Skip member history (${op.ref.id}):`, singleErr);
        }
      }
    }
  }

  return {
    matchedMembers: updatedMembersCount,
    linkedEntries,
  };
}

export async function syncStrukturToMemberHistory(
  batch: SyncMemberHistoryBatch
): Promise<{ matchedMembers: number; linkedEntries: number }> {
  return syncStrukturPeriodsToMemberHistory([batch]);
}
