import {
  collection,
  doc,
  query,
  orderBy,
  getDocs,
  getCountFromServer,
  where,
  limit,
  writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { isValidLatLng, resolveEntityCoordinates } from '../utils/coordinateSync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { makeDocRef } from '../utils/firestoreBatch';

export interface PkStrukturItem {
  jabatan: string;
  nama: string;
  kategori?: 'Pelindung & Pembina' | 'Badan Pengurus Harian' | 'Departemen' | 'Lembaga';
}

export interface MasterPK {
  id: string;
  pkId: string;
  namaPK: string;
  alamat: string;
  zona: string;
  koorzon: string;
  status: 'Aktif' | 'Non Aktif' | 'Vakum';
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  namaKetua: string;
  noHp: string;
  emailKomisariat: string;
  tanggalBerdiri: string;
  jumlahAnggota: number;
  jumlahKunjungan?: number;
  statusVisitasi: 'Visitasi' | 'Unvisited';
  priority: 'High' | 'Medium' | 'Low';
  taskType: 'Regular Visit' | 'Special Task';
  excellentRating?: number;
  lat?: number;
  lng?: number;
  logoUrl?: string;
  workspace_id?: string;
  nomor_sk?: string;
  status_sk?: string;
  tgl_mulai_sk?: string;
  tgl_berakhir_sk?: string;
  masaKhidmat?: string;
  namaPembina?: string;
  namaSekretaris?: string;
  strukturKepengurusan?: PkStrukturItem[];
  driveFileId?: string;
  driveFileName?: string;
  driveFileUrl?: string;
}

const COLLECTION_NAME = 'pks';

const normalizePkTitle = (raw?: string) =>
  (raw || '')
    .toLowerCase()
    .replace(/^(pk|pimpinan komisariat)\s+/i, '')
    .replace(/[^a-z0-9]/g, '');

async function findMatchingPimpinanForPK(pkDocId: string, pkId?: string, namaPK?: string) {
  const byDocSnap = await getDocs(
    query(collection(db, 'pimpinan'), where('pkDocId', '==', pkDocId), limit(1))
  );
  if (!byDocSnap.empty) return byDocSnap.docs[0];

  if (pkId) {
    const byPkIdSnap = await getDocs(
      query(collection(db, 'pimpinan'), where('pkId', '==', pkId), limit(1))
    );
    if (!byPkIdSnap.empty) return byPkIdSnap.docs[0];
  }

  const targetKey = normalizePkTitle(namaPK);
  if (targetKey) {
    const byJenisSnap = await getDocs(
      query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(150))
    );
    return (
      byJenisSnap.docs.find((d) => {
        const item = d.data();
        const rawName =
          item._isEncrypted && item.namaLembaga
            ? decryptData(item.namaLembaga)
            : item.namaLembaga;
        return normalizePkTitle(rawName) === targetKey;
      }) || null
    );
  }

  return null;
}

