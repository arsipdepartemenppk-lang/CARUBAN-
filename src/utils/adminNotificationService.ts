import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { authFetch } from './authFetch';
import { toJSDate } from './dateUtils';
import {
  buildAccountVerificationWhatsAppMessage,
  buildAgendaWhatsAppMessage,
  buildCoreEvaluationWhatsAppMessage,
  buildSuratReviewWhatsAppMessage,
  buildVisitasiWhatsAppMessage,
  buildWhatsAppLink,
  normalizeWhatsAppNumber,
} from './whatsappUtils';

export type NotificationCategory =
  | 'PERSURATAN'
  | 'DATABASE'
  | 'KOORDINASI_ORGANISASI'
  | 'AGENDA'
  | 'VISITASI'
  | 'CORE'
  | 'KEANGGOTAAN'
  | 'CHAT'
  | 'MARKETPLACE';

export type NotificationStatusTag =
  | 'DISETUJUI'
  | 'DITOLAK'
  | 'REVISI'
  | 'PERMOHONAN'
  | 'PERUBAHAN_DATA'
  | 'INFORMASI'
  | 'AGENDA_BARU'
  | 'VISITASI_BARU'
  | 'EVALUASI_CORE'
  | 'VERIFIKASI_AKUN'
  | 'PENDAFTARAN_BARU'
  | 'PESANAN_MASUK'
  | 'BUKTI_BAYAR'
  | 'PEMBAYARAN_BERHASIL'
  | 'PEMBAYARAN_GAGAL'
  | 'STATUS_PESANAN';

export type NotificationTargetRole =
  | 'all'
  | 'admin'
  | 'pengurus'
  | 'PC'
  | 'PAC'
  | 'PK'
  | 'PR'
  | 'Anggota'
  | 'user';

export interface NotificationPreferences {
  enableAll: boolean;
  enableAgenda: boolean;
  enablePersuratan: boolean;
  enableVisitasiCore: boolean;
  enableKeanggotaan: boolean;
  enableMarketplace: boolean;
  enableChat: boolean;
  enableKoordinasi: boolean;
  enablePC: boolean;
  enablePAC: boolean;
  enablePK: boolean;
  enablePR: boolean;
  enableUser: boolean;
  quietHours: boolean;
  quietStart: string;
  quietEnd: string;
  enableWhatsApp: boolean;
  whatsappEvents: {
    suratReview: boolean;
    agenda: boolean;
    visitasi: boolean;
    core: boolean;
    akun: boolean;
  };
  scheduledReminders: { id: string; title: string; date: string; type: 'deadline' | 'visit' }[];
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enableAll: true,
  enableAgenda: true,
  enablePersuratan: true,
  enableVisitasiCore: true,
  enableKeanggotaan: true,
  enableMarketplace: true,
  enableChat: true,
  enableKoordinasi: true,
  enablePC: true,
  enablePAC: true,
  enablePK: true,
  enablePR: true,
  enableUser: true,
  quietHours: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  enableWhatsApp: true,
  whatsappEvents: {
    suratReview: true,
    agenda: true,
    visitasi: true,
    core: true,
    akun: true,
  },
  scheduledReminders: [],
};

export interface NotificationUserStateEntry {
  read?: boolean;
  dismissed?: boolean;
  updatedAt?: string;
}

export type NotificationUserStateMap = Record<string, NotificationUserStateEntry>;

const WIB_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Mengembalikan kunci tanggal YYYY-MM-DD dalam zona waktu WIB (Asia/Jakarta).
 */
export function getWibDateKey(dateInput?: any): string {
  const jsDate = toJSDate(dateInput);
  if (!Number.isFinite(jsDate.getTime())) {
    return WIB_DATE_FORMATTER.format(new Date());
  }
  return WIB_DATE_FORMATTER.format(jsDate);
}

/**
 * Memperluas targetRoles dengan jenjang induk (PC untuk PAC/PK; PAC & PC untuk PR)
 * agar listener Firestore non-admin selalu menerima notifikasi hierarki bawahnya.
 * Tidak mengubah notifikasi privat atau Marketplace agar aturan Firestore tetap ketat.
 */
export function expandHierarchyTargetRoles(params: {
  category?: NotificationCategory;
  targetRole?: NotificationTargetRole;
  targetRoles?: string[];
  targetUserId?: string;
  targetEmail?: string;
}): string[] | undefined {
  const { category, targetRole, targetRoles, targetUserId, targetEmail } = params;
  const hasExplicitPrivateRecipient = Boolean(targetUserId || (targetEmail && targetEmail.trim()));
  const baseRoles = Array.isArray(targetRoles) ? targetRoles.filter(Boolean) : [];

  if (category === 'MARKETPLACE') {
    return baseRoles.length > 0 ? Array.from(new Set(baseRoles)) : undefined;
  }

  if (
    hasExplicitPrivateRecipient &&
    (!targetRole || targetRole === 'user') &&
    baseRoles.length === 0
  ) {
    return undefined;
  }

  if (targetRole === 'all' && baseRoles.length === 0) {
    return undefined;
  }

  const expanded = new Set<string>(baseRoles);
  if (targetRole === 'PAC' || targetRole === 'PK') {
    expanded.add(targetRole);
    expanded.add('PC');
    expanded.add('admin');
    expanded.add('developer');
  } else if (targetRole === 'PR') {
    expanded.add('PR');
    expanded.add('PAC');
    expanded.add('PC');
    expanded.add('admin');
    expanded.add('developer');
  }

  if (expanded.has('PAC') || expanded.has('PK')) {
    expanded.add('PC');
  }
  if (expanded.has('PR')) {
    expanded.add('PAC');
    expanded.add('PC');
  }

  return expanded.size > 0 ? Array.from(expanded) : undefined;
}

