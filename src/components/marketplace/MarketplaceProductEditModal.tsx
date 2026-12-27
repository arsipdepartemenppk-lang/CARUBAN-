import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import { Loader2, Trash2, Upload, X } from 'lucide-react';
import { db } from '../../firebase';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { uploadMedia } from '../../utils/uploadUtils';
import { slugifyStoreId } from '../../services/marketplaceStoreSync';
import type { MarketplaceStoreGroup } from '../../data/marketplaceStores';
import {
  type MarketplaceItem,
  type MarketplaceStatus,
} from '../../types/marketplacePayment';
import {
  buildQuickEditMarketplacePayload,
  getProductFormCopy,
  inferMenuCategoryFromSubCategory,
  inferProductSubCategory,
  isSafeProductImageUrl,
} from '../../utils/marketplaceProductForm';
import { MarketplaceImage, looksLikeWebpageUrl } from './MarketplaceImage';

interface MarketplaceProductEditModalProps {
  isOpen: boolean;
  item: MarketplaceItem | null;
  storeGroup?: MarketplaceStoreGroup | null;
  onClose: () => void;
  onSaved?: (updated: Partial<MarketplaceItem>) => void;
}

const STATUS_OPTIONS: MarketplaceStatus[] = ['Tersedia', 'Pre-Order', 'Habis'];

