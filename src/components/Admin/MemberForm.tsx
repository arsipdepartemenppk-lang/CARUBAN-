import React, { useState } from 'react';
import { useFirebase } from '../FirebaseProvider';
import { collection, addDoc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { auth } from '../../firebase';

export default function MemberForm() {
  const { db, user } = useFirebase();
  const [namaLengkap, setNamaLengkap] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !namaLengkap.trim()) return;
    setStatusMessage(null);
    try {
      await addDoc(collection(db, 'members'), {
        userId: user.uid,
        namaLengkap: namaLengkap.trim(),
        createdAt: new Date().toISOString()
      });
      setNamaLengkap('');
      setStatusMessage('Anggota berhasil disimpan');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'members', auth);
      setStatusMessage('Gagal menyimpan anggota');
    }
  };

  return (
    <div className="p-4">
      <h2 className="text-xl font-bold mb-4">Form Anggota</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <input 
          type="text" 
          value={namaLengkap} 
          onChange={e => setNamaLengkap(e.target.value)} 
          placeholder="Nama Lengkap" 
          className="w-full p-2 border rounded" 
        />
        {statusMessage && (
          <p className="text-sm font-medium text-emerald-600">{statusMessage}</p>
        )}
        <button type="submit" className="w-full bg-emerald-600 text-white p-2 rounded">Simpan</button>
      </form>
    </div>
  );
}