export function mergeNotificationPreferences(
  raw?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  const r = raw || {};
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...r,
    whatsappEvents: {
      ...DEFAULT_NOTIFICATION_PREFERENCES.whatsappEvents,
      ...(r.whatsappEvents || {}),
    },
    scheduledReminders: Array.isArray(r.scheduledReminders) ? r.scheduledReminders : [],
  };
}

export function isWithinQuietHours(
  prefs?: Partial<NotificationPreferences> | null,
  nowDate: Date = new Date()
): boolean {
  if (!prefs?.quietHours) return false;
  const start = prefs.quietStart || '22:00';
  const end = prefs.quietEnd || '07:00';
  const currentStr = `${nowDate.getHours().toString().padStart(2, '0')}:${nowDate
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;

  if (start <= end) {
    return currentStr >= start && currentStr <= end;
  }
  return currentStr >= start || currentStr <= end;
}

export interface AdminNotificationOptions {
  title: string;
  message: string;
  category: NotificationCategory;
  statusTag: NotificationStatusTag;
  targetRole?: NotificationTargetRole;
  targetRoles?: string[];
  targetBanom?: 'IPNU' | 'IPPNU' | 'BERSAMA' | string;
  targetTingkat?: string;
  targetUserId?: string;
  targetEmail?: string;
  targetPhone?: string;
  whatsappUrl?: string;
  reasonText?: string;
  letterNumber?: string;
  senderName?: string;
  senderRole?: string;
  createdBy?: string;
  link?: string;
  agendaId?: string;
  type?: 'info' | 'warning' | 'success' | 'error' | 'security_alert';
}

export interface NotificationFilterContext {
  uid?: string | null;
  role?: string | null;
  email?: string | null;
  banom?: string | null;
  tingkatanPimpinan?: string | null;
  prefs?: Partial<NotificationPreferences> | null;
  userStateMap?: NotificationUserStateMap;
}

export function isNotificationReadByUser(
  notif: any,
  uid?: string | null,
  userStateMap?: NotificationUserStateMap
): boolean {
  if (notif?.isDigest && Array.isArray(notif?.items)) {
    return notif.items.every((item: any) => isNotificationReadByUser(item, uid, userStateMap));
  }
  if (uid && notif?.id && userStateMap?.[notif.id]?.read === true) {
    return true;
  }
  if (!uid) return Boolean(notif?.read);
  if (Array.isArray(notif?.readBy)) {
    return notif.readBy.includes(uid);
  }
  return Boolean(notif?.read);
}

export function isNotificationDismissedByUser(
  notif: any,
  uid?: string | null,
  userStateMap?: NotificationUserStateMap
): boolean {
  if (!uid) return false;
  if (notif?.id && userStateMap?.[notif.id]?.dismissed === true) {
    return true;
  }
  return Array.isArray(notif?.dismissedBy) && notif.dismissedBy.includes(uid);
}

const MANAGEMENT_ROLES = new Set(['admin', 'developer', 'PC', 'PAC', 'PK', 'PR', 'Pengurus']);

function isTierAllowedByPrefs(tier: string, prefs: NotificationPreferences): boolean {
  if (tier === 'PC') return prefs.enablePC !== false;
  if (tier === 'PAC') return prefs.enablePAC !== false;
  if (tier === 'PK') return prefs.enablePK !== false;
  if (tier === 'PR') return prefs.enablePR !== false;
  if (tier === 'user' || tier === 'Anggota') return prefs.enableUser !== false;
  return true;
}

export function isNotificationRelevantToUser(
  notif: any,
  uidOrContext?: string | null | NotificationFilterContext,
  legacyRole?: string | null
): boolean {
  let ctx: NotificationFilterContext;
  if (uidOrContext && typeof uidOrContext === 'object') {
    ctx = uidOrContext;
  } else {
    ctx = { uid: uidOrContext as string | null | undefined, role: legacyRole };
  }

  const uid = ctx.uid || null;
  const role = ctx.role || null;
  const email = ctx.email || null;
  const userBanom = ctx.banom ? String(ctx.banom).toUpperCase() : null;
  const tingkatan = ctx.tingkatanPimpinan || null;
  const prefs = mergeNotificationPreferences(ctx.prefs);

  if (isNotificationDismissedByUser(notif, uid, ctx.userStateMap)) return false;

  const isDirectUid = Boolean(uid && (notif?.targetUserId === uid || notif?.userId === uid));
  const isDirectEmail = Boolean(
    email &&
      notif?.targetEmail &&
      String(notif.targetEmail).toLowerCase().trim() === email.toLowerCase().trim()
  );
  const isDirect = isDirectUid || isDirectEmail;

  const category = String(notif?.category || '').toUpperCase();
  if (!isDirect) {
    if (category === 'AGENDA' && prefs.enableAgenda === false) return false;
    if (category === 'PERSURATAN' && prefs.enablePersuratan === false) return false;
    if ((category === 'VISITASI' || category === 'CORE') && prefs.enableVisitasiCore === false) {
      return false;
    }
    if (category === 'KEANGGOTAAN' && prefs.enableKeanggotaan === false) return false;
    if (category === 'MARKETPLACE' && prefs.enableMarketplace === false) return false;
    if (category === 'CHAT' && prefs.enableChat === false) return false;
    if (
      (category === 'KOORDINASI_ORGANISASI' || category === 'DATABASE') &&
      prefs.enableKoordinasi === false
    ) {
      return false;
    }
  }

  if (isDirect) return true;

  // Guard private notifications (targeted by targetUserId or targetEmail for another user)
  const hasExplicitPrivateRecipient = Boolean(notif?.targetUserId || notif?.targetEmail);
  if (
    hasExplicitPrivateRecipient &&
    (!notif?.targetRole || notif.targetRole === 'user') &&
    (!Array.isArray(notif?.targetRoles) || notif.targetRoles.length === 0)
  ) {
    return false;
  }

  const userIsAdmin = role === 'admin' || role === 'developer';
  const userIsManagement = Boolean(role && MANAGEMENT_ROLES.has(role));

  // Banom filter if notification specifically targets IPNU or IPPNU
  const notifBanom = notif?.targetBanom ? String(notif.targetBanom).toUpperCase() : null;
  if (!userIsAdmin && notifBanom && notifBanom !== 'BERSAMA' && userBanom && notifBanom !== userBanom) {
    return false;
  }

  // Multi-role target matching
  if (Array.isArray(notif?.targetRoles) && notif.targetRoles.length > 0) {
    const targets: string[] = notif.targetRoles;
    if (targets.includes('all')) {
      return prefs.enableAll !== false;
    }
    if (targets.includes('pengurus') && userIsManagement) {
      return true;
    }
    if (role && targets.includes(role)) {
      return isTierAllowedByPrefs(role, prefs);
    }
    if (tingkatan && targets.includes(tingkatan)) {
      return isTierAllowedByPrefs(tingkatan, prefs);
    }
    if (userIsAdmin) {
      return targets.some((t) => isTierAllowedByPrefs(t, prefs));
    }
    if (role === 'PC') {
      const subTiers = targets.filter((t) => ['PAC', 'PK', 'PR'].includes(t));
      if (subTiers.length > 0) {
        return subTiers.some((t) => isTierAllowedByPrefs(t, prefs));
      }
    }
    return false;
  }

  // Single targetRole / legacy userId matching
  const targetRole = notif?.targetRole || (notif?.userId === 'all' ? 'all' : undefined);
  if (!targetRole || targetRole === 'all') {
    return prefs.enableAll !== false;
  }
  if (targetRole === 'admin') {
    return userIsAdmin;
  }
  if (targetRole === 'pengurus') {
    return userIsManagement;
  }
  if (targetRole === 'PC') {
    return (role === 'PC' || tingkatan === 'PC' || userIsAdmin) && prefs.enablePC !== false;
  }
  if (targetRole === 'PAC') {
    return (
      (role === 'PAC' || tingkatan === 'PAC' || role === 'PC' || userIsAdmin) &&
      prefs.enablePAC !== false
    );
  }
  if (targetRole === 'PK') {
    return (
      (role === 'PK' || tingkatan === 'PK' || role === 'PC' || userIsAdmin) &&
      prefs.enablePK !== false
    );
  }
  if (targetRole === 'PR') {
    return (
      (role === 'PR' || tingkatan === 'PR' || role === 'PAC' || role === 'PC' || userIsAdmin) &&
      prefs.enablePR !== false
    );
  }
  if (targetRole === 'Anggota') {
    return (role === 'Anggota' || userIsManagement) && prefs.enableUser !== false;
  }
  if (targetRole === 'user') {
    return (role === 'user' || role === 'Anggota') && prefs.enableUser !== false;
  }

  return role === targetRole;
}

export function filterRelevantNotifications<T = any>(
  notifs: T[],
  ctx: NotificationFilterContext
): (T & { read: boolean })[] {
  return (notifs || [])
    .filter((n) => isNotificationRelevantToUser(n, ctx))
    .map((n) => ({
      ...n,
      read: isNotificationReadByUser(n, ctx.uid, ctx.userStateMap),
    }));
}

export interface BatchedNotification<T = any> {
  id: string;
  title: string;
  message: string;
  createdAt: any;
  read: boolean;
  isDigest?: boolean;
  items?: T[];
  originalIds?: string[];
  [key: string]: any;
}

export function batchNotifications<T extends Record<string, any>>(
  notifs: T[],
  uid?: string | null,
  userStateMap?: NotificationUserStateMap
): BatchedNotification<T>[] {
  if (notifs.length <= 5) {
    return notifs.map((n) => ({
      ...n,
      read: isNotificationReadByUser(n, uid, userStateMap),
    })) as unknown as BatchedNotification<T>[];
  }

  const grouped: Record<string, T[]> = {};
  notifs.forEach((n) => {
    const dayKey = getWibDateKey(n.createdAt);
    const catKey = String(n.category || '').toUpperCase();
    const tagKey = String(n.statusTag || '').toUpperCase();
    const entityKey = String(n.letterNumber || n.agendaId || '').trim();
    const titleKey = String(n.title || '').trim().toLowerCase();
    const key = `${dayKey}_${catKey}_${tagKey}_${entityKey}_${titleKey}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(n);
  });

  const result: BatchedNotification<T>[] = [];
  Object.values(grouped).forEach((group) => {
    if (group.length > 2) {
      const first = group[0];
      const unreadInside = group.filter(
        (item) => !isNotificationReadByUser(item, uid, userStateMap)
      ).length;
      result.push({
        ...first,
        id: `digest_${group.map((g) => g.id).join('_')}`,
        title: `${first.title} (${group.length} Pembaruan)`,
        message:
          unreadInside > 0
            ? `${group.length} pembaruan (${unreadInside} belum dibaca) terkait ${String(first.title || 'aktivitas').toLowerCase()}.`
            : `${group.length} pembaruan terkait ${String(first.title || 'aktivitas').toLowerCase()}.`,
        createdAt: first.createdAt,
        read: group.every((n) => isNotificationReadByUser(n, uid, userStateMap)),
        isDigest: true,
        items: group,
        originalIds: group.map((n) => n.id),
      });
    } else {
      group.forEach((item) => {
        result.push({
          ...item,
          read: isNotificationReadByUser(item, uid, userStateMap),
        } as unknown as BatchedNotification<T>);
      });
    }
  });

  return result.sort((a, b) => toJSDate(b.createdAt).getTime() - toJSDate(a.createdAt).getTime());
}

