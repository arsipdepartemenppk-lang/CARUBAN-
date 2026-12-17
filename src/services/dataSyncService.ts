import { collection, getDoc, getDocs, doc, updateDoc, query, where, limit } from 'firebase/firestore';
import { db } from '../firebase';
import { COLLECTION_NAME as MASTER_PK_COLLECTION, mapMasterPkDoc, MasterPK } from './pkService';
import {
  buildPeriodeDocId,
  flatStrukturToGrouped,
  formatPacInduk,
  inferJenisLembaga,
  PkStrukturItem,
  sanitizeMasterPkParentPayload,
  sanitizeMasterPkPeriodePayload,
} from '../utils/masterPkUtils';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { logActivity } from '../utils/activityLogger';
import { isDefaultCirebonPlaceholder, resolveEntityCoordinates } from '../utils/coordinateSync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { BatchedWriteOp, commitBatchedWrites, makeDocRef, stripUndefinedDeep } from '../utils/firestoreBatch';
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

const isCipherText = (val: any): boolean =>
  typeof val === 'string' && val.trim().startsWith('U2FsdGVkX1');

const sanitizeDecryptedValue = (val: any): string => {
  const s = String(val || '').trim();
  return isCipherText(s) ? '' : s;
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
    // 1. Fetch current collections gracefully
    const [pksSnap, pimpinanSnap, membersSnap, pkWsSnap, wsMembersSnap] = await Promise.all([
      getDocs(query(collection(db, MASTER_PK_COLLECTION), limit(1000))),
      getDocs(query(collection(db, 'pimpinan'), limit(1000))),
      getDocs(query(collection(db, 'members'), limit(2000))),
      getDocs(query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'workspace_members'), where('is_active', '==', true), limit(2000))).catch(
        () => null
      ),
    ]);

    const masterPkOps: BatchedWriteOp[] = [];
    const periodeOps: BatchedWriteOp[] = [];
    const pimpinanOps: BatchedWriteOp[] = [];
    const workspaceOps: BatchedWriteOp[] = [];
    const masterPkUpdateMap = new Map<string, { pk: MasterPK; patch: Record<string, any> }>();

    const queueMasterPkPatch = (pk: MasterPK, patch: Record<string, any>) => {
      const existing = masterPkUpdateMap.get(pk.id);
      if (existing) {
        existing.patch = { ...existing.patch, ...patch };
      } else {
        masterPkUpdateMap.set(pk.id, { pk, patch: { ...patch } });
      }
    };

    const pks = pksSnap.docs.map(d => mapMasterPkDoc(d.id, d.data()));
    const pimpinans = pimpinanSnap.docs.map(d => ({ id: d.id, ...decryptPimpinan(d.data()) } as any));
    const members = membersSnap.docs.map(d => ({ id: d.id, ...decryptMember(d.data()) } as any));
    const pkWorkspaces = pkWsSnap
      ? pkWsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workspace))
      : [];
    const allWsMembers = wsMembersSnap
      ? wsMembersSnap.docs.map(d => ({ id: d.id, ...d.data() } as WorkspaceMember))
      : [];

    details.push(`Membaca ${pks.length} Master PK, ${pkWorkspaces.length} Ruang Kerja PK, ${pimpinans.length} Pimpinan, dan ${members.length} Anggota.`);

    const rawPkMap = new Map<string, Record<string, any>>();
    for (const d of pksSnap.docs) {
      rawPkMap.set(d.id, d.data());
    }

    // 2. Synchronize Master PK -> Database Pimpinan
    for (const pk of pks) {
      const rawPk = rawPkMap.get(pk.id) || {};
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
      if (rawPk.statusAktif !== pk.statusAktif) {
        pkUpdates.statusAktif = pk.statusAktif;
        pkUpdates.status_sk = pk.statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active';
      }
      if (!rawPk.namaPk && pk.namaPk) {
        pkUpdates.namaPk = pk.namaPk;
      }
      if (!rawPk.jenisLembaga && pk.jenisLembaga) {
        pkUpdates.jenisLembaga = pk.jenisLembaga;
      }
      if (!rawPk.pacInduk && pk.pacInduk) {
        pkUpdates.pacInduk = pk.pacInduk;
      }
      if (!rawPk.statusArsipTerakhir && pk.statusArsipTerakhir) {
        pkUpdates.statusArsipTerakhir = pk.statusArsipTerakhir;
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
        queueMasterPkPatch(pk, pkUpdates);
      }

      if (!existingPimpinan) {
        // Skip creating pimpinan entry for empty/inactive or Vakum entries
        if (pk.status === 'Vakum') continue;
        // Create in pimpinan
        const newPimpinanData: any = {
          namaLembaga: pk.namaPK,
          jenis: 'PK',
          namaKetua: pk.namaKetua || '',
          noHp: pk.noHp || '',
          email: pk.emailKomisariat || '',
          alamatDomisili: pk.alamat || '',
          masaKhidmat: pk.periodeTerakhir || computeDefaultMasaKhidmatPeriod('PK'),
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
          syncedFrom: MASTER_PK_COLLECTION,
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

        pimpinanOps.push({ type: 'set', ref: makeDocRef(db, 'pimpinan'), data: newPimpinanData });
        pksToPimpinanCount++;
        details.push(`Komisariat "${pk.namaPK}" disinkronkan ke Database Pimpinan.`);
      } else {
        // Update existing pimpinan with fresh PK info, coordinates, and member count
        const updatePayload: any = {
          pkDocId: pk.id,
          pkId: pk.pkId || '',
          organisasi: pk.organisasi || existingPimpinan.organisasi || 'IPNU',
          zona: pk.zona || existingPimpinan.zona || '',
          koorzon: pk.koorzon || existingPimpinan.koorzon || '',
          kecamatan: pk.kecamatan || existingPimpinan.kecamatan || '',
          statusPimpinan: pk.status || existingPimpinan.statusPimpinan || 'Aktif',
          masaKhidmat: pk.periodeTerakhir || existingPimpinan.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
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

        pimpinanOps.push({ type: 'update', ref: doc(db, 'pimpinan', existingPimpinan.id), data: updatePayload });
      }
    }

    // 3. Synchronize Database Pimpinan (PK) -> Master PK (skip Vakum & invalid/empty entries)
    for (const p of pimpinans) {
      if (p.jenis === 'PK') {
        if (p.statusPimpinan === 'Vakum') continue;
        const cleanNamaLembaga = String(p.namaLembaga || '').trim();
        if (!cleanNamaLembaga || cleanNamaLembaga.startsWith('U2FsdGVkX1')) continue;
        const normPim = normalizeOrgName(cleanNamaLembaga);
        const existingPK = pks.find(pk => 
          normalizeOrgName(pk.namaPK) === normPim ||
          pk.id === p.pkDocId ||
          (p.pkId && pk.pkId && pk.pkId === p.pkId)
        );

        if (!existingPK) {
          // Create in Master PK
          const cleanNama = cleanNamaLembaga.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'PK';
          const cleanZona = String(p.zona || 'ZONA1').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'ZONA1';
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

          const cleanKetua = sanitizeDecryptedValue(p.namaKetua);
          const cleanNoHp = sanitizeDecryptedValue(p.noHp);
          const cleanEmail = sanitizeDecryptedValue(p.email);
          const cleanAlamat = sanitizeDecryptedValue(p.alamatDomisili);
          const pimPeriode = String(p.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK')).trim();

          const newPKRef = makeDocRef(db, MASTER_PK_COLLECTION);
          const orgBanom = p.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU';
          const statusAktif = p.statusPimpinan === 'Aktif' ? 'Aktif' : 'Perlu Revitalisasi';
          const nowSyncIso = new Date().toISOString();

          masterPkOps.push({
            type: 'set',
            ref: newPKRef,
            data: stripUndefinedDeep(
              sanitizeMasterPkParentPayload({
                pkId: p.pkId || generatedPkId,
                namaPk: cleanNamaLembaga,
                jenisLembaga: inferJenisLembaga(cleanNamaLembaga),
                pacInduk: formatPacInduk(p.kecamatan, orgBanom),
                periodeTerakhir: pimPeriode,
                nomorSpTerakhir: '-',
                tanggalMulaiTerakhir: '',
                tanggalBerakhirTerakhir: '',
                statusAktif,
                statusArsipTerakhir: 'Arsip Susunan Pengurus',
                alamat: cleanAlamat,
                zona: p.zona || 'Zona 1',
                koorzon: p.koorzon || 'Koorzon 1',
                organisasi: orgBanom,
                kecamatan: p.kecamatan || '',
                namaKetua: cleanKetua,
                noHp: cleanNoHp,
                emailKomisariat: cleanEmail,
                tanggalBerdiri: '2024-01-01',
                jumlahAnggota: matchingMembers.length,
                statusVisitasi: 'Unvisited',
                priority: 'Medium',
                taskType: 'Regular Visit',
                periodesCount: cleanKetua ? 1 : 0,
                lat: pimCoords.lat,
                lng: pimCoords.lng,
                createdAt: nowSyncIso,
                createdBy: user?.uid || 'system_sync',
                updatedAt: nowSyncIso,
                updatedBy: user?.uid || 'system_sync',
              })
            )
          });

          if (cleanKetua) {
            const perId = buildPeriodeDocId(pimPeriode, '-', orgBanom, newPKRef.id);
            periodeOps.push({
              type: 'set',
              ref: doc(db, MASTER_PK_COLLECTION, newPKRef.id, 'periodes', perId),
              data: stripUndefinedDeep(
                sanitizeMasterPkPeriodePayload({
                  masaKhidmat: pimPeriode,
                  nomorSp: '-',
                  tanggalDitetapkan: '',
                  tanggalBerakhir: '',
                  isPeriodeTerbaru: true,
                  kelengkapanArsip: 'Arsip Susunan Pengurus',
                  fileSpUrl: '',
                  fileLampiranUrl: '',
                  organisasi: orgBanom,
                  namaKetua: cleanKetua,
                  struktur: flatStrukturToGrouped([{ jabatan: 'Ketua', nama: cleanKetua, kategori: 'Badan Pengurus Harian' }]),
                  createdAt: nowSyncIso,
                  createdBy: user?.uid || 'system_sync',
                  updatedAt: nowSyncIso,
                  updatedBy: user?.uid || 'system_sync',
                })
              ),
            });
          }

          // Link back to pimpinan
          pimpinanOps.push({
            type: 'update',
            ref: doc(db, 'pimpinan', p.id),
            data: {
              pkDocId: newPKRef.id,
              pkId: p.pkId || generatedPkId,
              lat: pimCoords.lat,
              lng: pimCoords.lng,
              jumlahAnggota: matchingMembers.length,
              lastSyncedAt: nowSyncIso
            }
          });

          pimpinanToPksCount++;
          details.push(`Pimpinan PK "${cleanNamaLembaga}" disinkronkan ke Master PK.`);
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
          pimpinanOps.push({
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
          pimpinanOps.push({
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
        queueMasterPkPatch(pk, {
          ...pkPatch,
          lastSyncedAt: new Date().toISOString(),
        });
        touched = true;
      }
      if (Object.keys(wsPatch).length > 0) {
        workspaceOps.push({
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

    // 4b. Auto-register active PK Workspaces that don't yet exist in Master PK
    for (const ws of pkWorkspaces) {
      if (ws.status_sk === 'rejected') continue;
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

      const wsStrukturItems: PkStrukturItem[] =
        scopedWsMembers.length > 0
          ? scopedWsMembers.map((m) => ({
              jabatan: m.jabatan || m.unit_bidang || 'Pengurus',
              nama: m.nama,
            }))
          : Array.isArray(ws.sk_susunan_ringkas)
            ? ws.sk_susunan_ringkas
                .filter((m) => m && m.nama)
                .map((m) => ({
                  jabatan: m.jabatan || m.unit_bidang || 'Pengurus',
                  nama: m.nama,
                }))
            : [];
      const groupedStruktur = flatStrukturToGrouped(wsStrukturItems);

      const nowIso = new Date().toISOString();
      const createdRef = makeDocRef(db, MASTER_PK_COLLECTION);
      const sanitizedNewPk = stripUndefinedDeep(
        sanitizeMasterPkParentPayload({
          ...newPkPayload,
          periodesCount: wsStrukturItems.length > 0 ? 1 : 0,
          createdAt: nowIso,
          createdBy: user?.uid || 'system_sync',
          updatedAt: nowIso,
          updatedBy: user?.uid || 'system_sync',
          lastSyncedAt: nowIso,
        })
      );
      masterPkOps.push({
        type: 'set',
        ref: createdRef,
        data: sanitizedNewPk,
      });

      if (wsStrukturItems.length > 0 || newPkPayload.periodeTerakhir) {
        const perId = buildPeriodeDocId(
          sanitizedNewPk.periodeTerakhir,
          sanitizedNewPk.nomorSpTerakhir,
          sanitizedNewPk.organisasi,
          createdRef.id
        );
        periodeOps.push({
          type: 'set',
          ref: doc(db, MASTER_PK_COLLECTION, createdRef.id, 'periodes', perId),
          data: stripUndefinedDeep(
            sanitizeMasterPkPeriodePayload({
              masaKhidmat: sanitizedNewPk.periodeTerakhir || computeDefaultMasaKhidmatPeriod('PK'),
              nomorSp: sanitizedNewPk.nomorSpTerakhir || '-',
              tanggalDitetapkan: sanitizedNewPk.tanggalMulaiTerakhir || '',
              tanggalBerakhir: sanitizedNewPk.tanggalBerakhirTerakhir || '',
              isPeriodeTerbaru: true,
              kelengkapanArsip: sanitizedNewPk.statusArsipTerakhir || 'Arsip Susunan Pengurus',
              fileSpUrl: sanitizedNewPk.fileSpUrl || '',
              fileLampiranUrl: sanitizedNewPk.fileLampiranUrl || '',
              fileName: ws.sk_file_name || '',
              organisasi: sanitizedNewPk.organisasi,
              namaKetua: sanitizedNewPk.namaKetua || '',
              namaSekretaris: sanitizedNewPk.namaSekretaris || '',
              namaPembina: sanitizedNewPk.namaPembina || '',
              struktur: groupedStruktur,
              createdAt: nowIso,
              createdBy: user?.uid || 'system_sync',
              updatedAt: nowIso,
              updatedBy: user?.uid || 'system_sync',
            })
          ),
        });
      }

      workingPks.push({ id: createdRef.id, ...newPkPayload });
      workspaceOps.push({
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

    // Flush consolidated & sanitized master_pk partial updates
    for (const [pkDocId, { pk, patch }] of masterPkUpdateMap.entries()) {
      const sanitizedPatch = stripUndefinedDeep(
        sanitizeMasterPkParentPayload({
          namaPk: pk.namaPk || pk.namaPK || 'Komisariat Tanpa Nama',
          organisasi: pk.organisasi || 'IPNU',
          zona: pk.zona || 'Zona 1',
          statusAktif: pk.statusAktif || 'Perlu Revitalisasi',
          statusArsipTerakhir: pk.statusArsipTerakhir || 'Arsip Susunan Pengurus',
          ...patch,
          updatedAt: new Date().toISOString(),
          updatedBy: user?.uid || 'system_sync',
        })
      );
      masterPkOps.push({
        type: 'update',
        ref: doc(db, MASTER_PK_COLLECTION, pkDocId),
        data: sanitizedPatch,
      });
    }

    // Phased commits so one secondary collection doc never breaks core Master PK sync
    const commitCoreOpsWithFallback = async (ops: BatchedWriteOp[], phaseLabel: string) => {
      if (ops.length === 0) return;
      try {
        await commitBatchedWrites(db, ops);
      } catch (batchErr: any) {
        console.warn(`${phaseLabel} batch fallback to individual writes:`, batchErr);
        let succeeded = 0;
        let firstError: any = batchErr;
        for (const op of ops) {
          try {
            await commitBatchedWrites(db, [op]);
            succeeded++;
          } catch (singleErr: any) {
            if (!firstError) firstError = singleErr;
            details.push(
              `Lewati ${phaseLabel} (${op.ref.id}): ${singleErr?.message || 'izin/validasi'}`
            );
          }
        }
        if (succeeded === 0 && ops.length > 0) {
          throw firstError;
        }
      }
    };

    await commitCoreOpsWithFallback(masterPkOps, 'Master PK');
    await commitCoreOpsWithFallback(periodeOps, 'Periode SK');

    if (pimpinanOps.length > 0) {
      try {
        await commitBatchedWrites(db, pimpinanOps);
      } catch (pimBatchErr) {
        console.warn('Pimpinan batch fallback to individual writes:', pimBatchErr);
        for (const op of pimpinanOps) {
          try {
            if (op.type === 'update') {
              await updateDoc(op.ref, op.data);
            } else if (op.type === 'set') {
              await commitBatchedWrites(db, [op]);
            }
          } catch (singleErr) {
            details.push(`Lewati pembaruan pimpinan (${op.ref.id}): ${singleErr instanceof Error ? singleErr.message : 'izin/validasi'}`);
          }
        }
      }
    }

    if (workspaceOps.length > 0) {
      try {
        await commitBatchedWrites(db, workspaceOps);
      } catch (wsBatchErr) {
        console.warn('Workspace batch fallback to individual updates:', wsBatchErr);
        for (const op of workspaceOps) {
          try {
            if (op.type === 'update') {
              await updateDoc(op.ref, op.data);
            }
          } catch (singleWsErr) {
            details.push(
              `Lewati tautan Ruang Kerja (${op.ref.id}) karena data SK lama belum lengkap: ${singleWsErr instanceof Error ? singleWsErr.message : 'validasi'}`
            );
          }
        }
      }
    }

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
    if (!pkIdentifier) return;
    let targetPK: MasterPK | null = null;

    const directSnap = await getDoc(doc(db, MASTER_PK_COLLECTION, pkIdentifier));
    if (directSnap.exists()) {
      targetPK = mapMasterPkDoc(directSnap.id, directSnap.data());
    } else {
      const byPkId = await getDocs(
        query(collection(db, MASTER_PK_COLLECTION), where('pkId', '==', pkIdentifier), limit(1))
      );
      if (!byPkId.empty) {
        const d = byPkId.docs[0];
        targetPK = mapMasterPkDoc(d.id, d.data());
      } else {
        const byName = await getDocs(
          query(collection(db, MASTER_PK_COLLECTION), where('namaPk', '==', pkIdentifier), limit(1))
        );
        if (!byName.empty) {
          const d = byName.docs[0];
          targetPK = mapMasterPkDoc(d.id, d.data());
        }
      }
    }

    if (!targetPK) return;

    const matchedIds = new Set<string>();
    const byTargetPkId = await getDocs(
      query(collection(db, 'members'), where('pkId', '==', targetPK.id), limit(500))
    );
    byTargetPkId.docs.forEach((d) => matchedIds.add(d.id));

    if (targetPK.namaPk) {
      const bySchool = await getDocs(
        query(collection(db, 'members'), where('namaSekolah', '==', targetPK.namaPk), limit(500))
      );
      bySchool.docs.forEach((d) => matchedIds.add(d.id));
    }

    await updateDoc(doc(db, MASTER_PK_COLLECTION, targetPK.id), {
      jumlahAnggota: matchedIds.size,
      lastSyncedAt: new Date().toISOString()
    });
  } catch (err) {
    console.warn('Failed to sync single PK member count:', err);
  }
};
