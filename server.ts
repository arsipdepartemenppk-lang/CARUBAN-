import 'dotenv/config';
import express from 'express';
import path from 'path';
import multer from 'multer';
import sqlite3 from 'sqlite3';
import { v4 as uuidv4 } from 'uuid';
import cors from 'cors';
import fs from 'fs';
import crypto from 'crypto';
import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { calendar as googleCalendar, auth as googleAuth } from 'googleapis/build/src/apis/calendar/index.js';
import { v2 as cloudinary } from 'cloudinary';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { waf } from './src/server/waf';
import { createAuthMiddleware } from './src/server/authMiddleware';
import { registerLibraryProxyRoutes } from './src/server/libraryProxyRoutes';

// Configure Cloudinary
if (process.env.CLOUDINARY_CLOUD_NAME) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

// Initialize Firebase Admin
let firebaseApp: any;
let firestore: any;
let firebaseConfig: any;

try {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    if (!getApps().length) {
      const adminConfig: any = {
        projectId: firebaseConfig.projectId,
      };

      try {
        adminConfig.credential = applicationDefault();
      } catch (e) {
        console.warn('Could not initialize applicationDefault credentials, continuing without them:', e);
      }

      firebaseApp = initializeApp(adminConfig);
    } else {
      firebaseApp = getApps()[0];
    }

    if (firebaseConfig.firestoreDatabaseId) {
      firestore = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
    } else {
      firestore = getFirestore(firebaseApp);
    }
  } else {
    console.error('firebase-applet-config.json not found');
  }
} catch (error) {
  console.error('Error initializing Firebase Admin:', error);
}

const { requireAuth, requireAdmin } = createAuthMiddleware({
  getFirebaseApp: () => firebaseApp,
  getFirestore: () => firestore,
});