/**
 * Mengirim notifikasi WhatsApp via server-side gateway (jika dikonfigurasi di env)
 * dan selalu menghasilkan fallback tautan wa.me resmi yang aman.
 */
export async function sendWhatsAppNotification(params: {
  to?: string | null;
  message: string;
  contextType?: string;
}): Promise<{
  whatsappSent: boolean;
  mode: 'gateway' | 'wa_link_fallback' | 'invalid_number';
  waUrl: string;
  normalizedPhone: string;
}> {
  const normalizedPhone = normalizeWhatsAppNumber(params.to);
  if (!normalizedPhone) {
    return {
      whatsappSent: false,
      mode: 'invalid_number',
      waUrl: '',
      normalizedPhone: '',
    };
  }

  const waUrl = buildWhatsAppLink(normalizedPhone, params.message);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      whatsappSent: false,
      mode: 'wa_link_fallback',
      waUrl,
      normalizedPhone,
    };
  }

  try {
    const res = await authFetch('/api/notifications/send-whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: normalizedPhone,
        message: params.message.slice(0, 1500),
        contextType: params.contextType || 'general',
      }),
    });

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data?.whatsappSent) {
        return {
          whatsappSent: true,
          mode: 'gateway',
          waUrl: data.waUrl || waUrl,
          normalizedPhone,
        };
      }
      return {
        whatsappSent: false,
        mode: 'wa_link_fallback',
        waUrl: data?.waUrl || waUrl,
        normalizedPhone,
      };
    }
  } catch (err) {
    console.warn('WhatsApp API fallback to wa.me link:', err);
  }

  return {
    whatsappSent: false,
    mode: 'wa_link_fallback',
    waUrl,
    normalizedPhone,
  };
}

