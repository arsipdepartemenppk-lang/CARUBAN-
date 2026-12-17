import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Edit2, X, Save } from 'lucide-react';
import { collection, addDoc, getDocs, deleteDoc, doc, updateDoc, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import {
  isAdminOrDeveloper,
  canCreateLetterTemplate,
  getAllowedOrgTiers,
  getDefaultOrgTier,
  type OrgTier,
} from '../utils/rbac';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';

interface Template {
  id: string;
  name: string;
  type: string;
  body: string;
  tingkat?: OrgTier;
  tingkatWewenang?: OrgTier[];
  createdBy?: string;
  createdAt?: string;
}

export const LetterTemplates: React.FC = () => {
  const { user, role } = useFirebase();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canCreateTemplate = canCreateLetterTemplate(role);
  const allowedTiers = getAllowedOrgTiers(role);
  const defaultTier = getDefaultOrgTier(role);
  const selectableTiers: OrgTier[] = canEditDatabase
    ? ['PC', 'PAC', 'PK', 'PR']
    : allowedTiers.length > 0
      ? allowedTiers
      : ['PR'];

  const [templates, setTemplates] = useState<Template[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState<{
    name: string;
    type: string;
    body: string;
    tingkat: OrgTier;
  }>({ name: '', type: '', body: '', tingkat: defaultTier });
  const [editingId, setEditingId] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!canEditDatabase && allowedTiers.length > 0) {
      setFormData(prev =>
        allowedTiers.includes(prev.tingkat) ? prev : { ...prev, tingkat: defaultTier }
      );
    }
  }, [role, defaultTier, canEditDatabase]);

  useEffect(() => {
    const fetchTemplates = async () => {
      try {
        const snapshot = await getDocs(
          query(collection(db, 'letterTemplates'), orderBy('name', 'asc'), limit(200))
        );
        setTemplates(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Template)));
      } catch (err) {
        console.warn('Error fetching letter templates:', err);
      }
    };
    fetchTemplates();
  }, []);

  const handleSave = async () => {
    if (editingId && !canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mengedit template surat.', 'error');
      return;
    }
    if (!editingId && !canCreateTemplate) {
      showToast('Akses ditolak: Akun Anda hanya memiliki mode baca untuk template surat.', 'error');
      return;
    }
    if (!editingId && !canEditDatabase && !allowedTiers.includes(formData.tingkat)) {
      showToast(`Akses ditolak: Tingkatan ${role} hanya berwenang membuat template tingkat ${allowedTiers.join(', ')}.`, 'error');
      return;
    }
    if (!formData.name.trim() || !formData.body.trim()) {
      showToast('Nama dan isi template wajib diisi', 'error');
      return;
    }

    try {
      if (editingId) {
        await updateDoc(doc(db, 'letterTemplates', editingId), {
          name: formData.name.trim(),
          type: formData.type.trim(),
          body: formData.body,
          tingkat: formData.tingkat,
          tingkatWewenang: [formData.tingkat],
        });
        setTemplates(templates.map(t => (t.id === editingId ? { ...t, ...formData } : t)));
      } else {
        const newPayload = {
          name: formData.name.trim(),
          type: formData.type.trim() || 'Umum',
          body: formData.body,
          tingkat: formData.tingkat,
          tingkatWewenang: [formData.tingkat],
          createdBy: user?.uid || 'system',
          createdAt: new Date().toISOString(),
        };
        const docRef = await addDoc(collection(db, 'letterTemplates'), newPayload);
        setTemplates([...templates, { id: docRef.id, ...newPayload }]);
      }
      setIsModalOpen(false);
      setFormData({ name: '', type: '', body: '', tingkat: defaultTier });
      setEditingId(null);
      showToast('Template berhasil disimpan', 'success');
    } catch (err: any) {
      showToast('Gagal menyimpan template: ' + (err?.message || 'Error database'), 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus template surat.', 'error');
      return;
    }
    await deleteDoc(doc(db, 'letterTemplates', id));
    setTemplates(templates.filter(t => t.id !== id));
    showToast('Template berhasil dihapus', 'success');
  };

  return (
    <div className="p-8 min-h-screen text-[var(--text-main)] space-y-6">
      <h1 className="text-3xl font-black">Letter Templates</h1>
      {!canEditDatabase && (
        <ReadOnlyBanner
          role={role}
          moduleName="Template Surat"
          allowedTiers={canCreateTemplate ? allowedTiers : undefined}
          actionLabel="template surat baru"
        />
      )}
      {canCreateTemplate && (
        <button
          onClick={() => {
            setEditingId(null);
            setFormData({ name: '', type: '', body: '', tingkat: defaultTier });
            setIsModalOpen(true);
          }}
          className="bg-emerald-600 hover:bg-emerald-500 px-6 py-3 rounded-xl font-bold flex items-center gap-2 text-white"
        >
          <Plus size={20} /> Tambah Template
        </button>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {templates.map(t => (
          <div key={t.id} className="bg-[var(--bg-card)] p-6 rounded-2xl border border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="font-bold text-lg">{t.name}</h3>
              {t.tingkat && (
                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-teal-500/15 text-teal-600 dark:text-teal-400 border border-teal-500/25">
                  {t.tingkat}
                </span>
              )}
            </div>
            <p className="text-[var(--text-muted)] text-sm mb-4">{t.type}</p>
            {canEditDatabase && (
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditingId(t.id);
                    setFormData({
                      name: t.name,
                      type: t.type,
                      body: t.body,
                      tingkat: t.tingkat || defaultTier,
                    });
                    setIsModalOpen(true);
                  }}
                  className="p-2 bg-[var(--bg-app)] rounded-lg border border-[var(--border-main)]"
                >
                  <Edit2 size={16} />
                </button>
                <button onClick={() => handleDelete(t.id)} className="p-2 bg-rose-900/20 text-rose-500 rounded-lg">
                  <Trash2 size={16} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border-main)] p-6 rounded-3xl w-full max-w-lg">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-black text-[var(--text-main)]">{editingId ? 'Edit Template' : 'Tambah Template'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)]"><X /></button>
            </div>
            <select
              value={formData.tingkat}
              onChange={(e) => setFormData({ ...formData, tingkat: e.target.value as OrgTier })}
              className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 mb-4 text-[var(--text-main)]"
            >
              {selectableTiers.map(tier => (
                <option key={tier} value={tier}>Tingkat {tier}</option>
              ))}
            </select>
            <input type="text" placeholder="Nama Template" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 mb-4 text-[var(--text-main)]" />
            <input type="text" placeholder="Tipe" value={formData.type} onChange={(e) => setFormData({...formData, type: e.target.value})} className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 mb-4 text-[var(--text-main)]" />
            <textarea placeholder="Isi Template" value={formData.body} onChange={(e) => setFormData({...formData, body: e.target.value})} className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 mb-4 h-32 text-[var(--text-main)]" />
            <button onClick={handleSave} className="w-full bg-emerald-600 hover:bg-emerald-500 py-3 rounded-xl font-bold flex items-center justify-center gap-2 text-white">
              <Save size={20} /> Simpan
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default LetterTemplates;