export const pkService = {
  getPKsBaseQuery: () => query(collection(db, COLLECTION_NAME), orderBy('pkId', 'asc')),
  getPKsQuery: () => query(collection(db, COLLECTION_NAME), orderBy('pkId', 'asc'), limit(50)),

  addPK: async (data: Omit<MasterPK, 'id'>, userId: string) => {
    try {
      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: data.lat,
        primaryLng: data.lng,
        kecamatan: data.kecamatan,
        alamat: data.alamat,
        organisasi: data.organisasi,
      });

      const pkRef = makeDocRef(db, COLLECTION_NAME);
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);

      batch.set(pkRef, {
        ...data,
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        createdAt: nowIso,
        createdBy: userId,
      });

      try {
        const existingPimpinan = await findMatchingPimpinanForPK(
          pkRef.id,
          data.pkId,
          data.namaPK
        );
        if (!existingPimpinan) {
          const pimRef = makeDocRef(db, 'pimpinan');
          const pimPayload: any = {
            namaLembaga: data.namaPK,
            jenis: 'PK',
            namaKetua: data.namaKetua || '',
            noHp: data.noHp || '',
            email: data.emailKomisariat || '',
            alamatDomisili: data.alamat || '',
            masaKhidmat: data.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
            statusPimpinan: data.status || 'Aktif',
            organisasi: data.organisasi || 'IPNU',
            kecamatan: data.kecamatan || '',
            zona: data.zona || '',
            koorzon: data.koorzon || '',
            lat: resolvedCoords.lat,
            lng: resolvedCoords.lng,
            pkDocId: pkRef.id,
            pkId: data.pkId || '',
            jumlahAnggota: data.jumlahAnggota || 0,
            syncedFrom: 'pks',
            createdAt: nowIso,
            createdBy: userId,
          };
          ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
            if (pimPayload[f]) {
              const { encrypted } = encryptData(pimPayload[f]);
              pimPayload[f] = encrypted;
            }
          });
          pimPayload._isEncrypted = true;
          batch.set(pimRef, pimPayload);
        }
      } catch (syncErr) {
        console.warn('Sync to pimpinan warning:', syncErr);
      }

      await batch.commit();
      return pkRef;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME, auth);
      throw error;
    }
  },

  updatePK: async (id: string, data: Partial<MasterPK>, userId: string) => {
    try {
      const nextData: Partial<MasterPK> = { ...data };
      if (
        nextData.lat !== undefined ||
        nextData.lng !== undefined ||
        nextData.kecamatan !== undefined ||
        nextData.alamat !== undefined
      ) {
        const resolved = resolveEntityCoordinates({
          primaryLat: nextData.lat,
          primaryLng: nextData.lng,
          kecamatan: nextData.kecamatan,
          alamat: nextData.alamat,
          organisasi: nextData.organisasi,
        });
        nextData.lat = resolved.lat;
        nextData.lng = resolved.lng;
      }

      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      batch.update(doc(db, COLLECTION_NAME, id), {
        ...nextData,
        updatedAt: nowIso,
        updatedBy: userId,
      });

      try {
        const matchingDoc = await findMatchingPimpinanForPK(id, data.pkId, data.namaPK);
        if (matchingDoc) {
          const existing = matchingDoc.data();
          const shouldEncrypt = existing._isEncrypted === true;
          const wrapField = (val: string) =>
            shouldEncrypt && val ? encryptData(val).encrypted : val;

          const updatePayload: any = {
            pkDocId: id,
            updatedAt: nowIso,
          };
          if (data.pkId) updatePayload.pkId = data.pkId;
          if (data.namaPK) updatePayload.namaLembaga = wrapField(data.namaPK);
          if (data.namaKetua !== undefined) updatePayload.namaKetua = wrapField(data.namaKetua);
          if (data.noHp !== undefined) updatePayload.noHp = wrapField(data.noHp);
          if (data.emailKomisariat !== undefined) updatePayload.email = wrapField(data.emailKomisariat);
          if (data.alamat !== undefined) updatePayload.alamatDomisili = wrapField(data.alamat);
          if (data.status !== undefined) updatePayload.statusPimpinan = data.status;
          if (data.organisasi !== undefined) updatePayload.organisasi = data.organisasi;
          if (data.kecamatan !== undefined) updatePayload.kecamatan = data.kecamatan;
          if (data.zona !== undefined) updatePayload.zona = data.zona;
          if (data.koorzon !== undefined) updatePayload.koorzon = data.koorzon;
          if (data.jumlahAnggota !== undefined) updatePayload.jumlahAnggota = data.jumlahAnggota;
          if (isValidLatLng(nextData.lat, nextData.lng)) {
            updatePayload.lat = Number(nextData.lat);
            updatePayload.lng = Number(nextData.lng);
          }

          batch.update(doc(db, 'pimpinan', matchingDoc.id), updatePayload);
        }
      } catch (syncErr) {
        console.warn('Sync update to pimpinan warning:', syncErr);
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  deletePK: async (id: string) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, COLLECTION_NAME, id));

      try {
        const byDocSnap = await getDocs(
          query(collection(db, 'pimpinan'), where('pkDocId', '==', id), limit(1))
        );
        if (!byDocSnap.empty) {
          batch.delete(doc(db, 'pimpinan', byDocSnap.docs[0].id));
        }
      } catch (syncErr) {
        console.warn('Sync delete to pimpinan warning:', syncErr);
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  generatePkId: async (namaPK: string, zona: string) => {
    const countSnap = await getCountFromServer(
      query(collection(db, COLLECTION_NAME), where('zona', '==', zona))
    );
    const count = countSnap.data().count + 1;
    const cleanNama = namaPK.replace(/\s+/g, '').toUpperCase();
    const cleanZona = zona.replace(/\s+/g, '').toUpperCase();
    return `${cleanNama}_${cleanZona}_${String(count).padStart(3, '0')}`;
  },
};