/**
 * Service terpadu untuk mengirim notifikasi administrasi, koordinasi database, agenda, visitasi, CORE & persuratan.
 */
export async function sendAdminNotification(options: AdminNotificationOptions): Promise<boolean> {
  try {
    const targetRole = options.targetRole || (options.targetRoles?.length ? 'pengurus' : 'all');
    const normalizedPhone = normalizeWhatsAppNumber(options.targetPhone);
    const normalizedEmail = String(options.targetEmail || '').trim().toLowerCase();
    const expandedTargetRoles = expandHierarchyTargetRoles({
      category: options.category,
      targetRole,
      targetRoles: options.targetRoles,
      targetUserId: options.targetUserId,
      targetEmail: normalizedEmail,
    });

    const payload: Record<string, any> = {
      title: String(options.title || '').slice(0, 300),
      message: String(options.message || '').slice(0, 1500),
      category: options.category || 'PERSURATAN',
      statusTag: options.statusTag || 'INFORMASI',
      targetRole,
      ...(expandedTargetRoles && expandedTargetRoles.length > 0
        ? { targetRoles: expandedTargetRoles }
        : {}),
      ...(options.targetBanom ? { targetBanom: options.targetBanom } : {}),
      ...(options.targetTingkat ? { targetTingkat: options.targetTingkat } : {}),
      userId: options.targetUserId || (targetRole === 'all' ? 'all' : targetRole),
      targetUserId: options.targetUserId || null,
      targetEmail: normalizedEmail,
      targetPhone: normalizedPhone || '',
      whatsappUrl: options.whatsappUrl || '',
      reasonText: options.reasonText || '',
      letterNumber: options.letterNumber || '',
      senderName: options.senderName || 'Sekretariat Organisasi',
      senderRole: options.senderRole || 'PC',
      createdBy: options.createdBy || null,
      link: options.link || '',
      agendaId: options.agendaId || '',
      type: options.type || 'info',
      read: false,
      readBy: [] as string[],
      dismissedBy: [] as string[],
      createdAt: new Date().toISOString(),
      timestamp: serverTimestamp(),
    };

    await addDoc(collection(db, 'notifications'), payload);
    return true;
  } catch (error) {
    console.error('Failed to send notification:', error);
    return false;
  }
}

