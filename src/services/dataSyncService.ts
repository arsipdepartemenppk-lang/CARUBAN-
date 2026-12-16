import { collection, getDocs, doc, updateDoc, query, where, limit } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { MasterPK } from './pkService';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { logActivity } from '../utils/activityLogger';
import { isDefaultCirebonPlaceholder, resolveEntityCoordinates } from '../utils/coordinateSync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { BatchedWriteOp, commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';
import {
  buildMasterPkPatchFromWorkspace,
  buildNewMasterPkPayloadFromWorkspace,
  buildWorkspacePatchFromMasterPk,
  matchPkToWorkspace,
  matchWorkspaceToPk,
} from '../utils/pkWorkspaceSync';
import type { Workspace, WorkspaceMember } from '../types/workspace';

export interface SyncReport {
  success: boolean;
  timestamp: string;
  pksToPimpinanCount: number;
  pimpinanToPksCount: number;
  memberCountsUpdated: number;
  pkWorkspaceLinksUpdated: number;
  totalMembers: number;
  totalPKs: number;
  totalPimpinan: number;
  details: string[];
}

/**
 * Normalizes text for comparison (removes redundant punctuation and extra spaces)
 */
export const normalizeOrgName = (name?: string): string => {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/^(pk|pimpinan komisariat|pr|pimpinan ranting|pac|pimpinan anak cabang)\s+/gi, '')
    .replace(/[.,\-_/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Decrypts a member record if it was encrypted
 */
const decryptMember = (data: any) => {
  if (!data._isEncrypted) return data;
  const decrypted = { ...data };
  const PI_FIELDS = ['namaLengkap', 'noHp', 'email', 'alamatLengkap', 'alamatSekolah', 'tempatKaderisasi', 'tanggalLahir'];
  PI_FIELDS.forEach(field => {
    if (data[field]) {
      try {
        decrypted[field] = decryptData(data[field]);
      } catch {
        // Fallback if not decryptable
      }
    }
  });
  return decrypted;
};

/**
 * Decrypts a pimpinan record if it was encrypted
 */
const decryptPimpinan = (data: any) => {
  if (!data._isEncrypted) return data;
  const item = { ...data };
  ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach(f => {
    if (data[f]) {
      try {
        item[f] = decryptData(data[f]);
      } catch {
        // Fallback
      }
    }
  });
  return item;
};

/**
 * Comprehensive two-way sync across:
 * 1. Data Anggota (members)
 * 2. Data Master PK (pks)
 * 3. Database Pimpinan (pimpinan)
 */
export const syncAllData = async (user?: { uid?: string; email?: string }): Promise<SyncReport> => {
  const details: string[] = [];
  let pksToPimpinanCount = 0;
  let pimpinanToPksCount = 0;
  let memberCountsUpdated = 0;
  let pkWorkspaceLinksUpdated = 0;

  try {
    // 1. Fetch current collections
    const [pksSnap, pimpinanSnap, membersSnap, pkWsSnap, wsMembersSnap] = await Promise.all([
      getDocs(query(collection(db, 'pks'), limit(1000))),
      getDocs(query(collection(db, 'pimpinan'), limit(1000))),
      getDocs(query(collection(db, 'members'), limit(2000))),
      getDocs(query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))),
      getDocs(query(collection(db, 'workspace_members'), where('is_active', '==', true), limit(2000))),
    ]);
    const batchOps: BatchedWriteOp[] = [];

    const pks = pksSnap.docs.map(d => ({ id: d.id, ...d.data() } as MasterPK));
    const pimpinans = pimpinanSnap.docs.map(d => ({ id: d.id, ...decryptPimpinan(d.data()) } as any));
    const members = membersSnap.docs.map(d => ({ id: d.id, ...decryptMember(d.data()) } as any));
    const pkWorkspaces = pkWsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workspace));
    const allWsMembers = wsMembersSnap.docs.map(d => ({ id: d.id, ...d.data() } as WorkspaceMember));

    details.push(`Membaca ${pks.length} Master PK, ${pkWorkspaces.length} Ruang Kerja PK, ${pimpinans.length} Pimpinan, dan ${members.length} Anggota.`);

    // 2. Synchronize Master PK -> Database Pimpinan
    for (const pk of pks) {
      const normPk = normalizeOrgName(pk.namaPK);
      const existingPimpinan = pimpinans.find(p => 
        p.jenis === 'PK' && (
          normalizeOrgName(p.namaLembaga) === normPk ||
          p.pkDocId === pk.id ||
          (p.pkId && pk.pkId && p.pkId === pk.pkId)
        )
      );

      // Real count of members belonging to this PK
      const matchingMembers = members.filter(m => {
        const normMemberSchool = normalizeOrgName(m.namaSekolah || m.namaPK || '');
        const isMatchSchool = normMemberSchool && (
          normMemberSchool === normPk || 
          normMemberSchool.includes(normPk) || 
          normPk.includes(normMemberSchool)
        );
        const isMatchId = m.pkId && (m.pkId === pk.id || m.pkId === pk.pkId);
        return isMatchSchool || isMatchId;
      });

      const actualMemberCount = matchingMembers.length;

      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: pk.lat,
        primaryLng: pk.lng,
        secondaryLat: existingPimpinan?.lat,
        secondaryLng: existingPimpinan?.lng,
        kecamatan: pk.kecamatan || existingPimpinan?.kecamatan,
        alamat: pk.alamat || existingPimpinan?.alamatDomisili,
        organisasi: pk.organisasi || existingPimpinan?.organisasi,
      });

      const pkUpdates: Record<string, any> = {};
      if (pk.jumlahAnggota !== actualMemberCount) {
        pkUpdates.jumlahAnggota = actualMemberCount;
        memberCountsUpdated++;
      }
      if (
        (isDefaultCirebonPlaceholder(pk.lat, pk.lng) && (pk.kecamatan || pk.alamat || !resolvedCoords.isApproximate)) ||
        pk.lat !== resolvedCoords.lat ||
        pk.lng !== resolvedCoords.lng
      ) {
        if (isDefaultCirebonPlaceholder(pk.lat, pk.lng) || (existingPimpinan && !isDefaultCirebonPlaceholder(existingPimpinan.lat, existingPimpinan.lng))) {
          pkUpdates.lat = resolvedCoords.lat;
          pkUpdates.lng = resolvedCoords.lng;
        }
      }
      if (Object.keys(pkUpdates).length > 0) {
        pkUpdates.lastSyncedAt = new Date().toISOString();
        batchOps.push({ type: 'update', ref: doc(db, 'pks', pk.id), data: pkUpdates });
      }

      if (!existingPimpinan) {
        // Create in pimpinan
        const newPimpinanData: any = {
          namaLembaga: pk.namaPK,
          jenis: 'PK',
          namaKetua: pk.namaKetua || '',
          noHp: pk.noHp || '',
          email: pk.emailKomisariat || '',
          alamatDomisili: pk.alamat || '',
          masaKhidmat: computeDefaultMasaKhidmatPeriod('PK'),
          statusPimpinan: pk.status || 'Aktif',
          organisasi: pk.organisasi || 'IPNU',
          kecamatan: pk.kecamatan || '',
          zona: pk.zona || '',
          koorzon: pk.koorzon || '',
          lat: resolvedCoords.lat,
          lng: resolvedCoords.lng,
          pkDocId: pk.id,
          pkId: pk.pkId || '',
          jumlahAnggota: actualMemberCount,
          syncedFrom: 'pks',
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || 'system_sync'
        };

        // Encrypt sensitive fields
        ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach(f => {
          if (newPimpinanData[f]) {
            const { encrypted } = encryptData(newPimpinanData[f]);
            newPimpinanData[f] = encrypted;
          }
        });
        newPimpinanData._isEncrypted = true;

        batchOps.push({ type: 'set', ref: makeDocRef(db, 'pimpinan'), data: newPimpinanData });
        pksToPimpinanCount++;
        details.push(`Komisariat "${pk.namaPK}" disinkronkan ke Database Pimpinan.`);
      } else {
        // Update existing pimpinan with fresh PK info, coordinates, and member count
        const updatePayload: any = {
          pkDocId: pk.id,
          pkId: pk.pkId || '',
          zona: pk.zona || existingPimpinan.zona || '',
          koorzon: pk.koorzon || existingPimpinan.koorzon || '',
          kecamatan: pk.kecamatan || existingPimpinan.kecamatan || '',
          statusPimpinan: pk.status || existingPimpinan.statusPimpinan || 'Aktif',
          lat: resolvedCoords.lat,
          lng: resolvedCoords.lng,
          jumlahAnggota: actualMemberCount,
          lastSyncedAt: new Date().toISOString()
        };

        if (pk.alamat && (!existingPimpinan.alamatDomisili || existingPimpinan.alamatDomisili === '-')) {
          const { encrypted } = encryptData(pk.alamat);
          updatePayload.alamatDomisili = encrypted;
          updatePayload._isEncrypted = true;
        }

        if (pk.namaKetua && (!existingPimpinan.namaKetua || existingPimpinan.namaKetua === '-')) {
          const { encrypted } = encryptData(pk.namaKetua);
          updatePayload.namaKetua = encrypted;
          updatePayload._isEncrypted = true;
        }

        batchOps.push({ type: 'update', ref: doc(db, 'pimpinan', existingPimpinan.id), data: updatePayload });
      }
    }

    // 3. Synchronize Database Pimpinan (PK) -> Master PK
    for (const p of pimpinans) {
      if (p.jenis === 'PK') {
        const normPim = normalizeOrgName(p.namaLembaga);
        const existingPK = pks.find(pk => 
          normalizeOrgName(pk.namaPK) === normPim ||
          pk.id === p.pkDocId ||
          (p.pkId && pk.pkId && pk.pkId === p.pkId)
        );

        if (!existingPK) {
          // Create in Master PK
          const cleanNama = (p.namaLembaga || 'PK').replace(/\s+/g, '').toUpperCase().slice(0, 10);
          const cleanZona = (p.zona || 'ZONA1').replace(/\s+/g, '').toUpperCase();
          const generatedPkId = `${cleanNama}_${cleanZona}_SYNC${Math.floor(100 + Math.random() * 900)}`;

          // Real count of members belonging to this PK
          const matchingMembers = members.filter(m => {
            const normMemberSchool = normalizeOrgName(m.namaSekolah || m.namaPK || '');
            return normMemberSchool && (
              normMemberSchool === normPim || 
              normMemberSchool.includes(normPim) || 
              normPim.includes(normMemberSchool)
            );
          });

          const pimCoords = resolveEntityCoordinates({
            primaryLat: p.lat,
            primaryLng: p.lng,
            kecamatan: p.kecamatan,
            alamat: p.alamatDomisili,
            organisasi: p.organisasi,
          });

          const newPKRef = makeDocRef(db, 'pks');
          batchOps.push({
            type: 'set',
            ref: newPKRef,
            data: {
              pkId: p.pkId || generatedPkId,
              namaPK: p.namaLembaga,
              alamat: p.alamatDomisili || '',
              zona: p.zona || 'Zona 1',
              koorzon: p.koorzon || 'Koorzon 1',
              status: p.statusPimpinan || 'Aktif',
              organisasi: p.organisasi || 'IPNU',
              kecamatan: p.kecamatan || '',
              namaKetua: p.namaKetua || '',
              noHp: p.noHp || '',
              emailKomisariat: p.email || '',
              tanggalBerdiri: '2024-01-01',
              jumlahAnggota: matchingMembers.length,
              statusVisitasi: 'Unvisited',
              priority: 'Medium',
              taskType: 'Regular Visit',
              lat: pimCoords.lat,
              lng: pimCoords.lng,
              createdAt: new Date().toISOString(),
              createdBy: user?.uid || 'system_sync'
            }
          });

          // Link back to pimpinan
          batchOps.push({
            type: 'update',
            ref: doc(db, 'pimpinan', p.id),
            data: {
              pkDocId: newPKRef.id,
              pkId: p.pkId || generatedPkId,
              lat: pimCoords.lat,
              lng: pimCoords.lng,
              jumlahAnggota: matchingMembers.length,
              lastSyncedAt: new Date().toISOString()
            }
          });

          pimpinanToPksCount++;
          details.push(`Pimpinan PK "${p.namaLembaga}" disinkronkan ke Master PK.`);
        }
      } else if (p.jenis === 'PR') {
        // Sync real member count for PR
        const normPR = normalizeOrgName(p.namaLembaga);
        const prMembers = members.filter(m => {
          const t = (m.statusPimpinan || m.tingkat || '').toUpperCase();
          if (t !== 'PR') return false;
          const alamat = (m.alamatLengkap || '').toLowerCase();
          const kec = (m.kecamatan || '').toLowerCase();
          return alamat.includes(normPR) || (p.kecamatan && kec === p.kecamatan.toLowerCase());
        });
        if (p.jumlahAnggota !== prMembers.length) {
          batchOps.push({
            type: 'update',
            ref: doc(db, 'pimpinan', p.id),
            data: {
              jumlahAnggota: prMembers.length,
              lastSyncedAt: new Date().toISOString()
            }
          });
          memberCountsUpdated++;
        }
      } else if (p.jenis === 'PAC') {
        // Sync real member count for PAC
        const pacMembers = members.filter(m => {
          const t = (m.statusPimpinan || m.tingkat || '').toUpperCase();
          const kec = (m.kecamatan || m.alamatLengkap || '').toLowerCase();
          const pKec = (p.kecamatan || p.namaLembaga || '').toLowerCase();
          return t === 'PAC' || (pKec && kec.includes(pKec));
        });
        if (p.jumlahAnggota !== pacMembers.length) {
          batchOps.push({
            type: 'update',
            ref: doc(db, 'pimpinan', p.id),
            data: {
              jumlahAnggota: pacMembers.length,
              lastSyncedAt: new Date().toISOString()
            }
          });
          memberCountsUpdated++;
        }
      }
    }

    // 4. Bidirectional Sync: Master PK (pks) <-> Ruang Kerja PK (workspaces tingkatan=PK)
    const workingPks: MasterPK[] = [...pks];
    let pksCreatedFromWorkspaces = 0;

    for (const pk of pks) {
      const matchedWs = matchPkToWorkspace(pk, pkWorkspaces);
      if (!matchedWs) continue;

      const scopedWsMembers = allWsMembers.filter((m) => m.workspace_id === matchedWs.id);
      const pkPatch = buildMasterPkPatchFromWorkspace(pk, matchedWs, scopedWsMembers);
      const wsPatch = buildWorkspacePatchFromMasterPk(matchedWs, pk);

      let touched = false;
      if (Object.keys(pkPatch).length > 0) {
        batchOps.push({
          type: 'update',
          ref: doc(db, 'pks', pk.id),
          data: {
            ...pkPatch,
            lastSyncedAt: new Date().toISOString(),
          },
        });
        touched = true;
      }
      if (Object.keys(wsPatch).length > 0) {
        batchOps.push({
          type: 'update',
          ref: doc(db, 'workspaces', matchedWs.id),
          data: {
            ...wsPatch,
            updated_at: new Date().toISOString(),
          },
        });
        touched = true;
      }
      if (touched) {
        pkWorkspaceLinksUpdated++;
        details.push(`Master PK "${pk.namaPK}" tersinkron dengan Ruang Kerja "${matchedWs.nama_lembaga}".`);
      }
    }

    // 4b. Auto-register PK Workspaces that don't yet exist in Master PK (pks)
    for (const ws of pkWorkspaces) {
      const alreadyMatched = matchWorkspaceToPk(ws, workingPks);
      if (alreadyMatched) continue;

      const scopedWsMembers = allWsMembers.filter((m) => m.workspace_id === ws.id);
      const newPkPayload = buildNewMasterPkPayloadFromWorkspace(ws, scopedWsMembers, workingPks);
      const normWsName = normalizeOrgName(newPkPayload.namaPK);
      const matchingMembers = members.filter((m) => {
        const normSchool = normalizeOrgName(m.namaSekolah || m.namaPK || '');
        return (
          normSchool &&
          normWsName &&
          (normSchool === normWsName ||
            normSchool.includes(normWsName) ||
            normWsName.includes(normSchool))
        );
      });
      newPkPayload.jumlahAnggota = matchingMembers.length;

      const nowIso = new Date().toISOString();
      const createdRef = makeDocRef(db, 'pks');
      batchOps.push({
        type: 'set',
        ref: createdRef,
        data: {
          ...newPkPayload,
          createdAt: nowIso,
          createdBy: user?.uid || 'system_sync',
          updatedAt: nowIso,
          updatedBy: user?.uid || 'system_sync',
          lastSyncedAt: nowIso,
        },
      });
      workingPks.push({ id: createdRef.id, ...newPkPayload });
      batchOps.push({
        type: 'update',
        ref: doc(db, 'workspaces', ws.id),
        data: {
          master_pk_id: createdRef.id,
          updated_at: nowIso,
        },
      });
      pksCreatedFromWorkspaces++;
      pkWorkspaceLinksUpdated++;
      details.push(`Ruang Kerja PK "${ws.nama_lembaga}" otomatis didaftarkan ke Master PK.`);
    }

    await commitBatchedWrites(db, batchOps);

    // Log the synchronization action
    if (user?.uid) {
      await logActivity(user.uid, user.email, 'SYNC_DATA', 'Database', 'all', {
        pksToPimpinanCount,
        pimpinanToPksCount,
        pksCreatedFromWorkspaces,
        memberCountsUpdated,
        pkWorkspaceLinksUpdated,
      });
    }

    return {
      success: true,
      timestamp: new Date().toISOString(),
      pksToPimpinanCount,
      pimpinanToPksCount,
      memberCountsUpdated,
      pkWorkspaceLinksUpdated,
      totalMembers: members.length,
      totalPKs: workingPks.length + pimpinanToPksCount,
      totalPimpinan: pimpinans.length + pksToPimpinanCount,
      details
    };
  } catch (error: any) {
    console.error('Error during data synchronization:', error);
    throw error;
  }
};

