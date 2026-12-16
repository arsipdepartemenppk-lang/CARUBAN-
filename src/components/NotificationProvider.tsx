import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  limit,
  updateDoc,
  doc,
  arrayUnion,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from './FirebaseProvider';
import {
  BatchedNotification,
  NotificationPreferences,
  batchNotifications,
  filterRelevantNotifications,
  isNotificationReadByUser,
  isNotificationRelevantToUser,
  isWithinQuietHours,
  mergeNotificationPreferences,
  sendAdminNotification,
} from '../utils/adminNotificationService';
import { isAdminOrDeveloper } from '../utils/rbac';
import { toJSDate } from '../utils/dateUtils';
import { commitBatchedWrites, BatchedWriteOp } from '../utils/firestoreBatch';

export interface AppNotification {
  id: string;
  message: string;
  title: string;
  type?: 'info' | 'warning' | 'success' | 'error' | 'security_alert';
  createdAt: any;
  userId?: string;
  targetRole?: string;
  targetRoles?: string[];
  targetBanom?: string;
  targetTingkat?: string;
  targetUserId?: string | null;
  targetEmail?: string;
  targetPhone?: string;
  whatsappUrl?: string;
  category?: string;
  statusTag?: string;
  letterNumber?: string;
  senderName?: string;
  createdBy?: string | null;
  read: boolean;
  readBy?: string[];
  dismissedBy?: string[];
  link?: string;
  agendaId?: string;
  isDigest?: boolean;
  items?: AppNotification[];
  originalIds?: string[];
}

