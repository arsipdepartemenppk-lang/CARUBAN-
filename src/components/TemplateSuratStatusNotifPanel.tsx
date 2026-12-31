import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  Loader2,
  MessageCircle,
  CheckCircle2,
  AlertCircle,
  Users,
  UserCheck,
  Send,
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  sendAdminNotification,
  sendWhatsAppNotification,
  type NotificationStatusTag,
} from '../utils/adminNotificationService';
import {
  buildSuratReviewWhatsAppMessage,
  buildWhatsAppLink,
  isValidWhatsAppNumber,
} from '../utils/whatsappUtils';

export interface TemplateSuratStatusNotifPanelProps {
  templateName?: string;
  letterNumber?: string;
  perihal?: string;
  kodeTingkat?: string;
  namaWilayah?: string;
  organisasi?: string;
  senderName?: string;
  senderRole?: string;
  senderUid?: string;
  showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

type ReviewAction = 'DISETUJUI' | 'REVISI' | 'DITOLAK';

const ALLOWED_SENDER_ROLES = new Set([
  'admin',
  'developer',
  'PC',
  'PAC',
  'PK',
  'PR',
  'Pengurus',
]);

const BROADCAST_ROLE_OPTIONS: { id: string; label: string }[] = [
  { id: 'admin', label: 'Admin/Dev' },
  { id: 'PC', label: 'PC' },
  { id: 'PAC', label: 'PAC' },
  { id: 'PK', label: 'PK' },
  { id: 'PR', label: 'PR' },
];

const REVISI_PRESETS = [
  'Koreksi penomoran surat sesuai indeks PP',
  'Lengkapi tanda tangan & stempel pimpinan',
  'Sesuaikan kop banom dan format tanggal',
];

const DEFAULT_NOTES: Record<ReviewAction, string> = {
  DISETUJUI: 'Telah diverifikasi dan memenuhi pedoman administrasi PP IPNU-IPPNU.',
  REVISI: 'Memerlukan revisi tata naskah/penomoran sesuai Pedoman Administrasi PP IPNU-IPPNU.',
  DITOLAK: 'Tidak dapat diproses karena ketidaksesuaian hierarki pimpinan atau persyaratan administrasi.',
};

interface SentDispatchResult {
  status: ReviewAction;
  targetLabel: string;
  timestamp: string;
  whatsappUrl: string;
  whatsappSent: boolean;
}

export const TemplateSuratStatusNotifPanel: React.FC<TemplateSuratStatusNotifPanelProps> = ({
  templateName,
  letterNumber,
  perihal,
  kodeTingkat,
  namaWilayah,
  organisasi,
  senderName,
  senderRole,
  senderUid,
  showToast,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [targetMode, setTargetMode] = useState<'broadcast' | 'direct'>('broadcast');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([
    'admin',
    'PC',
    'PAC',
    'PK',
    'PR',
  ]);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [note, setNote] = useState('');
  const [sendingStatus, setSendingStatus] = useState<ReviewAction | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [lastSent, setLastSent] = useState<SentDispatchResult | null>(null);

  const canSend = Boolean(senderRole && ALLOWED_SENDER_ROLES.has(senderRole));
  const cleanEmail = recipientEmail.trim().toLowerCase();
  const cleanPhone = recipientPhone.trim();
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
  const phoneValid = !cleanPhone || isValidWhatsAppNumber(cleanPhone);

  const waPreviewUrl = useMemo(() => {
    if (!cleanPhone || !isValidWhatsAppNumber(cleanPhone)) return '';
    const msg = buildSuratReviewWhatsAppMessage({
      status: 'Revisi',
      nomorSurat: letterNumber || '-',
      perihal: perihal || templateName || 'Surat Resmi',
      namaPengirim: recipientName.trim() || undefined,
      alasan: note.trim() || DEFAULT_NOTES.REVISI,
    });
    return buildWhatsAppLink(cleanPhone, msg);
  }, [cleanPhone, letterNumber, perihal, templateName, recipientName, note]);

  const toggleRole = (roleId: string) => {
    setSelectedRoles((prev) => {
      if (prev.includes(roleId)) {
        return prev.length > 1 ? prev.filter((r) => r !== roleId) : prev;
      }
      return [...prev, roleId];
    });
  };

  const handleSend = async (action: ReviewAction) => {
    if (sendingStatus) return;
    setErrorMessage('');

    if (!senderUid) {
      const msg = 'Anda harus masuk terlebih dahulu untuk mengirim notifikasi.';
      setErrorMessage(msg);
      showToast(msg, 'error');
      return;
    }

    if (!canSend) {
      const msg = 'Hanya akun pengurus atau admin yang dapat mengirim notifikasi status persuratan.';
      setErrorMessage(msg);
      showToast(msg, 'error');
      return;
    }

    if (targetMode === 'direct' && !emailValid) {
      const msg = 'Masukkan alamat email penerima yang valid.';
      setErrorMessage(msg);
      showToast(msg, 'warning');
      return;
    }

    if (targetMode === 'broadcast' && selectedRoles.length === 0) {
      const msg = 'Pilih minimal satu peran penerima siaran.';
      setErrorMessage(msg);
      showToast(msg, 'warning');
      return;
    }

    if (cleanPhone && !phoneValid) {
      const msg = 'Format nomor WhatsApp tidak valid (contoh: 081234567890).';
      setErrorMessage(msg);
      showToast(msg, 'warning');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const msg = 'Tidak dapat mengirim notifikasi saat offline. Periksa koneksi internet Anda.';
      setErrorMessage(msg);
      showToast(msg, 'error');
      return;
    }

    setSendingStatus(action);
    try {
      const docName = templateName || 'Surat Resmi';
      const docNumber = letterNumber || '-';
      const docPerihal = perihal || docName;
      const finalNote = note.trim().slice(0, 500) || DEFAULT_NOTES[action];

      const statusLabel: 'Diterima' | 'Ditolak' | 'Revisi' =
        action === 'DISETUJUI' ? 'Diterima' : action === 'DITOLAK' ? 'Ditolak' : 'Revisi';

      let waUrl = '';
      let waSent = false;
      let normalizedPhone = '';

      if (cleanPhone && phoneValid) {
        const waMsg = buildSuratReviewWhatsAppMessage({
          status: statusLabel,
          nomorSurat: docNumber,
          perihal: docPerihal,
          namaPengirim: recipientName.trim() || undefined,
          alasan: finalNote,
        });
        const waRes = await sendWhatsAppNotification({
          to: cleanPhone,
          message: waMsg,
          contextType: 'surat_template_review',
        });
        waUrl = waRes.waUrl;
        waSent = waRes.whatsappSent;
        normalizedPhone = waRes.normalizedPhone;
      }

      const title =
        action === 'DISETUJUI'
          ? `Surat Disetujui: ${docName}`
          : action === 'REVISI'
            ? `Revisi Administrasi Surat: ${docName}`
            : `Surat Ditolak: ${docName}`;

      const message =
        action === 'DISETUJUI'
          ? `Surat no. ${docNumber} perihal "${docPerihal}" telah disetujui oleh Pimpinan ${kodeTingkat || ''} ${namaWilayah || ''}. Catatan: ${finalNote}`
          : action === 'REVISI'
            ? `Surat no. ${docNumber} perihal "${docPerihal}" memerlukan revisi. Catatan: ${finalNote}`
            : `Pengajuan surat no. ${docNumber} perihal "${docPerihal}" ditolak. Alasan: ${finalNote}`;

      const targetRolesPayload =
        targetMode === 'broadcast'
          ? Array.from(
              new Set([
                ...selectedRoles,
                ...(selectedRoles.includes('admin') ? ['developer'] : []),
              ])
            )
          : undefined;

      const statusTag: NotificationStatusTag = action;
      const ok = await sendAdminNotification({
        title,
        message,
        category: 'PERSURATAN',
        statusTag,
        targetRole: targetMode === 'direct' ? 'user' : 'pengurus',
        ...(targetRolesPayload ? { targetRoles: targetRolesPayload } : {}),
        ...(targetMode === 'direct' ? { targetEmail: cleanEmail } : {}),
        ...(normalizedPhone ? { targetPhone: normalizedPhone } : {}),
        ...(waUrl ? { whatsappUrl: waUrl } : {}),
        reasonText: finalNote,
        targetTingkat: kodeTingkat || undefined,
        targetBanom: organisasi || undefined,
        letterNumber: docNumber,
        senderName: senderName || 'Sekretariat',
        senderRole: senderRole || kodeTingkat || 'PC',
        createdBy: senderUid,
        link: '/template-surat',
        type: action === 'DISETUJUI' ? 'success' : action === 'DITOLAK' ? 'error' : 'warning',
      });

      if (!ok) {
        const failMsg =
          'Gagal menyimpan notifikasi ke server. Pastikan koneksi aktif dan akun memiliki izin pengurus.';
        setErrorMessage(failMsg);
        showToast(failMsg, 'error');
        return;
      }

      const targetLabel =
        targetMode === 'direct'
          ? recipientName.trim()
            ? `${recipientName.trim()} (${cleanEmail})`
            : cleanEmail
          : selectedRoles
              .map((r) => BROADCAST_ROLE_OPTIONS.find((opt) => opt.id === r)?.label || r)
              .join(', ');

      setLastSent({
        status: action,
        targetLabel,
        timestamp: new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        whatsappUrl: waUrl,
        whatsappSent: waSent,
      });

      showToast(
        action === 'DISETUJUI'
          ? 'Notifikasi SURAT DISETUJUI berhasil tersimpan & dikirim.'
          : action === 'REVISI'
            ? 'Notifikasi REVISI berhasil tersimpan & dikirim.'
            : 'Notifikasi SURAT DITOLAK berhasil tersimpan & dikirim.',
        action === 'DITOLAK' ? 'warning' : 'success'
      );
    } catch (err: any) {
      const msg = err?.message
        ? `Gagal mengirim notifikasi: ${err.message}`
        : 'Terjadi kesalahan saat mengirim notifikasi.';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setSendingStatus(null);
    }
  };

  return (
    <div className="pt-2 border-t border-[var(--border-main)] space-y-2.5">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-400 hover:text-blue-300 cursor-pointer"
      >
        <ChevronDown size={14} className={cn('transition-transform', isOpen && 'rotate-180')} />
        <span>Kirim Notifikasi Status Persuratan</span>
      </button>

      {isOpen && (
        <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-3">
          {!canSend && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10.5px]">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>
                Hanya akun pengurus atau admin yang memiliki izin mengirim notifikasi status persuratan.
              </span>
            </div>
          )}

          {/* Mode Penerima */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] block">
              Penerima Notifikasi
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setTargetMode('broadcast')}
                className={cn(
                  'py-1.5 px-2.5 rounded-xl text-[10.5px] font-bold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                  targetMode === 'broadcast'
                    ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-400'
                    : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                )}
              >
                <Users size={12} />
                <span>Siaran Pengurus</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('direct')}
                className={cn(
                  'py-1.5 px-2.5 rounded-xl text-[10.5px] font-bold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                  targetMode === 'direct'
                    ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-400'
                    : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                )}
              >
                <UserCheck size={12} />
                <span>Penerima Spesifik</span>
              </button>
            </div>

            {targetMode === 'broadcast' ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {BROADCAST_ROLE_OPTIONS.map((opt) => {
                  const active = selectedRoles.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleRole(opt.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer',
                        active
                          ? 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                          : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="Email akun penerima *"
                  className={cn(
                    'w-full bg-[var(--bg-card)] border rounded-xl px-2.5 py-1.5 text-[11px] outline-none',
                    recipientEmail && !emailValid
                      ? 'border-rose-500/60'
                      : 'border-[var(--border-main)] focus:border-emerald-500'
                  )}
                />
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Nama penerima (opsional)"
                  className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] focus:border-emerald-500 rounded-xl px-2.5 py-1.5 text-[11px] outline-none"
                />
              </div>
            )}
          </div>

          {/* Catatan Revisi / Alasan */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                Catatan / Instruksi Revisi
              </label>
              <span className="text-[9.5px] text-[var(--text-muted)]">{note.length}/500</span>
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              rows={2}
              placeholder="Contoh: Mohon perbaiki indeks nomor surat dan lengkapi stempel basah."
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] focus:border-emerald-500 rounded-xl px-2.5 py-2 text-[11px] outline-none resize-none"
            />
            <div className="flex flex-wrap gap-1">
              {REVISI_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNote(preset)}
                  className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] hover:bg-amber-500/15 border border-[var(--border-main)] text-[9.5px] text-[var(--text-muted)] hover:text-amber-400 transition-colors cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>

          {/* WhatsApp Opsional */}
          <div className="space-y-1">
            <label className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] block">
              No. WhatsApp Tujuan (Opsional)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="tel"
                inputMode="tel"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="081234567890"
                className={cn(
                  'flex-1 bg-[var(--bg-card)] border rounded-xl px-2.5 py-1.5 text-[11px] font-mono outline-none',
                  cleanPhone && !phoneValid
                    ? 'border-rose-500/60'
                    : 'border-[var(--border-main)] focus:border-emerald-500'
                )}
              />
              {waPreviewUrl && (
                <a
                  href={waPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Buka pesan draf revisi di WhatsApp"
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <MessageCircle size={12} />
                  <span>WA</span>
                </a>
              )}
            </div>
            {cleanPhone && !phoneValid && (
              <p className="text-[10px] text-rose-400">
                Gunakan nomor Indonesia yang valid (mis. 0812... atau 62812...).
              </p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={Boolean(sendingStatus) || !canSend}
              onClick={() => handleSend('DISETUJUI')}
              className="py-2 px-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              {sendingStatus === 'DISETUJUI' ? <Loader2 size={12} className="animate-spin" /> : <Send size={11} />}
              <span>Disetujui</span>
            </button>

            <button
              type="button"
              disabled={Boolean(sendingStatus) || !canSend}
              onClick={() => handleSend('REVISI')}
              className="py-2 px-2 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              {sendingStatus === 'REVISI' ? <Loader2 size={12} className="animate-spin" /> : <Send size={11} />}
              <span>Revisi</span>
            </button>

            <button
              type="button"
              disabled={Boolean(sendingStatus) || !canSend}
              onClick={() => handleSend('DITOLAK')}
              className="py-2 px-2 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              {sendingStatus === 'DITOLAK' ? <Loader2 size={12} className="animate-spin" /> : <Send size={11} />}
              <span>Ditolak</span>
            </button>
          </div>

          {errorMessage && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[10.5px]">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {lastSent && !errorMessage && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
              <div className="flex items-start gap-2 text-emerald-400 text-[10.5px]">
                <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold">
                    Terkirim ({lastSent.status === 'DISETUJUI' ? 'Disetujui' : lastSent.status === 'REVISI' ? 'Revisi' : 'Ditolak'}) · {lastSent.timestamp}
                  </p>
                  <p className="text-[10px] opacity-85 truncate">
                    Tujuan: {lastSent.targetLabel}
                  </p>
                </div>
              </div>
              {lastSent.whatsappUrl && (
                <a
                  href={lastSent.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                >
                  <MessageCircle size={12} />
                  <span>
                    {lastSent.whatsappSent
                      ? 'WhatsApp Terkirim Otomatis (Lihat Tautan)'
                      : 'Lanjutkan Kirim via WhatsApp'}
                  </span>
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