/**
 * Helper to update member count on a specific PK in real-time
 */
export const syncMemberCountForPK = async (pkIdentifier: string) => {
  try {
    const [pksSnap, membersSnap] = await Promise.all([
      getDocs(collection(db, 'pks')),
      getDocs(collection(db, 'members'))
    ]);

    const pks = pksSnap.docs.map(d => ({ id: d.id, ...d.data() } as MasterPK));
    const members = membersSnap.docs.map(d => ({ id: d.id, ...decryptMember(d.data()) } as any));

    const targetPK = pks.find(p => p.id === pkIdentifier || p.pkId === pkIdentifier || normalizeOrgName(p.namaPK) === normalizeOrgName(pkIdentifier));
    if (!targetPK) return;

    const normTarget = normalizeOrgName(targetPK.namaPK);
    const count = members.filter(m => {
      const normSchool = normalizeOrgName(m.namaSekolah || '');
      return (normSchool && (normSchool === normTarget || normSchool.includes(normTarget))) || m.pkId === targetPK.id;
    }).length;

    await updateDoc(doc(db, 'pks', targetPK.id), {
      jumlahAnggota: count,
      lastSyncedAt: new Date().toISOString()
    });
  } catch (err) {
    console.warn('Failed to sync single PK member count:', err);
  }
};