/**
 * Broadcast notifikasi agenda baru sesuai tingkatan & banom penyelenggara.
 */
export async function broadcastAgendaNotification(params: {
  agendaId?: string;
  title: string;
  date: string;
  timeRange: string;
  location: string;
  category: string;
  organizer: string;
  tingkat?: string;
  organisasi?: 'IPNU' | 'IPPNU' | 'BERSAMA' | string;
  targetPhone?: string;
  senderName?: string;
  senderRole?: string;
  createdBy?: string;
  sessionCount?: number;
}): Promise<{ ok: boolean; waUrl: string }> {
  const {
    agendaId,
    title,
    date,
    timeRange,
    location,
    category,
    organizer,
    tingkat,
    organisasi,
    targetPhone,
    senderName,
    senderRole,
    createdBy,
    sessionCount,
  } = params;

  const notifTitle =
    sessionCount && sessionCount > 1
      ? `Agenda Baru (${sessionCount} Sesi): ${title}`
      : `Agenda Baru: ${title}`;

  const notifMessage =
    sessionCount && sessionCount > 1
      ? `${organizer} menjadwalkan ${sessionCount} sesi ${title} (${category}) mulai ${date} di ${location}.`
      : `${category} • ${date} (${timeRange} WIB) di ${location}. Penyelenggara: ${organizer}.`;

  const waText = buildAgendaWhatsAppMessage({
    title,
    date,
    timeRange,
    location,
    organizer,
    category,
  });
  const waUrl = targetPhone ? buildWhatsAppLink(targetPhone, waText) : '';

  const ok = await sendAdminNotification({
    title: notifTitle,
    message: notifMessage,
    category: 'AGENDA',
    statusTag: 'AGENDA_BARU',
    targetRole: 'all',
    targetTingkat: tingkat || undefined,
    targetBanom: organisasi || 'BERSAMA',
    whatsappUrl: waUrl,
    senderName: senderName || organizer || 'Pengurus Organisasi',
    senderRole: senderRole || tingkat || 'Pengurus',
    createdBy: createdBy || 'system',
    link: '/agenda',
    agendaId: agendaId || '',
  });

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    authFetch('/api/notifications/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: notifTitle,
        body: notifMessage,
        topic: 'management',
        url: '/agenda',
      }),
    }).catch(() => {});
  }

  return { ok, waUrl };
}

/**
 * Notifikasi surat masuk baru tercatat (target Admin / PC).
 */
export async function sendSuratMasukNewNotification(params: {
  nomorSurat: string;
  asalSurat: string;
  perihal: string;
  createdBy?: string;
  senderName?: string;
  senderRole?: string;
}): Promise<boolean> {
  return sendAdminNotification({
    title: `Surat Masuk Baru: ${params.nomorSurat}`,
    message: `Surat dari ${params.asalSurat} perihal "${params.perihal}" telah dicatat dan menunggu peninjauan/disposisi.`,
    category: 'PERSURATAN',
    statusTag: 'PERMOHONAN',
    targetRole: 'PC',
    targetRoles: ['admin', 'developer', 'PC'],
    letterNumber: params.nomorSurat,
    senderName: params.senderName || params.asalSurat,
    senderRole: params.senderRole || 'PC',
    createdBy: params.createdBy || 'system',
    link: '/surat-masuk',
  });
}

export function buildSuratReviewMailtoUrl(params: {
  toEmail?: string;
  subject: string;
  status: 'Diterima' | 'Ditolak' | 'Revisi';
  nomorSurat: string;
  perihal: string;
  namaPengirim?: string;
  alasan: string;
}): string {
  const email = String(params.toEmail || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  const bodyLines = [
    `Assalamu'alaikum Wr. Wb.,`,
    `Yth. ${params.namaPengirim || 'Pengaju Surat'},`,
    '',
    `Berikut pemberitahuan peninjauan surat Anda:`,
    `Nomor Surat : ${params.nomorSurat}`,
    `Perihal     : ${params.perihal}`,
    `Status      : ${params.status.toUpperCase()}`,
    `Catatan     : ${params.alasan || '-'}`,
    '',
    'Terima kasih.',
    'Sekretariat PC IPNU-IPPNU Kabupaten Cirebon',
  ];
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(
    params.subject
  )}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}

/**
 * Khusus Notifikasi Peninjauan Surat Masuk (Diterima / Ditolak / Revisi)
 * Dikirimkan ke Notifikasi In-App (spesifik pengirim), SMTP / Proxy Email API, dan WhatsApp (jika nomor tersedia).
 */
