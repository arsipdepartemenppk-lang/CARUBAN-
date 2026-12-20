import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, authPersistenceReady, db } from '../firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Firestore, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import { messaging } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { Role } from '../types';
import {
  FULL_ADMIN_PERMISSIONS,
  isAdminOrDeveloper,
  isPermanentAdminDeveloperEmail,
} from '../utils/rbac';
import { authFetch } from '../utils/authFetch';
import { clearOfflineUserSummary, saveOfflineUserSummary } from '../utils/offlineAccess';

interface FirebaseContextType {
  db: Firestore;
  user: User | null;
  userData: any | null;
  loading: boolean;
  authReady: boolean;
  role: Role | null;
}

const FirebaseContext = createContext<FirebaseContextType | null>(null);

export const FirebaseProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<Role | null>(null);

  useEffect(() => {
    let active = true;
    let resolved = false;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    // Allow offline public screens to stop spinning without marking auth as definitely signed out
    const failsafeTimer = window.setTimeout(() => {
      if (active && !resolved) {
        setLoading(false);
      }
    }, isOffline ? 1200 : 8000);

    let unsubUser: (() => void) | null = null;
    let unsubscribeAuth: (() => void) | null = null;

    const attachAuthListener = () => {
      if (!active) return;
      unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
        if (!active) return;
        resolved = true;
        setAuthReady(true);
        window.clearTimeout(failsafeTimer);
        console.log('Auth state changed:', currentUser?.email || 'No user');
        setUser(currentUser);
      
      if (unsubUser) {
        unsubUser();
        unsubUser = null;
      }

      if (currentUser) {
        const user = currentUser;
        const isUserPermanentAdmin = isPermanentAdminDeveloperEmail(user.email);
        const userDocRef = doc(db, 'users', user.uid);

        unsubUser = onSnapshot(userDocRef, (snapshot) => {
          console.log('User doc snapshot received:', snapshot.exists() ? 'Exists' : 'Not found');
          if (snapshot.exists()) {
            const data = snapshot.data();
            const isPermanentByData =
              isUserPermanentAdmin || isPermanentAdminDeveloperEmail(data.email);
            const finalRole = (
              isPermanentByData
                ? data.role === 'developer'
                  ? 'developer'
                  : 'admin'
                : data.role || 'user'
            ) as Role;

            // Sync permanent admin & developer role + full permissions back to document if needed
            if (
              isPermanentByData &&
              (!isAdminOrDeveloper(data.role) ||
                !data.isPermanentAdminDeveloper ||
                !data.permissions?.canManageUsers)
            ) {
              setDoc(
                userDocRef,
                {
                  role: finalRole,
                  isPermanentAdminDeveloper: true,
                  isAdminSpecial: true,
                  permissions: FULL_ADMIN_PERMISSIONS,
                },
                { merge: true }
              ).catch(console.error);
            }

            const resolvedUserData: Record<string, any> = {
              ...data,
              role: finalRole,
              ...(isPermanentByData
                ? {
                    isPermanentAdminDeveloper: true,
                    isAdminSpecial: true,
                    permissions: FULL_ADMIN_PERMISSIONS,
                  }
                : {}),
            };
            setUserData(resolvedUserData);
            setRole(finalRole);
            saveOfflineUserSummary({
              uid: user.uid,
              email: user.email,
              displayName: resolvedUserData.displayName || user.displayName,
              role: finalRole,
              banom: resolvedUserData.banom,
              tingkatanPimpinan: resolvedUserData.tingkatanPimpinan,
              poinSkill: resolvedUserData.poinSkill,
              updatedAt: new Date().toISOString(),
            });
          } else if (isUserPermanentAdmin) {
            setRole('admin');
            const adminDoc = {
              uid: user.uid,
              email: user.email,
              displayName: user.displayName || 'Admin & Developer Tetap',
              role: 'admin' as Role,
              isPermanentAdminDeveloper: true,
              isAdminSpecial: true,
              permissions: FULL_ADMIN_PERMISSIONS,
              poinSkill: 100,
              createdAt: new Date().toISOString()
            };
            setUserData(adminDoc);
            saveOfflineUserSummary({
              uid: user.uid,
              email: user.email,
              displayName: adminDoc.displayName,
              role: 'admin',
              poinSkill: 100,
              updatedAt: new Date().toISOString(),
            });
            setDoc(userDocRef, adminDoc, { merge: true }).catch(console.error);
          } else if (user.isAnonymous) {
            setRole('user');
            setUserData({ role: 'user', displayName: 'Tamu', isAnonymous: true });
          } else {
            setRole('user');
            setUserData({
              uid: user.uid,
              email: user.email,
              displayName: user.displayName || 'Pengguna',
              photoURL: user.photoURL || null,
              role: 'user',
              poinSkill: 0,
            });
          }
          setLoading(false);
        }, (error) => {
          console.warn('User doc snapshot sync notice (offline or connecting):', error?.message || error);
          if (isUserPermanentAdmin) {
            setRole('admin');
            setUserData({
              role: 'admin',
              displayName: user.displayName || 'Admin & Developer Tetap',
              isPermanentAdminDeveloper: true,
              isAdminSpecial: true,
              permissions: FULL_ADMIN_PERMISSIONS,
              poinSkill: 100,
            });
          } else {
            // Keep existing state or mark loading complete for offline use
            setRole((prev) => prev || (user.isAnonymous ? 'user' : null));
          }
          setLoading(false);
        });
      } else {
        setRole(null);
        setUserData(null);
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          clearOfflineUserSummary();
        }
        setLoading(false);
      }
      });
    };

    authPersistenceReady.finally(attachAuthListener);

    return () => {
      active = false;
      window.clearTimeout(failsafeTimer);
      if (unsubscribeAuth) unsubscribeAuth();
      if (unsubUser) unsubUser();
    };
  }, []);

  const userUid = user?.uid ?? null;
  const userEmail = user?.email ?? null;
  const userDisplayName = user?.displayName ?? null;

  useEffect(() => {
    if (!userUid) return;

    const statusRef = doc(db, 'user_status', userUid);
    let visibilityTimer: number | null = null;
    let lastWrittenOnline: boolean | null = null;

    const setOnline = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (lastWrittenOnline === true) return;
      lastWrittenOnline = true;
      try {
        await setDoc(
          statusRef,
          {
            isOnline: true,
            lastSeen: new Date().toISOString(),
            email: userEmail,
            displayName: userDisplayName,
          },
          { merge: true }
        );
      } catch (error) {
        lastWrittenOnline = null;
        console.warn('Offline/online status notice:', error);
      }
    };

    const setOffline = async () => {
      if (!auth.currentUser) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (lastWrittenOnline === false) return;
      lastWrittenOnline = false;
      try {
        await setDoc(
          statusRef,
          {
            isOnline: false,
            lastSeen: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch (error: any) {
        lastWrittenOnline = null;
        if (error?.code === 'permission-denied') return;
        console.warn('Error setting offline status:', error);
      }
    };

    void setOnline();

    const handleVisibilityChange = () => {
      if (visibilityTimer !== null) {
        window.clearTimeout(visibilityTimer);
        visibilityTimer = null;
      }
      if (document.visibilityState === 'visible') {
        void setOnline();
      } else {
        // Delay offline write slightly so quick app switches (camera/gallery/share) do not churn Firestore
        visibilityTimer = window.setTimeout(() => {
          void setOffline();
        }, 5000);
      }
    };

    const handleBeforeUnload = () => {
      void setOffline();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      if (visibilityTimer !== null) {
        window.clearTimeout(visibilityTimer);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [userUid, userEmail, userDisplayName]);

  // FCM Token Registration (only when online and valid VAPID key is configured)
  useEffect(() => {
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    if (user && messaging && vapidKey && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      const registerFCM = async () => {
        try {
          if (typeof Notification === 'undefined') return;
          const permission = await Notification.requestPermission();
          if (permission === 'granted') {
            const token = await getToken(messaging, { vapidKey });
            if (token) {
              await setDoc(doc(db, 'users', user.uid), {
                fcmToken: token,
                lastTokenUpdate: new Date().toISOString()
              }, { merge: true });

              const MANAGEMENT_ROLES = ['admin', 'developer', 'PC', 'PAC', 'PK'];
              if (MANAGEMENT_ROLES.includes(role || '')) {
                authFetch('/api/notifications/subscribe', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ uid: user.uid, token, topic: 'management' })
                }).catch(err => console.warn('Failed to subscribe to topic:', err));
              }
            }
          }
        } catch (error) {
          console.warn('FCM registration notice:', error);
        }
      };

      registerFCM();
    }
  }, [user, role]);

  return (
    <FirebaseContext.Provider value={{ db, user, userData, loading, authReady, role }}>
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = () => {
  const context = useContext(FirebaseContext);
  if (!context) throw new Error('useFirebase must be used within a FirebaseProvider');
  return context;
};