interface NotificationContextType {
  rawNotifications: AppNotification[];
  relevantNotifications: AppNotification[];
  notifications: BatchedNotification<AppNotification>[];
  unreadCount: number;
  quietActive: boolean;
  preferences: NotificationPreferences;
  markAsRead: (notifOrId: string | AppNotification | BatchedNotification<AppNotification>) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  dismissNotification: (notifOrId: string | AppNotification | BatchedNotification<AppNotification>) => Promise<void>;
  addNotification: (data: Omit<AppNotification, 'id' | 'read' | 'createdAt'>) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, role, userData } = useFirebase();
  const [rawNotifications, setRawNotifications] = useState<AppNotification[]>([]);
  const [clockTick, setClockTick] = useState(() => Date.now());

  const preferences = useMemo(
    () => mergeNotificationPreferences(userData?.notificationPreferences),
    [userData?.notificationPreferences]
  );

  // Keep filter context inside ref so snapshot handler stays single-subscription per UID
  const contextRef = useRef({
    uid: user?.uid || null,
    role: role || null,
    email: user?.email || null,
    banom: userData?.banom || null,
    tingkatanPimpinan: userData?.tingkatanPimpinan || null,
    prefs: preferences,
  });

  useEffect(() => {
    contextRef.current = {
      uid: user?.uid || null,
      role: role || null,
      email: user?.email || null,
      banom: userData?.banom || null,
      tingkatanPimpinan: userData?.tingkatanPimpinan || null,
      prefs: preferences,
    };
  }, [user?.uid, role, user?.email, userData?.banom, userData?.tingkatanPimpinan, preferences]);

  // Periodically tick clock every 30s so quiet hours state remains accurate
  useEffect(() => {
    const interval = setInterval(() => setClockTick(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const quietActive = useMemo(
    () => isWithinQuietHours(preferences, new Date(clockTick)),
    [preferences, clockTick]
  );

  useEffect(() => {
    if (!user?.uid) {
      setRawNotifications([]);
      return;
    }

    let isInitialLoad = true;
    const seenIds = new Set<string>();
    const buckets: Record<string, AppNotification[]> = {};
    const initializedBuckets = new Set<string>();

    const handleNewNotificationPopup = (data: AppNotification) => {
      if (seenIds.has(data.id)) return;
      seenIds.add(data.id);

      const ctx = contextRef.current;
      if (!isNotificationRelevantToUser(data, ctx)) return;
      if (data.createdBy && data.createdBy === ctx.uid) return;

      const createdTime = data.createdAt ? toJSDate(data.createdAt).getTime() : Date.now();
      if (Number.isFinite(createdTime) && Date.now() - createdTime > 5 * 60 * 1000) return;

      if (isWithinQuietHours(ctx.prefs)) return;

      const toastType =
        data.type === 'error'
          ? 'error'
          : data.type === 'warning'
            ? 'warning'
            : data.type === 'success'
              ? 'success'
              : 'info';

      window.dispatchEvent(
        new CustomEvent('global-toast', {
          detail: {
            message: `${data.title}${data.message ? ` — ${data.message}` : ''}`,
            type: toastType,
          },
        })
      );

      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const browserNotif = new Notification(data.title || 'Notifikasi Baru', {
            body: data.message || '',
            icon: '/pwa-192x192.png',
            tag: data.id,
          });

          browserNotif.onclick = () => {
            try {
              window.focus();
              browserNotif.close();
            } catch {
              // Ignore focus errors in restricted frames
            }
            if (ctx.uid) {
              updateDoc(doc(db, 'notifications', data.id), {
                readBy: arrayUnion(ctx.uid),
              }).catch(() => {});
            }
            if (data.link) {
              window.dispatchEvent(
                new CustomEvent('app-navigate-notification', {
                  detail: { link: data.link, id: data.id },
                })
              );
            }
          };
        } catch {
          // Ignore Notification constructor errors in restricted environments
        }
      }
    };

    const syncMerged = (bucketKey: string, docs: AppNotification[], snapshotChanges: any[]) => {
      buckets[bucketKey] = docs;
      const mergedMap = new Map<string, AppNotification>();
      Object.values(buckets).forEach((list) => {
        list.forEach((item) => mergedMap.set(item.id, item));
      });
      const sorted = Array.from(mergedMap.values())
        .sort((a, b) => toJSDate(b.createdAt).getTime() - toJSDate(a.createdAt).getTime())
        .slice(0, 100);
      setRawNotifications(sorted);

      if (!initializedBuckets.has(bucketKey)) {
        docs.forEach((d) => seenIds.add(d.id));
        initializedBuckets.add(bucketKey);
        if (isInitialLoad) {
          isInitialLoad = false;
        }
        return;
      }

      snapshotChanges.forEach((change) => {
        if (change.type === 'added') {
          const data = { id: change.doc.id, ...change.doc.data() } as AppNotification;
          handleNewNotificationPopup(data);
        }
      });
    };

    const queries: { key: string; q: ReturnType<typeof query> }[] = isAdminOrDeveloper(role)
      ? [
          {
            key: 'all_admin',
            q: query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(100)),
          },
        ]
      : [
          {
            key: 'target_uid',
            q: query(
              collection(db, 'notifications'),
              where('targetUserId', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(40)
            ),
          },
          {
            key: 'user_id',
            q: query(
              collection(db, 'notifications'),
              where('userId', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(30)
            ),
          },
          {
            key: 'target_all',
            q: query(
              collection(db, 'notifications'),
              where('targetRole', '==', 'all'),
              orderBy('createdAt', 'desc'),
              limit(40)
            ),
          },
          ...(role
            ? [
                {
                  key: 'target_role',
                  q: query(
                    collection(db, 'notifications'),
                    where('targetRole', '==', role),
                    orderBy('createdAt', 'desc'),
                    limit(40)
                  ),
                },
                {
                  key: 'target_roles_arr',
                  q: query(
                    collection(db, 'notifications'),
                    where('targetRoles', 'array-contains', role),
                    orderBy('createdAt', 'desc'),
                    limit(40)
                  ),
                },
              ]
            : []),
        ];

    const unsubs = queries.map(({ key, q }) =>
      onSnapshot(
        q,
        (snapshot) => {
          const docs = snapshot.docs.map(
            (d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as AppNotification)
          );
          syncMerged(key, docs, snapshot.docChanges());
        },
        (error) => {
          console.warn(`Notifications snapshot (${key}) notice:`, error?.message || error);
        }
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [user?.uid, role]);

  const relevantNotifications = useMemo(() => {
    if (!user?.uid) return [];
    return filterRelevantNotifications(rawNotifications, {
      uid: user.uid,
      role,
      email: user.email,
      banom: userData?.banom,
      tingkatanPimpinan: userData?.tingkatanPimpinan,
      prefs: preferences,
    });
  }, [
    rawNotifications,
    user?.uid,
    user?.email,
    role,
    userData?.banom,
    userData?.tingkatanPimpinan,
    preferences,
  ]);

  const notifications = useMemo(
    () => batchNotifications(relevantNotifications, user?.uid),
    [relevantNotifications, user?.uid]
  );

  const unreadCount = useMemo(
    () => relevantNotifications.filter((n) => !isNotificationReadByUser(n, user?.uid)).length,
    [relevantNotifications, user?.uid]
  );

  const resolveTargetDocs = useCallback(
    (notifOrId: string | AppNotification | BatchedNotification<AppNotification>): AppNotification[] => {
      if (typeof notifOrId === 'string') {
        const foundBatch = notifications.find((n) => n.id === notifOrId);
        if (foundBatch) {
          return foundBatch.isDigest && Array.isArray(foundBatch.items)
            ? foundBatch.items
            : [foundBatch as AppNotification];
        }
        const foundRaw = relevantNotifications.find((n) => n.id === notifOrId);
        return foundRaw ? [foundRaw] : [];
      }
      if (notifOrId.isDigest && Array.isArray(notifOrId.items)) {
        return notifOrId.items;
      }
      if (Array.isArray(notifOrId.originalIds) && notifOrId.originalIds.length > 0) {
        return relevantNotifications.filter((r) => notifOrId.originalIds?.includes(r.id));
      }
      return [notifOrId as AppNotification];
    },
    [notifications, relevantNotifications]
  );

  const markAsRead = useCallback(
    async (notifOrId: string | AppNotification | BatchedNotification<AppNotification>) => {
      if (!user?.uid) return;
      const targets = resolveTargetDocs(notifOrId);
      if (targets.length === 0) return;
      try {
        const ops: BatchedWriteOp[] = targets.map((item) => {
          const isPrivate =
            item.targetUserId === user.uid ||
            (item.userId === user.uid && item.targetRole !== 'all');
          return {
            type: 'update',
            ref: doc(db, 'notifications', item.id),
            data: {
              readBy: arrayUnion(user.uid),
              ...(isPrivate ? { read: true } : {}),
            },
          };
        });
        await commitBatchedWrites(db, ops);
      } catch (error) {
        console.error('Error marking notification as read:', error);
      }
    },
    [user?.uid, resolveTargetDocs]
  );

  const markAllAsRead = useCallback(async () => {
    if (!user?.uid) return;
    const unread = relevantNotifications.filter((n) => !isNotificationReadByUser(n, user.uid));
    if (unread.length === 0) return;
    try {
      const ops: BatchedWriteOp[] = unread.map((item) => {
        const isPrivate =
          item.targetUserId === user.uid ||
          (item.userId === user.uid && item.targetRole !== 'all');
        return {
          type: 'update',
          ref: doc(db, 'notifications', item.id),
          data: {
            readBy: arrayUnion(user.uid),
            ...(isPrivate ? { read: true } : {}),
          },
        };
      });
      await commitBatchedWrites(db, ops);
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
    }
  }, [user?.uid, relevantNotifications]);

  const dismissNotification = useCallback(
    async (notifOrId: string | AppNotification | BatchedNotification<AppNotification>) => {
      if (!user?.uid) return;
      const targets = resolveTargetDocs(notifOrId);
      if (targets.length === 0) return;
      const isAdminUser = isAdminOrDeveloper(role || userData?.role);
      try {
        const ops: BatchedWriteOp[] = targets.map((item) => {
          const isStrictlyPrivate =
            item.targetUserId === user.uid ||
            (item.userId === user.uid && item.targetRole !== 'all');
          if (isAdminUser && isStrictlyPrivate) {
            return {
              type: 'delete',
              ref: doc(db, 'notifications', item.id),
            };
          }
          return {
            type: 'update',
            ref: doc(db, 'notifications', item.id),
            data: {
              dismissedBy: arrayUnion(user.uid),
              readBy: arrayUnion(user.uid),
            },
          };
        });
        await commitBatchedWrites(db, ops);
      } catch (error) {
        console.error('Error dismissing notification:', error);
      }
    },
    [user?.uid, role, userData?.role, resolveTargetDocs]
  );

  const addNotification = useCallback(
    async (data: Omit<AppNotification, 'id' | 'read' | 'createdAt'>) => {
      await sendAdminNotification({
        title: data.title,
        message: data.message,
        category: (data.category as any) || 'KOORDINASI_ORGANISASI',
        statusTag: (data.statusTag as any) || 'INFORMASI',
        targetRole: (data.targetRole as any) || (data.userId === 'all' || !data.userId ? 'all' : 'user'),
        targetUserId: data.targetUserId || undefined,
        link: data.link || '',
        type: data.type || 'info',
        createdBy: data.createdBy || user?.uid || 'system',
      });
    },
    [user?.uid]
  );

  return (
    <NotificationContext.Provider
      value={{
        rawNotifications,
        relevantNotifications,
        notifications,
        unreadCount,
        quietActive,
        preferences,
        markAsRead,
        markAllAsRead,
        dismissNotification,
        addNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within NotificationProvider');
  return context;
};