export async function sendSuratReviewNotification(params: {
  status: 'Diterima' | 'Ditolak' | 'Revisi';
  nomorSurat: string;
  perihal: string;
  emailPengirim?: string;
  noHpPengirim?: string;
  targetUserId?: string;
  namaPengirim?: string;
  alasan: string;
  createdBy?: string;
}): Promise<{
  success: boolean;
  emailSent: boolean;
  emailMode: 'smtp' | 'mailto_fallback' | 'not_applicable';
  mailtoUrl: string;
  whatsappSent: boolean;
  whatsappMode: 'gateway' | 'wa_link_fallback' | 'invalid_number';
  waUrl: string;
}> {
  const {
    status,
    nomorSurat,
    perihal,
    emailPengirim,
    noHpPengirim,
    targetUserId,
    namaPengirim,
    alasan,
    createdBy,
  } = params;

  let statusTag: NotificationStatusTag = 'INFORMASI';
  let statusTitle = '';
  let statusMessage = '';

  if (status === 'Diterima') {
    statusTag = 'DISETUJUI';
    statusTitle = `Surat Diterima & Disetujui: ${nomorSurat}`;
    statusMessage = `Pengajuan surat Anda perihal "${perihal}" (No: ${nomorSurat}) telah DITERIMA dan disetujui oleh sekretariat. Catatan: "${alasan || 'Memenuhi syarat administrasi PP IPNU-IPPNU'}".`;
  } else if (status === 'Ditolak') {
    statusTag = 'DITOLAK';
    statusTitle = `Surat Ditolak: ${nomorSurat}`;
    statusMessage = `Pengajuan surat Anda perihal "${perihal}" (No: ${nomorSurat}) DITOLAK oleh sekretariat. Alasan: "${alasan || 'Tidak sesuai dengan hierarki / pedoman persuratan'}".`;
  } else {
    statusTag = 'REVISI';
    statusTitle = `Surat Perlu Revisi: ${nomorSurat}`;
    statusMessage = `Pengajuan surat Anda perihal "${perihal}" (No: ${nomorSurat}) MEMERLUKAN REVISI. Catatan Perbaikan: "${alasan || 'Mohon koreksi nomor surat / lampiran / stempel'}".`;
  }

  const waMessage = buildSuratReviewWhatsAppMessage({
    status,
    nomorSurat,
    perihal,
    namaPengirim,
    alasan,
  });

  // 1. Kirim WhatsApp (otomatis jika gateway env tersedia, atau hasilkan tautan wa.me)
  const waRes = await sendWhatsAppNotification({
    to: noHpPengirim,
    message: waMessage,
    contextType: 'surat_review',
  });

  // 2. Simpan Notifikasi In-App ke Firestore (spesifik pengirim via targetUserId / targetEmail)
  await sendAdminNotification({
    title: statusTitle,
    message: statusMessage,
    category: 'PERSURATAN',
    statusTag,
    targetRole: 'user',
    targetUserId: targetUserId || undefined,
    targetEmail: emailPengirim || '',
    targetPhone: waRes.normalizedPhone || '',
    whatsappUrl: waRes.waUrl || '',
    reasonText: alasan,
    letterNumber: nomorSurat,
    senderName: 'Tim Sekretariat Administrasi',
    senderRole: 'PC',
    createdBy: createdBy || 'system',
    link: '/surat-masuk',
    type: status === 'Diterima' ? 'success' : status === 'Ditolak' ? 'error' : 'warning',
  });

  // 3. Kirim Notifikasi ke Server SMTP / Proxy Email API (dengan mailto: fallback)
  let emailSent = false;
  let mailtoUrl = buildSuratReviewMailtoUrl({
    toEmail: emailPengirim,
    subject: statusTitle,
    status,
    nomorSurat,
    perihal,
    namaPengirim,
    alasan,
  });
  let emailMode: 'smtp' | 'mailto_fallback' | 'not_applicable' = mailtoUrl
    ? 'mailto_fallback'
    : 'not_applicable';

  if (emailPengirim && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const res = await authFetch('/api/notifications/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: emailPengirim,
          subject: statusTitle,
          statusTag: status,
          reason: alasan,
          letterNumber: nomorSurat,
          perihal,
          applicantName: namaPengirim || emailPengirim,
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        emailSent = Boolean(data?.emailSent);
        if (typeof data?.mailtoUrl === 'string' && data.mailtoUrl) {
          mailtoUrl = data.mailtoUrl;
        }
        emailMode = emailSent ? 'smtp' : mailtoUrl ? 'mailto_fallback' : 'not_applicable';
      }
    } catch (e) {
      console.warn('Could not dispatch email notification:', e);
    }
  }

  return {
    success: true,
    emailSent,
    emailMode,
    mailtoUrl,
    whatsappSent: waRes.whatsappSent,
    whatsappMode: waRes.mode,
    waUrl: waRes.waUrl,
  };
}

/**
 * Notifikasi Jadwal / Pembaruan Visitasi + optional WhatsApp kontak PK/Pengurus
 */