export const MarketplaceProductEditModal: React.FC<MarketplaceProductEditModalProps> = ({
  isOpen,
  item,
  storeGroup,
  onClose,
  onSaved,
}) => {
  const { user, userData } = useFirebase();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveCategory = storeGroup?.profile.category || item?.category || 'Lainnya';
  const copy = getProductFormCopy(effectiveCategory);

  const [title, setTitle] = useState('');
  const [productSubCategory, setProductSubCategory] = useState('');
  const [price, setPrice] = useState('');
  const [promoBadge, setPromoBadge] = useState('');
  const [itemsText, setItemsText] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('');
  const [status, setStatus] = useState<MarketplaceStatus>('Tersedia');
  const [imageUrl, setImageUrl] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen || !item) return;
    setTitle(item.title || '');
    setProductSubCategory(inferProductSubCategory(item, effectiveCategory));
    setPrice(String(Number.isFinite(item.price) ? item.price : 0));
    setPromoBadge(item.promoBadge || '');
    setItemsText(item.itemsText || '');
    setDescription(item.description || '');
    setUnit(item.unit || copy.unitSuggestions[0] || 'pcs');
    setStatus(item.status || 'Tersedia');
    const initialImg =
      item.imageUrl && !looksLikeWebpageUrl(item.imageUrl) && isSafeProductImageUrl(item.imageUrl)
        ? item.imageUrl
        : '';
    setImageUrl(initialImg);
    setSelectedFileName('');
    setFormError('');
  }, [isOpen, item?.id, effectiveCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, isUploading, onClose]);

  if (!isOpen || !item) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) {
      setFormError('Pilih berkas gambar (JPG, PNG, atau WebP).');
      return;
    }
    setFormError('');
    setSelectedFileName(file.name);
    setIsUploading(true);
    try {
      const uploadedUrl = await uploadMedia(file, 'marketplace', user.uid);
      setImageUrl(uploadedUrl);
      showToast('Foto berhasil diunggah.', 'success');
    } catch (err: any) {
      setSelectedFileName('');
      const msg = err?.message || 'Gagal mengunggah foto produk.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemovePhoto = () => {
    setImageUrl('');
    setSelectedFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setFormError('Silakan masuk terlebih dahulu.');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError(`${copy.nameLabel} wajib diisi.`);
      return;
    }
    const numericPrice = Number(price.replace(/[^\d]/g, ''));
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setFormError('Harga harus berupa angka yang valid.');
      return;
    }

    setFormError('');
    setIsSaving(true);
    try {
      const isSeedItem = Boolean(item.isCatalogSeed || item.id.startsWith('seed-'));
      const forUpdate = !isSeedItem;
      const nowIso = new Date().toISOString();
      const payload = buildQuickEditMarketplacePayload({
        sourceItem: item,
        currentUid: user.uid,
        currentUserName: userData?.displayName || user.displayName || 'Pengurus',
        title: cleanTitle,
        productSubCategory,
        price: numericPrice,
        unit,
        status,
        promoBadge,
        itemsText,
        description,
        imageUrl,
        forUpdate,
        nowIso,
      });

      let savedDocId = item.id;
      if (forUpdate) {
        await updateDoc(doc(db, 'marketplace_items', item.id), payload);
      } else {
        const ref = await addDoc(collection(db, 'marketplace_items'), payload);
        savedDocId = ref.id;
      }

      // Best-effort sync to stores/{storeId}/items/{itemId} when store document exists
      const targetStoreId = storeGroup?.storeId || item.storeId;
      if (targetStoreId && storeGroup?.hasFirestoreRecord && /^[a-zA-Z0-9_-]{4,80}$/.test(targetStoreId)) {
        try {
          const subItemId = `item-${slugifyStoreId(item.code || cleanTitle)}`.slice(0, 70);
          const nextMenuCat = inferMenuCategoryFromSubCategory(productSubCategory, item.menuCategory);
          await setDoc(
            doc(db, 'stores', targetStoreId, 'items', subItemId),
            {
              ...(item.code ? { code: String(item.code).slice(0, 40) } : {}),
              title: cleanTitle.slice(0, 140),
              menuCategory: nextMenuCat === 'Paket' ? 'Paket' : 'Satuan',
              price: Math.round(numericPrice),
              unit: (unit.trim() || item.unit || 'pcs').slice(0, 40),
              status,
              imageUrl: String(payload.imageUrl || '').slice(0, 120000),
              description: description.trim().slice(0, 500),
              itemsText: itemsText.trim().slice(0, 300),
              promoBadge: promoBadge.trim().slice(0, 40),
              updatedAt: nowIso,
            },
            { merge: true }
          );
        } catch {
          // Non-blocking sync when store subcollection is unavailable
        }
      }

      showToast(`${cleanTitle} berhasil diperbarui.`, 'success');
      onSaved?.({
        id: savedDocId,
        isCatalogSeed: false,
        title: String(payload.title),
        price: Number(payload.price),
        unit: String(payload.unit),
        status: payload.status as MarketplaceStatus,
        promoBadge: String(payload.promoBadge || ''),
        itemsText: String(payload.itemsText || ''),
        productSubCategory: String(payload.productSubCategory || ''),
        menuCategory: payload.menuCategory as MarketplaceItem['menuCategory'],
        description: String(payload.description || ''),
        imageUrl: String(payload.imageUrl || ''),
        updatedAt: nowIso,
      });
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Gagal memperbarui produk. Periksa izin pemilik toko.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!isSaving && !isUploading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-edit-product-title"
        className="w-full sm:max-w-md bg-[var(--bg-card)] border border-[var(--border-main)] rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="quick-edit-product-title"
              className="text-base font-black text-[var(--text-main)] leading-tight"
            >
              {copy.heading}
            </h2>
            {(storeGroup?.profile.name || item.storeName) && (
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {storeGroup?.profile.name || item.storeName} · {effectiveCategory}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={isSaving || isUploading}
            onClick={onClose}
            className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <span>Batal Edit</span>
            <X size={14} className="sm:hidden" />
          </button>
        </div>

        {/* Form Body */}
        <form id="quick-edit-product-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-semibold text-rose-600 dark:text-rose-400">
              {formError}
            </div>
          )}

          {/* Nama Produk / Menu */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-title"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              {copy.nameLabel} <span className="text-rose-500">*</span>
            </label>
            <input
              id="qe-title"
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={copy.namePlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          {/* Sub-Kategori (disesuaikan jenis produk toko) */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-subcat"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              {copy.subCategoryLabel}
            </label>
            <select
              id="qe-subcat"
              value={productSubCategory}
              onChange={(e) => setProductSubCategory(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
            >
              {copy.subCategoryOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          {/* Harga */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-price"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              Harga (Rp) <span className="text-rose-500">*</span>
            </label>
            <input
              id="qe-price"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000000000}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="6000"
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm font-semibold tabular-nums text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          {/* Status & Satuan */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="qe-status"
                className="block text-xs font-bold text-[var(--text-main)]"
              >
                Status
              </label>
              <select
                id="qe-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as MarketplaceStatus)}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="qe-unit"
                className="block text-xs font-bold text-[var(--text-main)]"
              >
                Satuan
              </label>
              <input
                id="qe-unit"
                type="text"
                maxLength={40}
                list="qe-unit-suggestions"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder={copy.unitPlaceholder}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
              />
              <datalist id="qe-unit-suggestions">
                {copy.unitSuggestions.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Label Singkat */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-badge"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              {copy.badgeLabel}
            </label>
            <input
              id="qe-badge"
              type="text"
              maxLength={40}
              value={promoBadge}
              onChange={(e) => setPromoBadge(e.target.value)}
              placeholder={copy.badgePlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          {/* Info Kemasan / Spesifikasi / Format / Output */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-extra"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              {copy.extraInfoLabel}
            </label>
            <input
              id="qe-extra"
              type="text"
              maxLength={300}
              value={itemsText}
              onChange={(e) => setItemsText(e.target.value)}
              placeholder={copy.extraInfoPlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm text-[var(--text-main)] focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          {/* Deskripsi */}
          <div className="space-y-1.5">
            <label
              htmlFor="qe-desc"
              className="block text-xs font-bold text-[var(--text-main)]"
            >
              {copy.descriptionLabel}
            </label>
            <textarea
              id="qe-desc"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={copy.descriptionPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-sm text-[var(--text-main)] leading-relaxed focus:outline-none focus:border-emerald-500 transition-colors resize-y"
            />
          </div>

          {/* Foto Produk */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[var(--text-main)]">
              {copy.photoLabel}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="sr-only"
              id="qe-photo-file"
            />
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                disabled={isUploading || isSaving}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/50 text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isUploading ? (
                  <Loader2 size={14} className="animate-spin text-emerald-500" />
                ) : (
                  <Upload size={14} className="text-emerald-500" />
                )}
                <span>{isUploading ? 'Mengunggah...' : 'Pilih File'}</span>
              </button>
              <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                {selectedFileName || (imageUrl ? 'Foto terpasang' : 'Tidak ada file yang dipilih')}
              </span>
            </div>

            {imageUrl ? (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={isSaving || isUploading}
                  onClick={handleRemovePhoto}
                  className="text-xs font-bold text-rose-500 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 size={12} />
                  <span>Hapus Foto</span>
                </button>
                <div className="flex items-center gap-3">
                  <div className="w-24 h-20 rounded-xl overflow-hidden bg-[var(--bg-app)] border border-[var(--border-main)] shrink-0 flex items-center justify-center">
                    <MarketplaceImage
                      imageUrl={imageUrl}
                      storeName={storeGroup?.profile.name || item.storeName}
                      storeMode={item.storeMode}
                      alt={title || item.title}
                      iconSize={22}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Foto otomatis diperkecil agar penyimpanan ringan.
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)]">
                Foto otomatis diperkecil agar penyimpanan ringan.
              </p>
            )}
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-main)] bg-[var(--bg-card)] flex items-center justify-end gap-2 shrink-0">
          <button
            type="submit"
            form="quick-edit-product-form"
            disabled={isSaving || isUploading}
            className="h-10 px-5 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            {isSaving && <Loader2 size={15} className="animate-spin" />}
            <span>{isSaving ? 'Menyimpan...' : copy.submitLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
