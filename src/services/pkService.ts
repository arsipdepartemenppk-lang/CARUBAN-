import { collection, addDoc, updateDoc, deleteDoc, doc, query, orderBy, getDocs, limit } from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { auth } from '../firebase';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { isValidLatLng, resolveEntityCoordinates } from '../utils/coordinateSync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';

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

export const pkService = {
  getPKsQuery: () => query(collection(db, COLLECTION_NAME), orderBy('pkId', 'asc'), limit(500)),
  
  addPK: async (data: Omit<MasterPK, 'id'>, userId: string) => {
    try {
      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: data.lat,
        primaryLng: data.lng,
        kecamatan: data.kecamatan,
        alamat: data.alamat,
        organisasi: data.organisasi,
      });

      const docRef = await addDoc(collection(db, COLLECTION_NAME), {
        ...data,
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        createdAt: new Date().toISOString(),
        createdBy: userId
      });

      // Synchronize into pimpinan collection
      try {
        const pimpinanQuery = query(collection(db, 'pimpinan'));
        const pimpinanSnap = await getDocs(pimpinanQuery);
        const targetKey = normalizePkTitle(data.namaPK);
        const existingPimpinan = pimpinanSnap.docs.find(d => {
          const item = d.data();
          const rawName = item._isEncrypted && item.namaLembaga ? decryptData(item.namaLembaga) : item.namaLembaga;
          return (
            item.jenis === 'PK' &&
            (item.pkDocId === docRef.id ||
              (data.pkId && item.pkId === data.pkId) ||
              (targetKey && normalizePkTitle(rawName) === targetKey))
          );
        });

        if (!existingPimpinan) {
          const pimPayload: any = {
            namaLembaga: data.namaPK,
            jenis: 'PK',
            namaKetua: data.namaKetua || '',
            noHp: data.noHp || '',
            email: data.emailKomisariat || '',
            alamatDomisili: data.alamat || '',
            masaKhidmat: computeDefaultMasaKhidmatPeriod('PK'),
            statusPimpinan: data.status || 'Aktif',
            organisasi: data.organisasi || 'IPNU',
            kecamatan: data.kecamatan || '',
            zona: data.zona || '',
            koorzon: data.koorzon || '',
            lat: resolvedCoords.lat,
            lng: resolvedCoords.lng,
            pkDocId: docRef.id,
            pkId: data.pkId || '',
            jumlahAnggota: data.jumlahAnggota || 0,
            syncedFrom: 'pks',
            createdAt: new Date().toISOString(),
            createdBy: userId
          };
          ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
            if (pimPayload[f]) {
              const { encrypted } = encryptData(pimPayload[f]);
              pimPayload[f] = encrypted;
            }
          });
          pimPayload._isEncrypted = true;
          await addDoc(collection(db, 'pimpinan'), pimPayload);
        }
      } catch (syncErr) {
        console.warn('Sync to pimpinan warning:', syncErr);
      }

      return docRef;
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

      await updateDoc(doc(db, COLLECTION_NAME, id), {
        ...nextData,
        updatedAt: new Date().toISOString(),
        updatedBy: userId
      });

      // Synchronize update into pimpinan collection
      try {
        const pimpinanQuery = query(collection(db, 'pimpinan'));
        const pimpinanSnap = await getDocs(pimpinanQuery);
        const targetKey = normalizePkTitle(data.namaPK);
        const matchingDoc = pimpinanSnap.docs.find(d => {
          const item = d.data();
          const rawName = item._isEncrypted && item.namaLembaga ? decryptData(item.namaLembaga) : item.namaLembaga;
          return (
            item.jenis === 'PK' &&
            (item.pkDocId === id ||
              (data.pkId && item.pkId === data.pkId) ||
              (targetKey && normalizePkTitle(rawName) === targetKey))
          );
        });

        if (matchingDoc) {
          const existing = matchingDoc.data();
          const shouldEncrypt = existing._isEncrypted === true;
          const wrapField = (val: string) => (shouldEncrypt && val ? encryptData(val).encrypted : val);

          const updatePayload: any = {
            pkDocId: id,
            updatedAt: new Date().toISOString()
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

          await updateDoc(doc(db, 'pimpinan', matchingDoc.id), updatePayload);
        }
      } catch (syncErr) {
        console.warn('Sync update to pimpinan warning:', syncErr);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  deletePK: async (id: string) => {
    try {
      await deleteDoc(doc(db, COLLECTION_NAME, id));

      // Optionally delete or unlink from pimpinan collection
      try {
        const pimpinanQuery = query(collection(db, 'pimpinan'));
        const pimpinanSnap = await getDocs(pimpinanQuery);
        const matchingDoc = pimpinanSnap.docs.find(d => {
          const item = d.data();
          return item.jenis === 'PK' && item.pkDocId === id;
        });
        if (matchingDoc) {
          await deleteDoc(doc(db, 'pimpinan', matchingDoc.id));
        }
      } catch (syncErr) {
        console.warn('Sync delete to pimpinan warning:', syncErr);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  generatePkId: async (namaPK: string, zona: string) => {
    const q = query(collection(db, COLLECTION_NAME));
    const snapshot = await getDocs(q);
    const pksInZona = snapshot.docs.filter(doc => doc.data().zona === zona);
    const count = pksInZona.length + 1;
    const cleanNama = namaPK.replace(/\s+/g, '').toUpperCase();
    const cleanZona = zona.replace(/\s+/g, '').toUpperCase();
    return `${cleanNama}_${cleanZona}_${String(count).padStart(3, '0')}`;
  }
};