export async function sendVisitasiNotification(params: {
  targetLembaga: string;
  tanggalVisitasi: string;
  waktu: string;
  zona: string;
  status: string;
  timVisitasi?: string[];
  rekomendasi?: string;
  contactPhone?: string;
  isUpdate?: boolean;
  createdBy?: string;
  senderName?: string;
  senderRole?: string;
}): Promise<{ ok: boolean; whatsappSent: boolean; waUrl: string }> {
  const title = params.isUpdate
    ? `Pembaruan Visitasi (${params.status}): ${params.targetLembaga}`
    : `Jadwal Visitasi Baru: ${params.targetLembaga}`;
  const message = `Kunjungan ke ${params.targetLembaga} (${params.zona}) dijadwalkan pada ${params.tanggalVisitasi} pukul ${params.waktu || '09:00'} WIB. Status: ${params.status}.`;

  const waMsg = buildVisitasiWhatsAppMessage({
    targetLembaga: params.targetLembaga,
    tanggalVisitasi: params.tanggalVisitasi,
    waktu: params.waktu,
    zona: params.zona,
    status: params.status,
    timVisitasi: params.timVisitasi,
    rekomendasi: params.rekomendasi,
  });

  const waRes = await sendWhatsAppNotification({
    to: params.contactPhone,
    message: waMsg,
    contextType: 'visitasi',
  });

  const ok = await sendAdminNotification({
    title,
    message,
    category: 'VISITASI',
    statusTag: params.isUpdate ? 'INFORMASI' : 'VISITASI_BARU',
    targetRole: 'pengurus',
    targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK'],
    targetPhone: waRes.normalizedPhone || '',
    whatsappUrl: waRes.waUrl || '',
    senderName: params.senderName || 'Tim Visitasi PC',
    senderRole: params.senderRole || 'PC',
    createdBy: params.createdBy || 'system',
    link: '/visitasi',
  });

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    authFetch('/api/notifications/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        body: message,
        topic: 'management',
        url: '/visitasi',
      }),
    }).catch(() => {});
  }

  return { ok, whatsappSent: waRes.whatsappSent, waUrl: waRes.waUrl };
}

/**
 * Notifikasi Ekosistem CORE PK (Ajukan Laporan / Bimbingan / Terverifikasi) + optional WhatsApp
 */
export async function sendCoreNotification(params: {
  entityName: string;
  period: string;
  status: string;
  finalScore?: number;
  grade?: string;
  organisasi?: string;
  catatanBimbingan?: string;
  targetUserId?: string;
  contactPhone?: string;
  createdBy?: string;
  senderName?: string;
  senderRole?: string;
}): Promise<{ ok: boolean; whatsappSent: boolean; waUrl: string }> {
  const isSubmission = params.status === 'Diajukan' || params.status === 'Submitted';
  const isVerified = params.status === 'Terverifikasi' || params.status === 'Verified';

  const title = isVerified
    ? `Akreditasi CORE Terverifikasi: ${params.entityName}`
    : isSubmission
      ? `Laporan Mandiri CORE Diajukan: ${params.entityName}`
      : `Pembimbingan CORE (${params.status}): ${params.entityName}`;

  const scorePart =
    typeof params.finalScore === 'number' ? ` Skor: ${params.finalScore} (Grade ${params.grade || '-'}).` : '';
  const message = `${params.entityName} (${params.period}) — Status: ${params.status}.${scorePart}${
    params.catatanBimbingan ? ` Catatan: ${params.catatanBimbingan}` : ''
  }`;

  const waMsg = buildCoreEvaluationWhatsAppMessage({
    entityName: params.entityName,
    period: params.period,
    status: params.status,
    finalScore: params.finalScore,
    grade: params.grade,
    catatanBimbingan: params.catatanBimbingan,
  });

  const waRes = await sendWhatsAppNotification({
    to: params.contactPhone,
    message: waMsg,
    contextType: 'core_evaluation',
  });

  const targetRoles = isSubmission
    ? ['admin', 'developer', 'PC']
    : ['admin', 'developer', 'PC', 'PK'];

  const ok = await sendAdminNotification({
    title,
    message,
    category: 'CORE',
    statusTag: isVerified ? 'DISETUJUI' : 'EVALUASI_CORE',
    targetRole: isSubmission ? 'PC' : 'PK',
    targetRoles,
    targetUserId: !isSubmission ? params.targetUserId : undefined,
    targetBanom: params.organisasi || undefined,
    targetPhone: waRes.normalizedPhone || '',
    whatsappUrl: waRes.waUrl || '',
    senderName: params.senderName || 'Tim Pembinaan CORE',
    senderRole: params.senderRole || 'PC',
    createdBy: params.createdBy || 'system',
    link: '/core',
    type: isVerified ? 'success' : 'info',
  });

  return { ok, whatsappSent: waRes.whatsappSent, waUrl: waRes.waUrl };
}

/**
 * Notifikasi pendaftaran akun baru (welcome user + pemberitahuan admin beserta nomor WA pendaftar)
 */
