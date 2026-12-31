import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  limit,
  setDoc,
  updateDoc,
  doc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from './FirebaseProvider';
import {
  BatchedNotification,
  NotificationPreferences,
  NotificationUserStateMap,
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
  userStateMap: NotificationUserStateMap;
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
  const [userStateMap, setUserStateMap] = useState<NotificationUserStateMap>({});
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
    userStateMap: {} as NotificationUserStateMap,
  });

  useEffect(() => {
    contextRef.current = {
      uid: user?.uid || null,
      role: role || null,
      email: user?.email || null,
      banom: userData?.banom || null,
      tingkatanPimpinan: userData?.tingkatanPimpinan || null,
      prefs: preferences,
      userStateMap,
    };
  }, [user?.uid, role, user?.email, userData?.banom, userData?.tingkatanPimpinan, preferences, userStateMap]);

  // Scalable per-user read/dismiss state subcollection (avoids shared broadcast doc contention & 500-UID cap)
  useEffect(() => {
    if (!user?.uid) {
      setUserStateMap({});
      return;
    }
    const stateQuery = query(
      collection(db, 'users', user.uid, 'notification_state'),
      orderBy('updatedAt', 'desc'),
      limit(200)
    );
    const unsub = onSnapshot(
      stateQuery,
      (snapshot) => {
        const nextMap: NotificationUserStateMap = {};
        snapshot.docs.forEach((d) => {
          const data = d.data() || {};
          nextMap[d.id] = {
            read: Boolean(data.read),
            dismissed: Boolean(data.dismissed),
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          };
        });
        setUserStateMap(nextMap);
      },
      (error) => {
        console.warn('Notification user state snapshot notice:', error?.message || error);
      }
    );
    return () => unsub();
  }, [user?.uid]);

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
      if (isNotificationReadByUser(data, ctx.uid, ctx.userStateMap)) return;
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
              const nowIso = new Date().toISOString();
              setDoc(
                doc(db, 'users', ctx.uid, 'notification_state', data.id),
                { read: true, dismissed: false, updatedAt: nowIso },
                { merge: true }
              ).catch(() => {});
              const isPrivate =
                data.targetUserId === ctx.uid ||
                (data.userId === ctx.uid && data.targetRole !== 'all');
              if (isPrivate) {
                updateDoc(doc(db, 'notifications', data.id), { read: true }).catch(() => {});
              }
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

    const normalizedEmail = (user.email || '').trim().toLowerCase();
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
          ...(normalizedEmail
            ? [
                {
                  key: 'target_email',
                  q: query(
                    collection(db, 'notifications'),
                    where('targetEmail', '==', normalizedEmail),
                    limit(40)
                  ),
                },
              ]
            : []),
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
  }, [user?.uid, user?.email, role]);

  const relevantNotifications = useMemo(() => {
    if (!user?.uid) return [];
    return filterRelevantNotifications(rawNotifications, {
      uid: user.uid,
      role,
      email: user.email,
      banom: userData?.banom,
      tingkatanPimpinan: userData?.tingkatanPimpinan,
      prefs: preferences,
      userStateMap,
    });
  }, [
    rawNotifications,
    user?.uid,
    user?.email,
    role,
    userData?.banom,
    userData?.tingkatanPimpinan,
    preferences,
    userStateMap,
  ]);

  const notifications = useMemo(
    () => batchNotifications(relevantNotifications, user?.uid, userStateMap),
    [relevantNotifications, user?.uid, userStateMap]
  );

  const unreadCount = useMemo(
    () => relevantNotifications.filter((n) => !isNotificationReadByUser(n, user?.uid, userStateMap)).length,
    [relevantNotifications, user?.uid, userStateMap]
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
      const nowIso = new Date().toISOString();
      try {
        const ops: BatchedWriteOp[] = [];
        targets.forEach((item) => {
          ops.push({
            type: 'set',
            ref: doc(db, 'users', user.uid, 'notification_state', item.id),
            data: {
              read: true,
              dismissed: Boolean(userStateMap[item.id]?.dismissed),
              updatedAt: nowIso,
            },
            options: { merge: true },
          });
          const isPrivate =
            item.targetUserId === user.uid ||
            (item.userId === user.uid && item.targetRole !== 'all');
          if (isPrivate) {
            ops.push({
              type: 'update',
              ref: doc(db, 'notifications', item.id),
              data: { read: true },
            });
          }
        });
        await commitBatchedWrites(db, ops);
      } catch (error) {
        console.error('Error marking notification as read:', error);
      }
    },
    [user?.uid, userStateMap, resolveTargetDocs]
  );

  const markAllAsRead = useCallback(async () => {
    if (!user?.uid) return;
    const unread = relevantNotifications.filter(
      (n) => !isNotificationReadByUser(n, user.uid, userStateMap)
    );
    if (unread.length === 0) return;
    const nowIso = new Date().toISOString();
    try {
      const ops: BatchedWriteOp[] = [];
      unread.forEach((item) => {
        ops.push({
          type: 'set',
          ref: doc(db, 'users', user.uid, 'notification_state', item.id),
          data: {
            read: true,
            dismissed: Boolean(userStateMap[item.id]?.dismissed),
            updatedAt: nowIso,
          },
          options: { merge: true },
        });
        const isPrivate =
          item.targetUserId === user.uid ||
          (item.userId === user.uid && item.targetRole !== 'all');
        if (isPrivate) {
          ops.push({
            type: 'update',
            ref: doc(db, 'notifications', item.id),
            data: { read: true },
          });
        }
      });
      await commitBatchedWrites(db, ops);
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
    }
  }, [user?.uid, userStateMap, relevantNotifications]);

  const dismissNotification = useCallback(
    async (notifOrId: string | AppNotification | BatchedNotification<AppNotification>) => {
      if (!user?.uid) return;
      const targets = resolveTargetDocs(notifOrId);
      if (targets.length === 0) return;
      const isAdminUser = isAdminOrDeveloper(role || userData?.role);
      const nowIso = new Date().toISOString();
      try {
        const ops: BatchedWriteOp[] = [];
        targets.forEach((item) => {
          const isStrictlyPrivate =
            item.targetUserId === user.uid ||
            (item.userId === user.uid && item.targetRole !== 'all');
          if (isAdminUser && isStrictlyPrivate) {
            ops.push({
              type: 'delete',
              ref: doc(db, 'notifications', item.id),
            });
          } else {
            ops.push({
              type: 'set',
              ref: doc(db, 'users', user.uid, 'notification_state', item.id),
              data: {
                read: true,
                dismissed: true,
                updatedAt: nowIso,
              },
              options: { merge: true },
            });
          }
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
        targetEmail: data.targetEmail ? data.targetEmail.trim().toLowerCase() : undefined,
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
        userStateMap,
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