// Ensure uploads directory exists
const uploadsDir = path.join('/tmp', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Initialize SQLite Database (media blobs & WAF stats persistence)
const db = new sqlite3.Database('/tmp/database.sqlite');

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      data BLOB,
      mimeType TEXT NOT NULL,
      filename TEXT NOT NULL,
      localPath TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS security_stats (
      key TEXT PRIMARY KEY,
      value INTEGER
    )
  `);
});

const oauth2Client = new googleAuth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  `${process.env.APP_URL}/auth/google/callback`
);

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection in server:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception in server:', err);
});

async function startServer() {
  const app = express();
  const portFlagIdx = process.argv.indexOf('--port');
  const cliPort = portFlagIdx !== -1 ? Number(process.argv[portFlagIdx + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;

  // 1. Web Application Firewall (WAF) & Anti-DDoS Mitigation Shield
  app.use(waf.middleware);

  const allowedOrigins = process.env.APP_URL ? [process.env.APP_URL] : true;
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: '2mb' }));

  // --- WAF Persistence with SQLite ---
  db.all('SELECT key, value FROM security_stats', [], (err, rows: any[]) => {
    if (!err && rows && rows.length > 0) {
      const stats: Record<string, number> = {};
      rows.forEach((row) => {
        stats[row.key] = row.value;
      });
      waf.loadStats(stats);
    }
  });

  setInterval(() => {
    const data = waf.getPersistenceData();
    Object.entries(data).forEach(([key, value]) => {
      db.run('INSERT OR REPLACE INTO security_stats (key, value) VALUES (?, ?)', [key, value]);
    });
  }, 5 * 60 * 1000);

  // --- Web Application Firewall (WAF) Management & Audit API (Admin-only) ---
  app.get('/api/security/waf-stats', requireAdmin, (_req, res) => {
    res.json(waf.getStats());
  });

  app.post('/api/security/toggle-shield', requireAdmin, (req, res) => {
    const { mode } = req.body || {};
    if (mode && ['normal', 'high_alert', 'under_attack'].includes(mode)) {
      waf.setDefenseMode(mode);
      return res.json({ success: true, mode: waf.defenseMode });
    }
    res.status(400).json({ error: 'Invalid mode. Allowed: normal, high_alert, under_attack' });
  });

  app.post('/api/security/unban-ip', requireAdmin, (req, res) => {
    const { ip } = req.body || {};
    if (!ip || typeof ip !== 'string') return res.status(400).json({ error: 'Missing IP' });
    const success = waf.unbanIp(ip.trim());
    res.json({ success, ip: ip.trim() });
  });

  app.post('/api/security/simulate-mitigation', requireAdmin, (req, res) => {
    const { attackType = 'HTTP_FLOOD', count = 1000 } = req.body || {};
    const safeCount = Math.min(Math.max(Number(count) || 500, 1), 50000);
    waf.totalAttacksBlocked += safeCount;
    if (attackType === 'HTTP_FLOOD') waf.totalFloodAttempts += safeCount;
    if (attackType === 'SCANNER_PROBE') waf.totalScannerProbes += safeCount;
    if (attackType === 'BRUTE_FORCE') waf.totalBruteForceBlocked += safeCount;

    waf.recordAttack(
      `185.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`,
      '/api/auth/login-probe',
      'POST',
      `Simulated ${attackType} wave mitigation`,
      'Mozilla/5.0 (Bot-Attack-Simulation)',
      'HIGH'
    );
    res.json({ success: true, stats: waf.getStats() });
  });

  app.get('/api/security/deep-audit', requireAdmin, async (_req, res) => {
    try {
      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const collections = ['members', 'pimpinan', 'security_audit_logs'];
      const auditResult: any = {
        timestamp: new Date().toISOString(),
        collections: {},
        overallStatus: 'SECURE',
        anomalies: [],
      };

      for (const colName of collections) {
        const snapshot = await dbInstance.collection(colName).limit(100).get();
        let encryptedCount = 0;
        let plainCount = 0;

        snapshot.forEach((doc: any) => {
          const data = doc.data();
          const isEncrypted =
            data._isEncrypted === true ||
            data.isEncrypted === true ||
            (data.namaLengkap && typeof data.namaLengkap === 'string' && data.namaLengkap.length > 50) ||
            Boolean(data.cipherPayload);

          if (isEncrypted) encryptedCount++;
          else plainCount++;
        });

        auditResult.collections[colName] = {
          totalScanned: snapshot.size,
          encrypted: encryptedCount,
          plain: plainCount,
          health: plainCount === 0 ? 'HEALTHY' : 'WARNING',
        };

        if (plainCount > 0 && colName !== 'security_audit_logs') {
          auditResult.overallStatus = 'WARNING';
          auditResult.anomalies.push(`Koleksi ${colName} memiliki ${plainCount} data tidak terenkripsi.`);
        }
      }

      res.json(auditResult);
    } catch (error: any) {
      console.error('Deep Audit Error:', error);
      res.status(500).json({ error: error.message || 'Gagal melakukan deep audit' });
    }
  });

  // --- Public Letter QR Verification Endpoint ---
  app.get('/api/surat/verify/:id', async (req, res) => {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!rawId || rawId.length > 160) {
        return res.status(400).json({ valid: false, error: 'Identifier surat tidak valid.' });
      }
      const dbInstance = firestore;
      if (!dbInstance) {
        return res.status(503).json({ valid: false, unavailable: true, error: 'Database belum siap.' });
      }

      const decodedNomor = decodeURIComponent(rawId);
      const slashNomor = decodedNomor.replace(/-/g, '/');
      const candidates = Array.from(new Set([decodedNomor, slashNomor]));

      const checkCollection = async (
        colName: 'suratKeluar' | 'suratMasuk' | 'agendas',
        jenisSurat: string
      ) => {
        for (const nomor of candidates) {
          const snap = await dbInstance.collection(colName).where('nomorSurat', '==', nomor).limit(1).get();
          if (!snap.empty) {
            const data = snap.docs[0].data() || {};
            return {
              valid: true,
              source: colName,
              jenisSurat,
              nomorSurat: data.nomorSurat || nomor,
              perihal: data.perihal || data.title || '-',
              tujuan: data.tujuanSurat || data.tujuan || data.asalSurat || data.location || '-',
              tanggal: data.tanggalKirim || data.tanggalSurat || data.tanggalTerima || data.tanggal || data.date || data.createdAt || null,
              status: data.status || 'Tercatat',
              penandatangan: data.penandatangan || data.organizer || 'PC IPNU-IPPNU Kabupaten Cirebon',
            };
          }
        }
        return null;
      };

      const found =
        (await checkCollection('suratKeluar', 'Surat Keluar')) ||
        (await checkCollection('suratMasuk', 'Surat Masuk')) ||
        (await checkCollection('agendas', 'Surat / Agenda'));

      if (found) {
        return res.json(found);
      }
      return res.status(404).json({ valid: false });
    } catch (error: any) {
      console.warn('Letter verification lookup notice:', error?.message || error);
      return res.status(503).json({
        valid: false,
        unavailable: true,
        error: 'Layanan verifikasi publik sementara tidak dapat menjangkau database.',
      });
    }
  });

  // --- Google Calendar OAuth Routes ---
  app.get('/api/auth/google/url', requireAuth, (req, res) => {
    const uid = req.authUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });

    const requestedUid = String(req.query.uid || '').trim();
    if (requestedUid && requestedUid !== uid) {
      return res.status(403).json({ error: 'UID tidak sesuai dengan sesi aktif.' });
    }

    const scopes = ['https://www.googleapis.com/auth/calendar.events'];
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      prompt: 'consent',
      state: uid,
    });

    res.json({ url });
  });

  app.get('/auth/google/callback', async (req, res) => {
    const { code, state: uid } = req.query;
    if (!code || !uid || typeof code !== 'string' || typeof uid !== 'string') {
      return res.status(400).send('Missing code or state');
    }

    try {
      const { tokens } = await oauth2Client.getToken(code);
      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const userRef = dbInstance.collection('users').doc(uid);
      await userRef.set({ googleCalendarTokens: tokens }, { merge: true });

      res.send(`
        <html>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS' }, window.location.origin);
                window.close();
              } else {
                window.location.href = '/agenda';
              }
            </script>
            <p>Authentication successful. You can close this window.</p>
          </body>
        </html>
      `);
    } catch (error) {
      console.error('Error getting tokens:', error);
      res.status(500).send('Authentication failed');
    }
  });

  app.post('/api/calendar/sync', requireAuth, async (req, res) => {
    const { event } = req.body || {};
    const uid = req.authUser?.uid;
    const requestedUid = req.body?.uid ? String(req.body.uid) : uid;
    if (!uid || !event || requestedUid !== uid) {
      return res.status(403).json({ error: 'Akses ditolak atau data event tidak lengkap.' });
    }

    try {
      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const userDoc = await dbInstance.collection('users').doc(uid).get();
      const userData = userDoc.data();
      const tokens = userData?.googleCalendarTokens;

      if (!tokens) return res.status(401).json({ error: 'No Google tokens found' });

      const auth = new googleAuth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET
      );

      auth.on('tokens', async (newTokens) => {
        const updatedTokens = { ...tokens, ...newTokens };
        await dbInstance.collection('users').doc(uid).set({ googleCalendarTokens: updatedTokens }, { merge: true });
      });

      auth.setCredentials(tokens);
      const calendar = googleCalendar({ version: 'v3', auth });

      const calendarEvent = {
        summary: String(event.title || 'Agenda Caruban Core').slice(0, 200),
        description: String(event.description || '').slice(0, 1000),
        start: {
          dateTime: new Date(event.date).toISOString(),
          timeZone: 'Asia/Jakarta',
        },
        end: {
          dateTime: new Date(new Date(event.date).getTime() + 60 * 60 * 1000).toISOString(),
          timeZone: 'Asia/Jakarta',
        },
      };

      const response = await calendar.events.insert({
        calendarId: 'primary',
        requestBody: calendarEvent,
      });

      res.json({ success: true, eventId: response.data.id });
    } catch (error) {
      console.error('Error creating calendar event:', error);
      res.status(500).json({ error: 'Failed to sync event' });
    }
  });

  app.post('/api/notifications/send', requireAuth, async (req, res) => {
    const { title, body, topic, uids, url } = req.body || {};

    try {
      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const safeTitle = String(title || '').slice(0, 160);
      const safeBody = String(body || '').slice(0, 500);
      const safeUrl = typeof url === 'string' && url.startsWith('/') ? url : '/';

      const message: any = {
        notification: { title: safeTitle, body: safeBody },
        data: { url: safeUrl },
      };

      if (topic) {
        message.topic = String(topic);
      } else if (uids && Array.isArray(uids)) {
        const tokens: string[] = [];
        for (const uid of uids.slice(0, 100)) {
          const userDoc = await dbInstance.collection('users').doc(String(uid)).get();
          const token = userDoc.data()?.fcmToken;
          if (token) tokens.push(token);
        }

        if (tokens.length === 0) return res.json({ success: true, sent: 0 });

        const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
        const response = await messaging.sendEachForMulticast({
          tokens,
          notification: { title: safeTitle, body: safeBody },
          data: { url: safeUrl },
        });
        return res.json({ success: true, sent: response.successCount });
      }

      const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
      await messaging.send(message);
      res.json({ success: true });
    } catch (error) {
      console.error('Error sending notification:', error);
      res.status(500).json({ error: 'Failed to send notification' });
    }
  });

  app.post('/api/notifications/subscribe', requireAuth, async (req, res) => {
    const { token, topic } = req.body || {};
    if (!token || !topic) return res.status(400).json({ error: 'Token dan topic wajib diisi' });
    try {
      const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
      await messaging.subscribeToTopic(String(token), String(topic));
      res.json({ success: true });
    } catch (error) {
      console.error('Subscription error:', error);
      res.status(500).json({ error: 'Failed to subscribe to topic' });
    }
  });

  app.get('/api/notifications/reminders', requireAuth, async (_req, res) => {
    try {
      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const now = new Date();
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const visitasis = await dbInstance
        .collection('visitasis')
        .where('tanggalVisitasi', '>=', now.toISOString().slice(0, 10))
        .where('tanggalVisitasi', '<=', tomorrow.toISOString().slice(0, 10))
        .get();

      let sentCount = 0;
      for (const docSnap of visitasis.docs) {
        const data = docSnap.data();
        if (data.status === 'Terjadwal') {
          const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
          await messaging.send({
            notification: {
              title: 'Pengingat Visitasi Besok',
              body: `Besok ada jadwal visitasi ke ${data.targetLembaga} pukul ${data.waktu || '09:00'} WIB.`,
            },
            topic: 'management',
            data: { url: '/visitasi' },
          });
          sentCount++;
        }
      }

      res.json({ success: true, remindersSent: sentCount });
    } catch (error: any) {
      const msg = String(error?.message || '');
      if (msg.includes('PERMISSION_DENIED') || error?.code === 7) {
        return res.status(200).json({
          success: true,
          remindersSent: 0,
          mode: 'client_handled',
          message: 'Pengingat visitasi ditangani secara real-time di sisi klien.',
        });
      }
      console.error('Reminder check error:', error);
      res.status(500).json({ error: 'Failed to check reminders' });
    }
  });

  // Serve static files from public folder
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.use('/uploads', express.static(uploadsDir));

  // --- Security: Multer Configuration with Disk Storage ---
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
      const sanitizedFilename = `${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9.]/g, '_')}`;
      cb(null, sanitizedFilename);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB limit
    },
    fileFilter: (_req, file, cb) => {
      const allowedTypes = [
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/gif',
        'image/webp',
        'image/svg+xml',
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'audio/mpeg',
        'audio/wav',
        'audio/ogg',
        'audio/mp3',
        'application/pdf',
        'application/x-pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain',
        'application/octet-stream',
      ];
      const allowedExtensions = /\.(jpe?g|png|gif|webp|mp4|webm|mov|mp3|wav|ogg|pdf|docx?|xlsx?|txt)$/i;

      if (allowedTypes.includes(file.mimetype) || allowedExtensions.test(file.originalname || '')) {
        cb(null, true);
      } else {
        cb(new Error('Tipe file tidak didukung! Gunakan PDF, JPG/PNG, atau DOC/DOCX.'));
      }
    },
  });

  app.post('/api/media/upload', requireAuth, (req, res) => {
    upload.single('file')(req, res, async (uploadErr: any) => {
      if (uploadErr) {
        return res.status(400).json({ error: uploadErr.message || 'Gagal memproses file unggahan' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Tidak ada file yang diunggah' });
      }

      const mediaId = uuidv4();
      const filename = req.file.filename;
      const originalName = req.file.originalname || filename;
      const ext = path.extname(originalName).toLowerCase();
      let resolvedMime = req.file.mimetype;
      if ((!resolvedMime || resolvedMime === 'application/octet-stream') && ext === '.pdf') {
        resolvedMime = 'application/pdf';
      } else if ((!resolvedMime || resolvedMime === 'application/octet-stream') && ext === '.docx') {
        resolvedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      } else if ((!resolvedMime || resolvedMime === 'application/octet-stream') && ext === '.doc') {
        resolvedMime = 'application/msword';
      }
      const localPath = `/uploads/${filename}`;
      const apiMediaUrl = `/api/media/${mediaId}`;

      try {
        const isImage = resolvedMime.startsWith('image/');
        const isVideo = resolvedMime.startsWith('video/');

        if (process.env.CLOUDINARY_CLOUD_NAME && (isImage || isVideo)) {
          try {
            const result = await cloudinary.uploader.upload(req.file.path, {
              folder: 'caruban_core',
              resource_type: 'auto',
            });

            fs.unlinkSync(req.file.path);
            return res.json({
              id: mediaId,
              url: result.secure_url,
              filename: originalName,
              mimeType: resolvedMime,
              size: req.file.size,
              isCloudinary: true,
              persistent: true,
            });
          } catch (cloudinaryErr) {
            console.error('Cloudinary upload error, falling back to local:', cloudinaryErr);
          }
        }

        const fileBuffer = await fs.promises.readFile(req.file.path);
        const stmt = db.prepare('INSERT INTO media (id, data, mimeType, filename, localPath) VALUES (?, ?, ?, ?, ?)');
        stmt.run(mediaId, fileBuffer, resolvedMime, originalName, localPath, (err) => {
          if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Gagal menyimpan media ke database' });
          }
          res.json({
            id: mediaId,
            url: apiMediaUrl,
            localPath,
            filename: originalName,
            mimeType: resolvedMime,
            size: req.file.size,
            persistent: false,
          });
        });
        stmt.finalize();
      } catch (error) {
        console.error('File processing error:', error);
        res.status(500).json({ error: 'Gagal memproses file' });
      }
    });
  });

  app.get('/api/media/:id', (req, res) => {
    const { id } = req.params;
    const isDownload = req.query.download === '1' || req.query.download === 'true';

    db.get('SELECT data, mimeType, filename, localPath FROM media WHERE id = ?', [id], (err, row: any) => {
      if (err || !row) {
        return res.status(404).send('Media tidak ditemukan');
      }

      const safeName = (row.filename || 'dokumen').replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', row.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${safeName}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000');

      if (row.localPath) {
        const filename = row.localPath.split('/').pop();
        const fullPath = path.join(uploadsDir, filename);
        if (fs.existsSync(fullPath)) {
          return res.sendFile(fullPath);
        }
      }

      if (row.data) {
        return res.send(row.data);
      }

      res.status(404).send('Media tidak ditemukan di penyimpanan');
    });
  });

  // --- Validated Webhooks (allowlisted fields + optional shared secret check) ---
  const validateWebhookSecret = (req: express.Request, res: express.Response): boolean => {
    const configuredSecret = process.env.WEBHOOK_SECRET;
    if (!configuredSecret) return true;
    const provided = String(req.headers['x-webhook-secret'] || '');
    if (provided !== configuredSecret) {
      res.status(401).json({ error: 'Unauthorized webhook signature' });
      return false;
    }
    return true;
  };

  app.post('/api/members/webhook', async (req, res) => {
    if (!validateWebhookSecret(req, res)) return;
    try {
      const body = req.body || {};
      const namaLengkap = String(body.namaLengkap || body.nama || '').trim().slice(0, 160);
      const email = String(body.email || '').trim().slice(0, 160);
      if (!namaLengkap || !email) {
        return res.status(400).json({ error: 'Data tidak lengkap (nama dan email wajib)' });
      }

      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const memberRef = dbInstance.collection('members').doc();
      const emailHash = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
      await memberRef.set({
        namaLengkap,
        email,
        emailHash,
        noHp: String(body.noHp || '').trim().slice(0, 40),
        namaSekolah: String(body.namaSekolah || '').trim().slice(0, 160),
        statusPimpinan: ['PC', 'PAC', 'PK', 'PR', 'Anggota'].includes(body.statusPimpinan)
          ? body.statusPimpinan
          : 'Anggota',
        organisasi: ['IPNU', 'IPPNU'].includes(body.organisasi) ? body.organisasi : 'IPNU',
        statusKeanggotaan: 'Aktif',
        createdAt: new Date().toISOString(),
        source: 'Google Forms Webhook',
      });
      res.status(200).json({ success: true, id: memberRef.id });
    } catch (error) {
      console.error('Webhook error:', error);
      res.status(500).json({ error: 'Gagal memproses webhook' });
    }
  });

  app.post('/api/beasiswa/webhook', async (req, res) => {
    if (!validateWebhookSecret(req, res)) return;
    try {
      const body = req.body || {};
      const namaLengkap = String(body.namaLengkap || body.nama || '').trim().slice(0, 160);
      const jenisBeasiswa = String(body.jenisBeasiswa || body.jenis || '').trim().slice(0, 120);
      const kampus = String(body.kampus || body.universitas || '').trim().slice(0, 160);

      if (!namaLengkap || !jenisBeasiswa || !kampus) {
        return res.status(400).json({
          error: 'Data tidak lengkap (namaLengkap, jenisBeasiswa, dan kampus wajib diisi)',
        });
      }

      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const docRef = dbInstance.collection('beasiswa_pendaftar').doc();
      await docRef.set({
        beasiswaId: String(body.beasiswaId || '').slice(0, 128),
        judulBeasiswa: String(body.judulBeasiswa || jenisBeasiswa).slice(0, 200),
        jenisBeasiswa,
        namaLengkap,
        kampus,
        fakultasProdi: String(body.fakultasProdi || body.prodi || '').slice(0, 160),
        nimNia: String(body.nimNia || body.nia || body.nim || '').slice(0, 80),
        asalPimpinan: String(body.asalPimpinan || body.pimpinan || '').slice(0, 160),
        noHp: String(body.noHp || body.whatsapp || '').slice(0, 40),
        sumberLink: String(body.sumberLink || 'Webhook / Link Eksternal').slice(0, 300),
        status: 'Terdaftar',
        createdAt: new Date().toISOString(),
      });
      res.status(200).json({ success: true, id: docRef.id });
    } catch (error) {
      console.error('Beasiswa webhook error:', error);
      res.status(500).json({ error: 'Gagal menyimpan data pendaftar beasiswa' });
    }
  });

  // --- Server-Side Gemini API Routes (Authenticated) ---
  const getAIClient = () => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      const err: any = new Error('GEMINI_API_KEY belum dikonfigurasi. Silakan atur API key di panel Settings > Secrets.');
      err.status = 503;
      err.code = 'MISSING_GEMINI_API_KEY';
      throw err;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  };

  const isQuotaError = (err: any) => {
    const status = err?.status || err?.code;
    const msg = String(err?.message || '');
    return status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
  };

  const isAuthKeyError = (err: any) => {
    const status = err?.status || err?.code;
    const msg = String(err?.message || '');
    return (
      status === 401 ||
      status === 403 ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('API key not valid')
    );
  };

  const sendGeminiErrorResponse = (res: express.Response, error: any, fallbackMessage: string) => {
    if (error?.code === 'MISSING_GEMINI_API_KEY') {
      return res.status(503).json({
        error: 'MISSING_GEMINI_API_KEY',
        code: 503,
        message: error.message,
      });
    }
    if (isQuotaError(error)) {
      return res.status(429).json({
        error: 'QUOTA_EXHAUSTED',
        code: 429,
        message: 'Kuota API Gemini sedang penuh (429 RESOURCE_EXHAUSTED). Silakan coba beberapa saat lagi atau periksa API key di Settings > Secrets.',
      });
    }
    if (isAuthKeyError(error)) {
      return res.status(403).json({
        error: 'INVALID_GEMINI_API_KEY',
        code: Number(error?.status) || 403,
        message: 'API key Gemini tidak valid atau ditolak (PERMISSION_DENIED). Silakan periksa kembali kunci pada panel Settings > Secrets.',
      });
    }
    const statusCode =
      typeof error?.status === 'number' && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    return res.status(statusCode).json({
      error: error?.message || fallbackMessage,
      code: statusCode,
      message: error?.message || fallbackMessage,
    });
  };

  const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const getCandidateModels = (preferred?: string) => {
    const invalidOrDeprecated = new Set([
      'gemini-3.8-flash',
      'gemini-flash-latest',
      'gemini-1.5-flash',
      'gemini-1.5-pro',
      'gemini-pro',
      'gemini-2.0-flash',
      'gemini-2.0-pro',
      'gemini-2.0-flash-thinking',
    ]);
    const validPreferred =
      preferred && !invalidOrDeprecated.has(preferred) ? preferred : 'gemini-4-hydrogen';
    return Array.from(new Set([validPreferred, 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']));
  };

  const buildModelConfig = (
    modelName: string,
    baseConfig: Record<string, any>,
    withGrounding: boolean,
    omitThinking = false
  ) => {
    const cfg: Record<string, any> = { ...baseConfig };

    // Gemini 4 models do not accept deprecated sampling parameters
    if (modelName.startsWith('gemini-4')) {
      delete cfg.temperature;
      delete cfg.topP;
      delete cfg.topK;
      delete cfg.candidateCount;
    }

    if (omitThinking) {
      delete cfg.thinkingConfig;
    } else if (modelName.startsWith('gemini-4')) {
      // Preserve explicit thinkingConfig if provided; otherwise let model use default reasoning
      if (cfg.thinkingConfig?.thinkingLevel === ThinkingLevel.MINIMAL) {
        delete cfg.thinkingConfig;
      }
    } else if (modelName.startsWith('gemini-3')) {
      // gemini-3.1-flash-lite defaults to MINIMAL; avoid forcing unsupported levels
      if (!baseConfig.thinkingConfig) {
        delete cfg.thinkingConfig;
      }
    } else {
      delete cfg.thinkingConfig;
    }

    if (withGrounding) {
      cfg.tools = [{ googleSearch: {} }];
    } else {
      delete cfg.tools;
    }
    return cfg;
  };

  const parseModelJsonObject = (rawText?: string): any => {
    const raw = String(rawText || '').trim();
    if (!raw) {
      throw new Error('Model mengembalikan respons kosong');
    }

    const stripped = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      const direct = JSON.parse(stripped);
      return Array.isArray(direct) ? { items: direct } : direct;
    } catch {
      const firstBrace = stripped.indexOf('{');
      const firstBracket = stripped.indexOf('[');
      if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
        const lastBracket = stripped.lastIndexOf(']');
        if (lastBracket > firstBracket) {
          const parsedArr = JSON.parse(stripped.slice(firstBracket, lastBracket + 1));
          return Array.isArray(parsedArr) ? { items: parsedArr } : parsedArr;
        }
      }
      const lastBrace = stripped.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        const parsedObj = JSON.parse(stripped.slice(firstBrace, lastBrace + 1));
        return Array.isArray(parsedObj) ? { items: parsedObj } : parsedObj;
      }
      throw new Error('Format JSON dari model AI tidak valid');
    }
  };

  const normalizeAgendaTime = (raw: any, fallback: string): string => {
    const cleaned = String(raw || '').replace(/\./g, ':').trim();
    const match = cleaned.match(/(\d{1,2}):(\d{2})/);
    if (!match) return fallback;
    const hh = Math.min(23, Math.max(0, Number(match[1]))).toString().padStart(2, '0');
    const mm = Math.min(59, Math.max(0, Number(match[2]))).toString().padStart(2, '0');
    return `${hh}:${mm}`;
  };

  const generateWithFallback = async (
    contents: any,
    baseConfig: Record<string, any> = {},
    preferredModel?: string,
    useSearchGrounding = false
  ) => {
    const client = getAIClient();
    const models = getCandidateModels(preferredModel);
    const attempts: { model: string; grounding: boolean; omitThinking: boolean }[] = [];

    if (useSearchGrounding) {
      attempts.push({ model: models[0], grounding: true, omitThinking: false });
    }
    for (const m of models) {
      attempts.push({ model: m, grounding: false, omitThinking: false });
    }
    if (baseConfig.thinkingConfig) {
      attempts.push({ model: 'gemini-4-hydrogen', grounding: false, omitThinking: true });
    }

    let lastError: any;
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      try {
        const response = await client.models.generateContent({
          model: attempt.model,
          contents,
          config: buildModelConfig(attempt.model, baseConfig, attempt.grounding, attempt.omitThinking),
        });
        return response;
      } catch (err: any) {
        lastError = err;
        if (isAuthKeyError(err)) {
          throw err;
        }
        if (i < attempts.length - 1) {
          await sleepMs(isQuotaError(err) ? 350 * (i + 1) : 150);
          continue;
        }
      }
    }
    throw lastError;
  };

  app.post('/api/gemini/generate', requireAuth, async (req, res) => {
    try {
      const { prompt, model, systemInstruction, config, useSearchGrounding } = req.body;
      if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

      const baseConfig: Record<string, any> = { ...(config || {}) };
      if (systemInstruction) {
        baseConfig.systemInstruction = systemInstruction;
      }

      const response = await generateWithFallback(prompt, baseConfig, model, Boolean(useSearchGrounding));
      const grounding = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      res.json({ text: response.text, grounding });
    } catch (error: any) {
      console.error('Server Gemini Generate Error:', error);
      return sendGeminiErrorResponse(res, error, 'Failed to generate content');
    }
  });

  app.post('/api/gemini/chat', requireAuth, async (req, res) => {
    try {
      const { message, history, systemInstruction, model } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const contentsPayload =
        Array.isArray(history) && history.length > 0
          ? [
              ...history.map((h: any) => ({
                role: h.role === 'model' || h.role === 'ai' ? 'model' : 'user',
                parts: [{ text: String(h.text || h.parts?.[0]?.text || '') }],
              })),
              { role: 'user', parts: [{ text: String(message) }] },
            ]
          : message;

      const response = await generateWithFallback(
        contentsPayload,
        {
          systemInstruction:
            systemInstruction ||
            'Anda adalah Rekan AI, asisten pustakawan digital resmi Perpustakaan Digital Caruban CORE PC IPNU IPPNU Kabupaten Cirebon.',
        },
        model,
        false
      );

      res.json({ text: response.text });
    } catch (error: any) {
      console.error('Server Gemini Chat Error:', error);
      return sendGeminiErrorResponse(res, error, 'Chat generation failed');
    }
  });

  app.post('/api/gemini/stream', requireAuth, async (req, res) => {
    try {
      const { message, history, systemInstruction, model, useSearchGrounding } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const client = getAIClient();
      const contentsPayload =
        Array.isArray(history) && history.length > 0
          ? [
              ...history.map((h: any) => ({
                role: h.role === 'model' || h.role === 'ai' ? 'model' : 'user',
                parts: [{ text: String(h.text || h.parts?.[0]?.text || '') }],
              })),
              { role: 'user', parts: [{ text: String(message) }] },
            ]
          : message;

      const baseConfig: Record<string, any> = {
        systemInstruction:
          systemInstruction ||
          'Anda adalah Rekan AI, asisten pustakawan digital resmi Perpustakaan Digital Caruban CORE untuk PC IPNU dan IPPNU Kabupaten Cirebon.',
      };

      const models = getCandidateModels(model);
      const attempts: { model: string; grounding: boolean }[] = [];
      if (useSearchGrounding) {
        attempts.push({ model: models[0], grounding: true });
      }
      for (const m of models) {
        attempts.push({ model: m, grounding: false });
      }

      let activeIterator: AsyncIterator<any> | null = null;
      let firstResult: IteratorResult<any> | null = null;
      let lastError: any = null;

      for (let i = 0; i < attempts.length; i++) {
        const attempt = attempts[i];
        try {
          const responseStream = await client.models.generateContentStream({
            model: attempt.model,
            contents: contentsPayload,
            config: buildModelConfig(attempt.model, baseConfig, attempt.grounding),
          });
          const iterator = responseStream[Symbol.asyncIterator]();
          const first = await iterator.next();
          activeIterator = iterator;
          firstResult = first;
          break;
        } catch (err: any) {
          lastError = err;
          if (isAuthKeyError(err)) {
            break;
          }
          if (i < attempts.length - 1) {
            await sleepMs(isQuotaError(err) ? 350 * (i + 1) : 150);
            continue;
          }
        }
      }

      if (!activeIterator || !firstResult) {
        throw lastError || new Error('Streaming unavailable');
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const emitChunk = (chunk: any) => {
        if (!chunk?.candidates || chunk.candidates.length === 0) return;
        const text = chunk.text || '';
        const grounding = chunk.candidates[0]?.groundingMetadata?.groundingChunks;
        res.write(`data: ${JSON.stringify({ text, grounding })}\n\n`);
      };

      if (!firstResult.done) {
        emitChunk(firstResult.value);
        while (true) {
          const step = await activeIterator.next();
          if (step.done) break;
          emitChunk(step.value);
        }
      }

      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error: any) {
      if (!res.headersSent) {
        if (!isQuotaError(error)) {
          console.error('Server Gemini Stream Error:', error);
        }
        return sendGeminiErrorResponse(res, error, 'Streaming failed');
      }
      res.write(`data: ${JSON.stringify({ text: '\n\n*(Koneksi stream terhenti sementara. Silakan coba beberapa saat lagi.)*' })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  });

  app.post('/api/gemini/asbabun-nuzul', requireAuth, async (req, res) => {
    try {
      const { surahNumber, verseNumber, surahName, translationText } = req.body;
      if (!surahNumber || !verseNumber) {
        return res.status(400).json({ error: 'surahNumber and verseNumber are required' });
      }

      const prompt = `Anda adalah seorang ahli tafsir dan ulama Al-Qur'an Ahlussunnah wal Jama'ah (Nahdlatul Ulama).
Tugas: Berikan Asbabun Nuzul (sebab-sebab turunnya ayat) untuk Surah ${surahName} (Surah ke-${surahNumber}) Ayat ${verseNumber}.
Terjemahan ayat: "${translationText || ''}".

Panduan penulisan:
1. Rujuk riwayat muktabar dari kitab 'Lubabun Nuqul fi Asbabin Nuzul' karya Imam Jalaluddin As-Suyuti atau 'Asbabun Nuzul' karya Imam Al-Wahidi.
2. Jelaskan peristiwa atau pertanyaan sahabat/kaum musyrikin yang melatarbelakangi turunnya ayat ini.
3. Jika ayat ini tidak memiliki sebab turun khusus (ghairu dzat asbab), jelaskan latar belakang konteks umum turunnya ayat di masa Rasulullah SAW (apakah periode Makkiyah atau Madaniyah) dan hikmah utamanya bagi pelajar NU.
4. Tulis dalam Bahasa Indonesia yang santun, jelas, ringkas, dan mudah dipahami (maksimal 2-3 paragraf).`;

      const response = await generateWithFallback(prompt, {}, 'gemini-4-hydrogen', false);
      res.json({ text: response.text });
    } catch (error: any) {
      console.error('Server Asbabun Nuzul Error:', error);
      return sendGeminiErrorResponse(res, error, 'Failed to retrieve Asbabun Nuzul');
    }
  });

  app.post('/api/gemini/generate-agenda', requireAuth, async (req, res) => {
    try {
      const {
        namaKegiatan,
        tingkat = 'PAC',
        wilayah = 'Kecamatan Palimanan',
        organisasi = 'BERSAMA',
        durasiHari = 2,
        tanggalMulai,
        lokasi = 'Gedung MWC NU',
        targetPeserta = 'Kader Pelajar & Santri',
        catatanKhusus = '',
      } = req.body || {};

      if (!namaKegiatan || !String(namaKegiatan).trim()) {
        return res.status(400).json({ error: 'namaKegiatan is required' });
      }

      const safeDurasiHari = Math.min(14, Math.max(1, Number(durasiHari) || 1));
      const safeTanggalMulai =
        typeof tanggalMulai === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tanggalMulai)
          ? tanggalMulai
          : new Date().toISOString().slice(0, 10);

      const prompt = `Anda adalah instruktur kaderisasi dan pengatur agenda ahli untuk organisasi IPNU (Ikatan Pelajar Nahdlatul Ulama) dan IPPNU (Ikatan Pelajar Putri Nahdlatul Ulama) di Kabupaten Cirebon.
Susunlah jadwal rundown kegiatan terstruktur dalam format JSON untuk kegiatan:
- Nama Kegiatan: ${String(namaKegiatan).trim()}
- Tingkat Penyelenggara: ${tingkat} (${wilayah})
- Organisasi: ${organisasi}
- Durasi: ${safeDurasiHari} hari
- Tanggal Mulai: ${safeTanggalMulai}
- Lokasi Utama: ${lokasi}
- Target Peserta: ${targetPeserta}
- Catatan Khusus: ${catatanKhusus || 'Sesuaikan standar baku kaderisasi & ke-NU-an'}

Aturan:
1. Buat sesi-sesi yang realistis, runtut dari Hari ke-1 hingga Hari ke-${safeDurasiHari}, lengkap dengan pembukaan, materi pokok (seperti Aswaja, Ke-NU-an, Ke-IPNU/IPPNU-an, Keorganisasian, Leadership), istirahat sholat, pembaiatan/penutupan sesuai jenis kegiatan.
2. Kolom category wajib salah satu dari: Kaderisasi, Rapat, PHBI, Konferensi, Umum.
3. Format startTime dan endTime wajib HH:MM (contoh 08:00, 09:30).
4. Kembalikan JSON object valid dengan properti "summary" (string) dan "items" (array berisi objek dengan field: dayNumber, title, category, startTime, endTime, location, organizer, description, targetParticipants).`;

      const agendaSchema = {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                dayNumber: { type: Type.INTEGER },
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                startTime: { type: Type.STRING },
                endTime: { type: Type.STRING },
                location: { type: Type.STRING },
                organizer: { type: Type.STRING },
                description: { type: Type.STRING },
                targetParticipants: { type: Type.STRING },
              },
              required: ['dayNumber', 'title', 'category', 'startTime', 'endTime', 'location', 'description'],
            },
          },
        },
        required: ['summary', 'items'],
      };

      let parsed: any = null;
      try {
        const response = await generateWithFallback(
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: agendaSchema,
            maxOutputTokens: 8192,
          },
          'gemini-4-hydrogen',
          false
        );
        parsed = parseModelJsonObject(response.text);
      } catch (primaryErr: any) {
        if (isQuotaError(primaryErr) || isAuthKeyError(primaryErr) || primaryErr?.code === 'MISSING_GEMINI_API_KEY') {
          throw primaryErr;
        }
        // Fallback retry without strict responseSchema in case schema constraint caused 400 or invalid JSON
        try {
          const fallbackResponse = await generateWithFallback(
            prompt,
            {
              responseMimeType: 'application/json',
              maxOutputTokens: 8192,
            },
            'gemini-4-hydrogen',
            false
          );
          parsed = parseModelJsonObject(fallbackResponse.text);
        } catch (secondaryErr: any) {
          if (isQuotaError(secondaryErr) || isAuthKeyError(secondaryErr) || secondaryErr?.code === 'MISSING_GEMINI_API_KEY') {
            throw secondaryErr;
          }
          // Final plain-text JSON prompt without responseMimeType for maximum compatibility
          const plainResponse = await generateWithFallback(
            `${prompt}\n\nPENTING: Balas HANYA dengan JSON murni tanpa teks pengantar dan tanpa blok markdown.`,
            {
              maxOutputTokens: 8192,
            },
            'gemini-3.1-flash-lite',
            false
          );
          parsed = parseModelJsonObject(plainResponse.text);
        }
      }

      const rawItems = Array.isArray(parsed)
        ? parsed
        : parsed?.items || parsed?.sessions || parsed?.rundown || parsed?.jadwal || parsed?.schedule || [];

      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return res.status(502).json({
          error: 'Draf jadwal AI kosong atau tidak lengkap',
          message: 'Model AI tidak mengembalikan sesi kegiatan yang valid. Silakan coba lagi.',
        });
      }

      const defaultOrganizer = `${tingkat} ${organisasi} ${wilayah}`.trim();
      const normalizedItems = rawItems.map((item: any, idx: number) => ({
        dayNumber: Math.min(safeDurasiHari, Math.max(1, Math.round(Number(item?.dayNumber) || 1))),
        title: String(item?.title || item?.namaSesi || item?.kegiatan || `Sesi Kegiatan ${idx + 1}`),
        category: String(item?.category || item?.kategori || 'Kaderisasi'),
        startTime: normalizeAgendaTime(item?.startTime || item?.jamMulai, '08:00'),
        endTime: normalizeAgendaTime(item?.endTime || item?.jamSelesai, '09:30'),
        location: String(item?.location || item?.lokasi || lokasi || 'Venue Kegiatan'),
        organizer: String(item?.organizer || item?.pemateri || defaultOrganizer),
        description: String(item?.description || item?.deskripsi || ''),
        targetParticipants: String(item?.targetParticipants || targetPeserta || ''),
      }));

      res.json({
        summary: String(parsed?.summary || parsed?.ringkasanAcara || `Rundown ${String(namaKegiatan).trim()}`),
        items: normalizedItems,
      });
    } catch (error: any) {
      console.error('Server Generate Agenda Error:', error);
      return sendGeminiErrorResponse(res, error, 'Gagal menghasilkan draf agenda AI');
    }
  });

  app.post('/api/gemini/analyze-system', requireAuth, async (req, res) => {
    try {
      const { suratData } = req.body;
      const prompt = `
        Analisis data sistem berikut untuk memberikan ringkasan eksekutif bagi admin PC IPNU & IPPNU Kabupaten Cirebon:
        Data Surat Masuk (10 terbaru): ${JSON.stringify(suratData || [])}
        
        Berikan:
        1. Ringkasan status (Green/Yellow/Red).
        2. Anomali atau masalah kritis yang perlu diperhatikan (jika ada).
        3. Rekomendasi tindakan singkat.
      `;

      const response = await generateWithFallback(
        prompt,
        {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              status: { type: Type.STRING, description: 'Status sistem: Green, Yellow, atau Red' },
              summary: { type: Type.STRING, description: 'Ringkasan eksekutif dari analisis data' },
              alerts: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Daftar anomali atau masalah kritis' },
              recommendations: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Daftar rekomendasi tindakan' },
            },
            required: ['status', 'summary', 'alerts', 'recommendations'],
          },
        },
        'gemini-4-hydrogen',
        false
      );

      res.json(parseModelJsonObject(response.text));
    } catch (error: any) {
      if (!isQuotaError(error)) {
        console.error('Server AI Analyze System Error:', error);
      }
      res.status(200).json({
        status: 'Yellow',
        summary: 'Analisis otomatis AI sedang tidak tersedia sementara.',
        alerts: [error?.message || 'Layanan analisis AI sedang mencapai batas kuota sementara.'],
        recommendations: ['Periksa data secara manual atau coba kembali beberapa saat lagi.'],
      });
    }
  });

  // Honest email notification endpoint (reports in-app-only unless external mail transport is added)
  app.post('/api/notifications/send-email', requireAuth, async (req, res) => {
    try {
      const { toEmail, subject, statusTag, reason, letterNumber, applicantName } = req.body || {};
      const emailLog = {
        to: String(toEmail || ''),
        subject: String(subject || `Notifikasi Peninjauan Surat: ${statusTag || ''}`),
        status: String(statusTag || ''),
        letterNumber: String(letterNumber || '-'),
        applicantName: String(applicantName || 'Pengaju Surat'),
        reason: String(reason || 'Sesuai Pedoman Administrasi IPNU-IPPNU'),
        timestamp: new Date().toISOString(),
      };

      res.json({
        success: true,
        emailSent: false,
        mode: 'in_app_only',
        message: 'Notifikasi in-app tersimpan; pengiriman email eksternal belum aktif karena transport SMTP belum dikonfigurasi.',
        emailLog,
      });
    } catch (err: any) {
      console.error('Send Email Notification Error:', err);
      res.status(500).json({ error: 'Gagal memproses notifikasi surat', message: err.message });
    }
  });

  // WhatsApp notification dispatch endpoint (server gateway via env or safe wa.me link fallback)
  app.post('/api/notifications/send-whatsapp', requireAuth, async (req, res) => {
    try {
      const rawPhone = String(req.body?.to || '').trim();
      const rawMessage = String(req.body?.message || '').trim();
      const contextType = String(req.body?.contextType || 'general').slice(0, 60);

      let digits = rawPhone.replace(/\D/g, '');
      if (digits.startsWith('620')) digits = `62${digits.slice(3)}`;
      else if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
      else if (digits.startsWith('8')) digits = `62${digits}`;

      if (digits.length < 9 || digits.length > 15 || !/^62\d+$/.test(digits)) {
        return res.status(400).json({
          error: 'Nomor WhatsApp tidak valid',
          message: 'Gunakan nomor WhatsApp Indonesia yang valid (contoh: 081234567890 atau +6281234567890).',
        });
      }

      if (!rawMessage) {
        return res.status(400).json({
          error: 'Pesan wajib diisi',
          message: 'Isi pesan WhatsApp tidak boleh kosong.',
        });
      }

      const safeMessage = rawMessage.slice(0, 1500);
      const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(safeMessage)}`;

      const gatewayUrlRaw = (process.env.WHATSAPP_API_URL || '').trim();
      const gatewayToken = (process.env.WHATSAPP_API_TOKEN || '').trim();
      const provider = (process.env.WHATSAPP_PROVIDER || 'generic').trim().toLowerCase();

      if (gatewayUrlRaw && gatewayToken) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(gatewayUrlRaw);
        } catch {
          return res.json({
            success: true,
            whatsappSent: false,
            mode: 'wa_link_fallback',
            waUrl,
            normalizedPhone: digits,
            message: 'URL gateway WhatsApp tidak valid; gunakan tautan WhatsApp manual.',
          });
        }

        const host = parsedUrl.hostname.toLowerCase();
        const isPrivateOrLocal =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '0.0.0.0' ||
          host.startsWith('10.') ||
          host.startsWith('192.168.') ||
          host.startsWith('169.254.') ||
          /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
          host.endsWith('.local') ||
          host.endsWith('.internal');

        if (parsedUrl.protocol !== 'https:' || isPrivateOrLocal) {
          return res.json({
            success: true,
            whatsappSent: false,
            mode: 'wa_link_fallback',
            waUrl,
            normalizedPhone: digits,
            message: 'Gateway WhatsApp harus berupa endpoint HTTPS publik.',
          });
        }

        try {
          let headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          let payload: Record<string, any>;

          if (provider === 'fonnte') {
            headers['Authorization'] = gatewayToken;
            payload = {
              target: digits,
              message: safeMessage,
            };
          } else if (provider === 'wablas') {
            headers['Authorization'] = gatewayToken;
            payload = {
              phone: digits,
              message: safeMessage,
            };
          } else {
            headers['Authorization'] = `Bearer ${gatewayToken}`;
            payload = {
              to: digits,
              message: safeMessage,
              contextType,
            };
          }

          const gatewayRes = await fetch(parsedUrl.toString(), {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000),
          });

          if (gatewayRes.ok) {
            return res.json({
              success: true,
              whatsappSent: true,
              mode: 'gateway',
              provider,
              waUrl,
              normalizedPhone: digits,
              message: 'Pesan WhatsApp berhasil dikirim melalui gateway.',
            });
          }

          console.warn('WhatsApp gateway returned non-OK status:', gatewayRes.status);
        } catch (gatewayErr: any) {
          console.warn('WhatsApp gateway dispatch warning:', gatewayErr?.message || gatewayErr);
        }
      }

      return res.json({
        success: true,
        whatsappSent: false,
        mode: 'wa_link_fallback',
        waUrl,
        normalizedPhone: digits,
        message: 'Tautan WhatsApp resmi siap digunakan untuk mengirim pesan.',
      });
    } catch (err: any) {
      console.error('Send WhatsApp Notification Error:', err);
      res.status(500).json({ error: 'Gagal memproses notifikasi WhatsApp', message: err.message });
    }
  });

  // In-App Map Routing Proxy (OSRM Road Routing + Indonesian Turn-by-Turn Steps)
  app.post('/api/maps/route', requireAuth, async (req, res) => {
    try {
      const originLat = Number(req.body?.originLat);
      const originLng = Number(req.body?.originLng);
      const destLat = Number(req.body?.destLat);
      const destLng = Number(req.body?.destLng);
      const modeRaw = String(req.body?.mode || 'driving').toLowerCase();
      const mode: 'driving' | 'cycling' | 'walking' =
        modeRaw === 'cycling' || modeRaw === 'walking' ? modeRaw : 'driving';

      const isValidLat = (v: number) => Number.isFinite(v) && v >= -90 && v <= 90;
      const isValidLng = (v: number) => Number.isFinite(v) && v >= -180 && v <= 180;

      if (!isValidLat(originLat) || !isValidLng(originLng) || !isValidLat(destLat) || !isValidLng(destLng)) {
        return res.status(400).json({ error: 'Koordinat asal atau tujuan tidak valid.' });
      }

      const haversineMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
        const R = 6371000;
        const toRad = (deg: number) => (deg * Math.PI) / 180;
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };

      const formatIndonesianStep = (step: any, idx: number, totalSteps: number) => {
        const type = String(step?.maneuver?.type || '');
        const modifier = String(step?.maneuver?.modifier || '');
        const roadName = String(step?.name || '').trim();
        const refName = String(step?.ref || '').trim();
        const roadLabel = roadName || (refName ? `Jalan ${refName}` : 'jalan tanpa nama');

        const modifierMap: Record<string, string> = {
          left: 'kiri',
          right: 'kanan',
          'sharp left': 'kiri tajam',
          'sharp right': 'kanan tajam',
          'slight left': 'serong kiri',
          'slight right': 'serong kanan',
          straight: 'lurus',
          uturn: 'putar balik',
        };
        const dir = modifierMap[modifier] || '';

        let instruction = `Lanjutkan melalui ${roadLabel}`;
        if (type === 'depart' || idx === 0) {
          instruction = roadName ? `Mulai perjalanan menuju ${roadLabel}` : 'Mulai perjalanan sesuai arah rute';
        } else if (type === 'arrive' || idx === totalSteps - 1) {
          instruction = 'Tiba di lokasi pimpinan tujuan';
        } else if (type === 'roundabout' || type === 'rotary') {
          const exitNum = step?.maneuver?.exit;
          instruction = exitNum
            ? `Masuk bundaran dan ambil keluar ke-${exitNum}${roadName ? ` menuju ${roadLabel}` : ''}`
            : `Masuk bundaran${roadName ? ` menuju ${roadLabel}` : ''}`;
        } else if (type === 'fork') {
          instruction = `Ambil cabang ${dir || 'jalur'}${roadName ? ` ke ${roadLabel}` : ''}`;
        } else if (type === 'merge') {
          instruction = `Gabung ke jalur ${dir ? `${dir} ` : ''}${roadLabel}`;
        } else if (type === 'on ramp' || type === 'off ramp') {
          instruction = `Masuk/keluar jalur penghubung ${dir ? `${dir} ` : ''}menuju ${roadLabel}`;
        } else if (type === 'end of road') {
          instruction = `Di ujung jalan, belok ${dir || 'mengikuti rute'}${roadName ? ` ke ${roadLabel}` : ''}`;
        } else if (modifier === 'uturn') {
          instruction = `Putar balik${roadName ? ` di ${roadLabel}` : ''}`;
        } else if (dir && modifier !== 'straight') {
          instruction = `Belok ${dir}${roadName ? ` ke ${roadLabel}` : ''}`;
        } else if (roadName) {
          instruction = `Lurus terus di ${roadLabel}`;
        }

        const locArr = Array.isArray(step?.maneuver?.location) ? step.maneuver.location : null;
        return {
          instruction,
          roadName: roadName || refName || '-',
          distanceMeters: Math.round(Number(step?.distance || 0)),
          durationSeconds: Math.round(Number(step?.duration || 0)),
          maneuverType: type || 'turn',
          modifier: modifier || 'straight',
          location: locArr && locArr.length >= 2 ? [Number(locArr[1]), Number(locArr[0])] : null,
        };
      };

      const osrmProfile = mode === 'cycling' ? 'bike' : mode === 'walking' ? 'foot' : 'driving';
      const osrmUrl = `https://router.project-osrm.org/route/v1/${osrmProfile}/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      try {
        const osrmRes = await fetch(osrmUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'CarubanCORE-IPNU-IPPNU-Cirebon/1.0' },
        });
        clearTimeout(timeoutId);

        if (osrmRes.ok) {
          const data: any = await osrmRes.json();
          const route = data?.routes?.[0];
          const coords = Array.isArray(route?.geometry?.coordinates)
            ? route.geometry.coordinates.map((c: [number, number]) => [Number(c[1]), Number(c[0])])
            : [];

          if (route && coords.length >= 2) {
            const rawSteps: any[] = [];
            if (Array.isArray(route.legs)) {
              route.legs.forEach((leg: any) => {
                if (Array.isArray(leg.steps)) rawSteps.push(...leg.steps);
              });
            }

            const distanceMeters = Math.round(Number(route.distance || 0));
            // OSRM public server sometimes routes bike/foot on car speeds; guard minimum realistic speed
            const rawDuration = Math.round(Number(route.duration || 0));
            const speedMetersPerSec = mode === 'walking' ? 1.35 : mode === 'cycling' ? 4.2 : 10.5;
            const estimatedMinDuration = Math.round(distanceMeters / speedMetersPerSec);
            const durationSeconds =
              mode === 'driving'
                ? Math.max(rawDuration, 60)
                : Math.max(rawDuration, estimatedMinDuration, 60);

            const steps = rawSteps.map((s, i) => formatIndonesianStep(s, i, rawSteps.length));

            return res.json({
              ok: true,
              fallback: false,
              mode,
              distanceMeters,
              durationSeconds,
              coordinates: coords,
              steps,
            });
          }
        }
      } catch (fetchErr) {
        clearTimeout(timeoutId);
        console.warn('OSRM routing unavailable, using direct distance fallback:', (fetchErr as Error)?.message);
      }

      // Direct line fallback so route display always works reliably
      const straightMeters = Math.round(haversineMeters(originLat, originLng, destLat, destLng));
      const fallbackSpeedMps = mode === 'walking' ? 1.3 : mode === 'cycling' ? 4.0 : 9.5;
      const fallbackDuration = Math.max(Math.round((straightMeters * 1.25) / fallbackSpeedMps), 60);

      return res.json({
        ok: true,
        fallback: true,
        mode,
        distanceMeters: straightMeters,
        durationSeconds: fallbackDuration,
        coordinates: [
          [originLat, originLng],
          [destLat, destLng],
        ],
        steps: [
          {
            instruction: 'Menuju titik lokasi pimpinan tujuan (jalur estimasi langsung)',
            roadName: 'Rute Langsung',
            distanceMeters: straightMeters,
            durationSeconds: fallbackDuration,
            maneuverType: 'depart',
            modifier: 'straight',
            location: [originLat, originLng],
          },
          {
            instruction: 'Tiba di lokasi pimpinan tujuan',
            roadName: '-',
            distanceMeters: 0,
            durationSeconds: 0,
            maneuverType: 'arrive',
            modifier: 'straight',
            location: [destLat, destLng],
          },
        ],
      });
    } catch (err: any) {
      console.error('Maps Route Error:', err);
      res.status(500).json({ error: err?.message || 'Gagal menghitung rute perjalanan' });
    }
  });

  // In-App Address Geocoding Proxy (Nominatim OpenStreetMap, biased to Kabupaten Cirebon)
  app.post('/api/maps/geocode', requireAuth, async (req, res) => {
    try {
      const rawAddressFull = String(req.body?.address || '').trim();
      const rawAddress = rawAddressFull.split(/[·|\n]/)[0].trim();
      const rawKecamatan = String(req.body?.kecamatan || '').trim();
      const rawNamaLembaga = String(req.body?.namaLembaga || '').trim();

      if (!rawAddress && !rawKecamatan && !rawNamaLembaga) {
        return res.status(400).json({ ok: false, error: 'Alamat, kecamatan, atau nama lembaga harus diisi.' });
      }

      // Extract parenthetical landmarks e.g. "(Depan MAN 1 Cirebon)" -> "MAN 1 Cirebon"
      const parenLandmarks: string[] = [];
      const parenMatches = rawAddress.matchAll(/\(([^)]+)\)/g);
      for (const m of parenMatches) {
        const cleanedLandmark = m[1]
          .replace(/\b(depan|samping|sebelah|dekat|belakang|seberang|komplek|area|timur|barat|utara|selatan|pojok|pertigaan|perempatan)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanedLandmark.length >= 4 && !/^\d+$/.test(cleanedLandmark)) {
          parenLandmarks.push(cleanedLandmark);
        }
      }

      // Extract village (Desa/Kelurahan) and kecamatan tokens without prefixes for OSM Indonesia
      const villageMatch = rawAddress.match(/\b(?:Desa|Ds\.?|Kelurahan|Kel\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$)/i);
      const extractedVillage = villageMatch ? villageMatch[1].replace(/\b(Kec|Kecamatan|Kab|Kabupaten)\b.*$/i, '').trim() : '';

      const kecMatch = rawAddress.match(/\b(?:Kecamatan|Kec\.?)\s+([A-Za-z0-9\s'-]+?)(?=,|$)/i);
      const cleanKec = (rawKecamatan || (kecMatch ? kecMatch[1] : ''))
        .replace(/\b(Kecamatan|Kec\.?)\b/gi, '')
        .trim();

      const stripAdministrativeNoise = (input: string) =>
        input
          .replace(/\([^)]*\)/g, ' ')
          .replace(/\bRT\.?\s*\d+\s*\/?\s*RW\.?\s*\d+\b/gi, ' ')
          .replace(/\bNo\.?\s*\d+[A-Za-z]?\b/gi, ' ')
          .replace(/\b\d{5}\b/g, ' ')
          .replace(/\b(Desa|Ds\.?|Kelurahan|Kel\.?|Dusun|Blok|Kecamatan|Kec\.?)\b/gi, ' ')
          .replace(/\bJln?\.?\b/gi, 'Jalan')
          .replace(/\bKab\.?\b/gi, 'Kabupaten')
          .replace(/\s*,\s*/g, ', ')
          .replace(/\s+/g, ' ')
          .replace(/^[,\s]+|[,\s]+$/g, '')
          .trim();

      const osmCleanAddress = stripAdministrativeNoise(rawAddress)
        .replace(/,\s*,+/g, ', ')
        .trim();

      const streetMatch = rawAddress.match(/\b(?:Jalan|Jln?\.?)\s+([^,(]+?)(?=\s*(?:\(|,|\bNo\.?\b|$))/i);
      const streetOnly = streetMatch ? `Jalan ${streetMatch[1].trim()}` : '';

      const candidates: Array<{ query: string; precision: 'address' | 'kecamatan' }> = [];
      const regionSuffix = cleanKec
        ? `${extractedVillage && !cleanKec.toLowerCase().includes(extractedVillage.toLowerCase()) ? `${extractedVillage}, ` : ''}${cleanKec}, Kabupaten Cirebon, Jawa Barat, Indonesia`
        : `${extractedVillage ? `${extractedVillage}, ` : ''}Kabupaten Cirebon, Jawa Barat, Indonesia`;

      // 1. Cleaned OSM-friendly full address (no Desa/Kec/No./Postal noise)
      if (osmCleanAddress) {
        candidates.push({
          query: /cirebon/i.test(osmCleanAddress)
            ? `${osmCleanAddress}, Jawa Barat, Indonesia`
            : `${osmCleanAddress}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
          precision: 'address',
        });
      }

      // 2. Street + Village + Kecamatan (without postal/RT/RW)
      if (streetOnly && (extractedVillage || cleanKec)) {
        candidates.push({
          query: `${streetOnly}, ${regionSuffix}`,
          precision: 'address',
        });
      }

      // 3. Landmark inside parentheses e.g. "MAN 1 Cirebon, Weru Kidul, Kabupaten Cirebon, Indonesia"
      for (const lm of parenLandmarks) {
        if (extractedVillage) {
          candidates.push({
            query: `${lm}, ${extractedVillage}, Kabupaten Cirebon, Indonesia`,
            precision: 'address',
          });
        }
        if (cleanKec) {
          candidates.push({
            query: `${lm}, ${cleanKec}, Kabupaten Cirebon, Indonesia`,
            precision: 'address',
          });
        }
        candidates.push({
          query: `${lm}, Kabupaten Cirebon, Indonesia`,
          precision: 'address',
        });
      }

      // 4. Specific institution name (only if it's an actual school/madrasah/building, NOT generic "Kabupaten Cirebon")
      if (rawNamaLembaga) {
        const cleanSchool = rawNamaLembaga
          .replace(/\b(PK|PR|PAC|PC|IPNU|IPPNU|PIMPINAN KOMISARIAT|PIMPINAN RANTING|PIMPINAN ANAK CABANG|PIMPINAN CABANG|KABUPATEN|KAB\.?|CIREBON)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanSchool.length >= 4 && (!cleanKec || cleanSchool.toLowerCase() !== cleanKec.toLowerCase())) {
          candidates.push({
            query: `${cleanSchool}${extractedVillage ? `, ${extractedVillage}` : ''}${cleanKec ? `, ${cleanKec}` : ''}, Kabupaten Cirebon, Indonesia`,
            precision: 'address',
          });
        }
      }

      // 5. Village level (Desa/Kelurahan without "Desa" prefix -> Nominatim finds village center cleanly)
      if (extractedVillage) {
        candidates.push({
          query: `${extractedVillage}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
          precision: 'address',
        });
      }

      // 6. Kecamatan fallback without "Kecamatan" prefix
      if (cleanKec) {
        candidates.push({
          query: `${cleanKec}, Kabupaten Cirebon, Jawa Barat, Indonesia`,
          precision: 'kecamatan',
        });
      }

      const seen = new Set<string>();
      const uniqueCandidates = candidates.filter((c) => {
        const key = c.query.toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      const expectsKabupatenCirebon =
        /kab\.?\s*cirebon|kabupaten\s*cirebon/i.test(rawAddress) || Boolean(cleanKec || extractedVillage);

      const isMatchingResult = (r: any): boolean => {
        const lat = Number(r?.lat);
        const lon = Number(r?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
        if (lat < -7.3 || lat > -6.2 || lon < 107.8 || lon > 109.2) return false;

        const disp = String(r?.display_name || '').toLowerCase();
        const villageLower = extractedVillage.toLowerCase();
        const kecLower = cleanKec.toLowerCase();

        // Guard against Kota Cirebon street collisions (e.g., "Jalan Pengayoman, Harjamukti, Kota Cirebon")
        if (expectsKabupatenCirebon && disp.includes('kota cirebon') && !disp.includes('kabupaten cirebon')) {
          const matchesVillage = villageLower && disp.includes(villageLower);
          const matchesKec = kecLower && disp.includes(kecLower);
          if (!matchesVillage && !matchesKec) {
            return false;
          }
        }
        return true;
      };

      for (const candidate of uniqueCandidates) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const params = new URLSearchParams({
            q: candidate.query,
            format: 'jsonv2',
            limit: '5',
            addressdetails: '1',
            countrycodes: 'id',
            viewbox: '108.25,-6.98,108.90,-6.48',
            bounded: '0',
          });
          const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'CarubanCORE-IPNU-IPPNU-Cirebon/1.0',
              'Accept-Language': 'id,en',
            },
          });
          clearTimeout(timer);

          if (!nomRes.ok) continue;
          const results: any = await nomRes.json();
          if (Array.isArray(results) && results.length > 0) {
            const validResults = results.filter(isMatchingResult);
            if (validResults.length === 0) continue;

            // Prefer result matching both village and/or kecamatan name explicitly
            const villageLower = extractedVillage.toLowerCase();
            const kecLower = cleanKec.toLowerCase();
            const preferred =
              validResults.find((r) => {
                const disp = String(r?.display_name || '').toLowerCase();
                return (villageLower && disp.includes(villageLower)) || (kecLower && disp.includes(kecLower));
              }) || validResults[0];

            const lat = Number(preferred?.lat);
            const lng = Number(preferred?.lon);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              return res.json({
                ok: true,
                lat,
                lng,
                displayName: String(preferred?.display_name || candidate.query),
                precision: candidate.precision,
                queryUsed: candidate.query,
              });
            }
          }
        } catch {
          clearTimeout(timer);
        }
      }

      return res.json({
        ok: false,
        error: 'Alamat spesifik tidak ditemukan pada layanan peta; gunakan pusat kecamatan atau pilih titik manual di peta.',
      });
    } catch (err: any) {
      console.error('Maps Geocode Error:', err);
      res.status(500).json({ ok: false, error: err?.message || 'Gagal mencari koordinat alamat.' });
    }
  });

  // In-App Reverse Geocoding Proxy (Nominatim OpenStreetMap)
  app.post('/api/maps/reverse', requireAuth, async (req, res) => {
    try {
      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(400).json({ ok: false, error: 'Koordinat lat dan lng harus valid.' });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const params = new URLSearchParams({
        lat: String(lat),
        lon: String(lng),
        format: 'jsonv2',
        zoom: '18',
        addressdetails: '1',
        countrycodes: 'id',
      });

      const revRes = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'CarubanCORE-IPNU-IPPNU-Cirebon/1.0',
          'Accept-Language': 'id,en',
        },
      });
      clearTimeout(timer);

      if (!revRes.ok) {
        return res.json({ ok: false, error: 'Gagal mengambil data alamat dari peta.' });
      }

      const data: any = await revRes.json();
      if (data?.display_name) {
        const addr = data.address || {};
        const road = addr.road || addr.pedestrian || addr.suburb || addr.village || '';
        const village = addr.village || addr.suburb || addr.hamlet || '';
        const kecamatan = addr.town || addr.city_district || addr.county || addr.municipality || '';
        const postcode = addr.postcode || '';

        const cleanedDisplay = [road, village ? `Desa ${village}` : '', kecamatan ? `Kec. ${kecamatan}` : '', 'Kabupaten Cirebon', postcode]
          .filter(Boolean)
          .join(', ');

        return res.json({
          ok: true,
          displayName: cleanedDisplay || data.display_name,
          addressDetails: addr,
        });
      }

      return res.json({ ok: false, error: 'Alamat tidak ditemukan pada titik koordinat tersebut.' });
    } catch (err: any) {
      console.error('Reverse Geocode Error:', err);
      res.status(500).json({ ok: false, error: err?.message || 'Gagal memproses reverse geocoding' });
    }
  });

  // Register modular library proxy routes (Google Drive public shelves + Archive.org PDF/OCR proxies)
  registerLibraryProxyRoutes(app);

  app.use('/api/*', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.originalUrl}` });
  });

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      console.error('API Error:', err);
      return res.status(500).json({ error: 'Internal Server Error', message: err.message });
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    let viteMiddleware: any = null;
    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
        return vite;
      })
      .catch((err) => {
        console.error('Vite dev middleware initialization error:', err);
        return null;
      });

    app.use(async (req, res, next) => {
      if (!viteMiddleware) {
        await viteReadyPromise;
      }
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      next();
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
