import type express from 'express';
import { getAuth } from 'firebase-admin/auth';

export const PERMANENT_ADMIN_EMAILS = new Set([
  'arsipdepartemenppk@gmail.com',
  'syifaudina15@gmail.com',
]);

export interface AuthenticatedRequestUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role?: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedRequestUser;
    }
  }
}

function extractBearerToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function createAuthMiddleware(deps: {
  getFirebaseApp: () => any;
  getFirestore: () => any;
}) {
  const requireAuth: express.RequestHandler = async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Sesi otentikasi diperlukan. Silakan login terlebih dahulu.' });
    }

    const app = deps.getFirebaseApp();
    if (!app) {
      return res.status(503).json({ error: 'Layanan otentikasi server belum siap.' });
    }

    try {
      const decoded = await getAuth(app).verifyIdToken(token);
      req.authUser = {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : null,
        emailVerified: Boolean(decoded.email_verified),
        role: typeof (decoded as any).role === 'string' ? (decoded as any).role : undefined,
      };
      return next();
    } catch (err: any) {
      return res.status(401).json({
        error: 'Token otentikasi tidak valid atau sudah kedaluwarsa.',
      });
    }
  };

  const requireAdmin: express.RequestHandler = async (req, res, next) => {
    await requireAuth(req, res, async () => {
      const user = req.authUser;
      if (!user) return;

      const emailLower = (user.email || '').trim().toLowerCase();
      if (emailLower && PERMANENT_ADMIN_EMAILS.has(emailLower)) {
        user.role = 'admin';
        return next();
      }

      if (user.role === 'admin' || user.role === 'developer') {
        return next();
      }

      const firestore = deps.getFirestore();
      if (firestore) {
        try {
          const userDoc = await firestore.collection('users').doc(user.uid).get();
          const role = userDoc.exists ? userDoc.data()?.role : null;
          if (role === 'admin' || role === 'developer') {
            user.role = role;
            return next();
          }
        } catch (err: any) {
          // On Starter Tier projects without server Firestore IAM, only permanent admins or custom-claim admins pass
          console.warn('requireAdmin Firestore role lookup notice:', err?.message || err);
        }
      }

      return res.status(403).json({
        error: 'Akses ditolak: Endpoint ini khusus Administrator atau Developer.',
      });
    });
  };

  return { requireAuth, requireAdmin };
}