export async function sendAccountRegistrationNotification(params: {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber?: string;
  banom?: string;
  tingkatanPimpinan?: string;
  asalPimpinan?: string;
  assignedRole: string;
  matchedNia?: string;
}): Promise<void> {
  const normalizedPhone = normalizeWhatsAppNumber(params.phoneNumber);
  const identityText = [params.banom, params.tingkatanPimpinan, params.asalPimpinan].filter(Boolean).join(' · ');

  // 1. Notifikasi selamat datang pribadi untuk pendaftar baru
  await sendAdminNotification({
    title: 'Selamat Datang di Caruban Core!',
    message: params.matchedNia
      ? `Akun Anda (${identityText}) berhasil dibuat dan langsung tertaut dengan NIA ${params.matchedNia}.`
      : `Akun Anda (${identityText}) berhasil terdaftar dengan nomor WA ${params.phoneNumber || '-'}. Lengkapi profil atau hubungi admin jika memerlukan hak akses pengurus.`,
    category: 'KEANGGOTAAN',
    statusTag: 'PENDAFTARAN_BARU',
    targetRole: 'user',
    targetUserId: params.uid,
    targetEmail: params.email,
    targetPhone: normalizedPhone,
    senderName: 'Sistem Caruban Core',
    senderRole: 'PC',
    createdBy: params.uid,
    link: '/profile',
    type: 'success',
  });

  // 2. Pemberitahuan ke Admin agar dapat memverifikasi peran / menautkan data anggota
  const adminMsg = buildAccountVerificationWhatsAppMessage({
    displayName: params.displayName,
    role: params.assignedRole,
    banom: params.banom,
    tingkatanPimpinan: params.tingkatanPimpinan,
    asalPimpinan: params.asalPimpinan,
    nia: params.matchedNia,
  });
  const waUrl = normalizedPhone ? buildWhatsAppLink(normalizedPhone, adminMsg) : '';

  await sendAdminNotification({
    title: `Pendaftaran Akun Baru: ${params.displayName}`,
    message: `${params.displayName} (${params.email}) mendaftar sebagai ${params.assignedRole} · ${identityText || '-'}. No. WA: ${params.phoneNumber || '-'}.`,
    category: 'KEANGGOTAAN',
    statusTag: 'PENDAFTARAN_BARU',
    targetRole: 'admin',
    targetRoles: ['admin', 'developer'],
    targetPhone: normalizedPhone,
    whatsappUrl: waUrl,
    senderName: params.displayName || 'Pendaftar Baru',
    senderRole: 'user',
    createdBy: params.uid,
    link: '/admin/users',
  });
}

/**
 * Notifikasi saat Admin memperbarui hak akses / verifikasi akun pengguna + kirim WA
 */
export async function sendAccountRoleVerifiedNotification(params: {
  targetUserId: string;
  targetEmail?: string;
  displayName: string;
  phoneNumber?: string;
  role: string;
  banom?: string;
  tingkatanPimpinan?: string;
  asalPimpinan?: string;
  nia?: string;
  createdBy?: string;
}): Promise<{ ok: boolean; whatsappSent: boolean; waUrl: string }> {
  const waMessage = buildAccountVerificationWhatsAppMessage({
    displayName: params.displayName,
    role: params.role,
    banom: params.banom,
    tingkatanPimpinan: params.tingkatanPimpinan,
    asalPimpinan: params.asalPimpinan,
    nia: params.nia,
  });

  const waRes = await sendWhatsAppNotification({
    to: params.phoneNumber,
    message: waMessage,
    contextType: 'account_verification',
  });

  const ok = await sendAdminNotification({
    title: `Verifikasi & Hak Akses Diperbarui: ${params.role}`,
    message: `Akun Anda telah ditetapkan pada peran "${params.role}" (${[
      params.banom,
      params.tingkatanPimpinan,
      params.asalPimpinan,
    ]
      .filter(Boolean)
      .join(' · ') || 'Caruban Core'}).`,
    category: 'KEANGGOTAAN',
    statusTag: 'VERIFIKASI_AKUN',
    targetRole: 'user',
    targetUserId: params.targetUserId,
    targetEmail: params.targetEmail || '',
    targetPhone: waRes.normalizedPhone || '',
    whatsappUrl: waRes.waUrl || '',
    senderName: 'Administrator Sistem',
    senderRole: 'admin',
    createdBy: params.createdBy || 'system',
    link: '/profile',
    type: 'success',
  });

  return { ok, whatsappSent: waRes.whatsappSent, waUrl: waRes.waUrl };
}

/**
 * Mengirim notifikasi Marketplace Pimpinan real-time ke Firestore (pesanan masuk, bukti bayar, pembayaran berhasil/gagal, progres).
 */
export async function sendMarketplaceOrderNotification(params: {
  title: string;
  message: string;
  statusTag:
    | 'PESANAN_MASUK'
    | 'BUKTI_BAYAR'
    | 'PEMBAYARAN_BERHASIL'
    | 'PEMBAYARAN_GAGAL'
    | 'STATUS_PESANAN';
  targetUserId?: string | null;
  targetRole?: NotificationTargetRole;
  targetRoles?: string[];
  targetPhone?: string;
  senderName?: string;
  createdBy: string;
  orderId: string;
  type?: 'info' | 'warning' | 'success' | 'error';
}): Promise<boolean> {
  const rawUid = String(params.targetUserId || '').trim();
  const isRealUid =
    Boolean(rawUid) &&
    !rawUid.startsWith('store-') &&
    !rawUid.startsWith('official-');

  return sendAdminNotification({
    title: params.title,
    message: params.message,
    category: 'MARKETPLACE',
    statusTag: params.statusTag,
    targetRole: isRealUid ? 'user' : params.targetRole || 'admin',
    ...(isRealUid
      ? { targetUserId: rawUid }
      : {
          targetRoles:
            params.targetRoles && params.targetRoles.length > 0
              ? params.targetRoles
              : ['admin', 'developer'],
        }),
    targetPhone: params.targetPhone || '',
    senderName: params.senderName || 'Marketplace Pimpinan',
    senderRole: 'Pengurus',
    createdBy: params.createdBy,
    letterNumber: params.orderId,
    link: '/marketplace',
    type: params.type || 'info',
  });
}
