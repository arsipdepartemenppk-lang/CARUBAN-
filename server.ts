import 'dotenv/config';
import express from 'express';
import path from 'path';
import multer from 'multer';
import sqlite3 from 'sqlite3';
import { v4 as uuidv4 } from 'uuid';
import cors from 'cors';
import fs from 'fs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { calendar as googleCalendar, auth as googleAuth } from 'googleapis/build/src/apis/calendar/index.js';
import { v2 as cloudinary } from 'cloudinary';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { waf } from './src/server/waf';
import { createAuthMiddleware, PERMANENT_ADMIN_EMAILS } from './src/server/authMiddleware';
import { registerLibraryProxyRoutes } from './src/server/libraryProxyRoutes';
import { registerSkDriveParserRoutes } from './src/server/skDriveParser';
import { registerMarketplacePaymentRoutes } from './src/server/marketplacePaymentRoutes';
import { registerBiometricAuthRoutes } from './src/server/biometricAuthRoutes';
import { registerMarketplacePreviewRoutes } from './src/server/marketplacePreviewRoutes';
import {
  isCorsOriginAllowed,
  isDisallowedUploadMimeOrExtension,
  isStaticAssetOrSpecialPath,
  shouldForceAttachmentDisposition,
} from './src/server/securityPolicy';
import { fetchAndParseLinktreeProfile } from './src/utils/linktreeParser';
import {
  NOTIFICATION_PRIVILEGED_ROLES,
  encryptMemberWebhookPayload,
  isAllowedSubscriptionTopic,
  isValidTopicIdentifier,
  verifyWebhookSecretHeader,
} from './src/utils/webhookSecurity';
import { isFirebaseIamPermissionError } from './src/utils/firebaseServerErrors';
import {
  buildPublicVerificationSlug,
  parseFirestoreRestDocument,
} from './src/utils/publicVerificationPure';
import { injectShareMetaTags, resolveShareOrigin } from './src/utils/shareMetaTags';
import { computeTorRabTotal, normalizeAiTorDraft } from './src/utils/torTemplates';
import { ALLOWED_AGENDA_CATEGORIES, normalizeAiRundownPayload } from './src/utils/rundownAiUtils';
import {
  buildGeocodeCandidates,
  classifyNominatimResultPrecision,
  classifyPhotonPrecision,
  deduplicateGeoResults,
  extractGeocodeTokens,
  formatNominatimDisplayName,
  formatPhotonDisplayName,
  getDynamicCirebonViewbox,
  isExplicitNonCirebonQuery,
  isMatchingGeoCandidate,
  scoreGeoResult,
  type GeocodeCandidateQuery,
  type GeocodePlaceResult,
} from './src/utils/geocodeHelpers';
import {
  extractDeepSeekDeltaText,
  isAiQuotaOrBalanceError,
  normalizeChatHistoryForDeepSeek,
  resolveProviderOrder,
  resolveProviderPreference,
  sanitizeDeepSeekModel,
  shouldFallbackToBackupProvider,
  type AiProvider,
} from './src/utils/aiProviderFallback';

// Configure Cloudinary
const hasCloudinaryConfig = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);
if (hasCloudinaryConfig) {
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

// Ensure media & database directory exists (supports persistent disk via MEDIA_STORAGE_DIR)
const rawMediaStorageDir = (process.env.MEDIA_STORAGE_DIR || '').trim();
const hasPersistentMediaDir = Boolean(rawMediaStorageDir);
const mediaStorageDir = path.resolve(rawMediaStorageDir || '/tmp');
const uploadsDir = path.join(mediaStorageDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Initialize SQLite Database (media blobs, WAF stats & OAuth token fallback persistence)
const db = new sqlite3.Database(path.join(mediaStorageDir, 'database.sqlite'));
db.configure('busyTimeout', 5000);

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

  db.run(`
    CREATE TABLE IF NOT EXISTS google_oauth_tokens (
      uid TEXT PRIMARY KEY,
      tokens_json TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

const isGoogleCalendarConfigured = () =>
  Boolean(
    (process.env.GOOGLE_CLIENT_ID || '').trim() &&
    (process.env.GOOGLE_CLIENT_SECRET || '').trim() &&
    (process.env.APP_URL || '').trim()
  );

const createGoogleOAuthClient = (withRedirect = true) =>
  new googleAuth.OAuth2(
    (process.env.GOOGLE_CLIENT_ID || '').trim(),
    (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    withRedirect ? `${(process.env.APP_URL || '').trim().replace(/\/+$/, '')}/auth/google/callback` : undefined
  );

const escapeHtml = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const inferSmtpHostFromEmail = (email: string): string => {
  const lower = email.toLowerCase();
  if (lower.endsWith('@gmail.com') || lower.endsWith('@googlemail.com')) return 'smtp.gmail.com';
  if (lower.endsWith('@outlook.com') || lower.endsWith('@hotmail.com') || lower.endsWith('@live.com')) {
    return 'smtp.office365.com';
  }
  if (lower.endsWith('@yahoo.com') || lower.endsWith('@yahoo.co.id')) return 'smtp.mail.yahoo.com';
  return '';
};

const resolveSmtpConfig = () => {
  const user = (process.env.SMTP_USER || '').trim();
  const explicitHost = (process.env.SMTP_HOST || '').trim();
  const host = explicitHost || inferSmtpHostFromEmail(user);
  const rawPass = (process.env.SMTP_PASS || '').trim();
  // Gmail App Passwords are often copied with spaces (e.g. "abcd efgh ijkl mnop")
  const pass = host.toLowerCase() === 'smtp.gmail.com' ? rawPass.replace(/\s+/g, '') : rawPass;
  const secureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const portRaw = Number(process.env.SMTP_PORT || (secureEnv === 'true' ? 465 : 587));
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 587;
  const secure = secureEnv === 'true' || port === 465;
  const from = (process.env.SMTP_FROM || user || 'noreply@carubancore.org').trim();
  const replyTo = (process.env.SMTP_REPLY_TO || '').trim();
  const missingFields: string[] = [];
  if (!host) missingFields.push('SMTP_HOST');
  if (!user) missingFields.push('SMTP_USER');
  if (!pass) missingFields.push('SMTP_PASS');

  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    replyTo,
    missingFields,
    configured: missingFields.length === 0,
  };
};

const createSmtpTransporter = (smtp: ReturnType<typeof resolveSmtpConfig>) =>
  nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

const fetchPublicFirestoreDoc = async (
  collectionName: 'public_verifications' | 'workspaces',
  docId: string
): Promise<{ status: 'ok'; data: Record<string, any> } | { status: 'not_found' } | { status: 'unavailable' }> => {
  if (!docId || docId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(docId)) {
    return { status: 'not_found' };
  }
  const projectId = String(firebaseConfig?.projectId || '').trim();
  const apiKey = String(firebaseConfig?.apiKey || '').trim();
  const databaseId = String(firebaseConfig?.firestoreDatabaseId || '(default)').trim();
  if (!projectId || !apiKey) {
    return { status: 'unavailable' };
  }

  try {
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/${collectionName}/${encodeURIComponent(
      docId
    )}?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) {
      return { status: 'not_found' };
    }
    if (!response.ok) {
      return { status: 'unavailable' };
    }
    const json = await response.json();
    const parsed = parseFirestoreRestDocument(json);
    if (!parsed) {
      return { status: 'not_found' };
    }
    return { status: 'ok', data: parsed };
  } catch {
    return { status: 'unavailable' };
  }
};

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection in server:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception in server:', err);
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const portFlagIdx = process.argv.indexOf('--port');
  const cliPort = portFlagIdx !== -1 ? Number(process.argv[portFlagIdx + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;

  // 1. Web Application Firewall (WAF) & Anti-DDoS Mitigation Shield
  app.use(waf.middleware);

  // Baseline HTTP security headers (iframe-compatible: no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
    next();
  });

  app.use((req, res, next) => {
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return cors({
      origin: (origin, callback) => {
        if (isCorsOriginAllowed(origin, reqHost, process.env.APP_URL)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })(req, res, next);
  });
  app.use('/api/marketplace/payment/analyze-proof', express.json({ limit: '10mb' }));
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

  const persistWafStats = () => {
    const data = waf.getPersistenceData();
    Object.entries(data).forEach(([key, value]) => {
      db.run('INSERT OR REPLACE INTO security_stats (key, value) VALUES (?, ?)', [key, value]);
    });
  };

  setInterval(persistWafStats, 5 * 60 * 1000);

  // --- Web Application Firewall (WAF) Management & Audit API (Admin-only) ---
  app.get('/api/security/waf-stats', requireAdmin, (_req, res) => {
    res.json(waf.getStats());
  });

  app.post('/api/security/toggle-shield', requireAdmin, (req, res) => {
    const { mode } = req.body || {};
    if (mode && ['normal', 'high_alert', 'under_attack'].includes(mode)) {
      waf.setDefenseMode(mode);
      return res.json({ success: true, mode: waf.defenseMode, stats: waf.getStats() });
    }
    res.status(400).json({ error: 'Mode tidak valid. Pilihan: normal, high_alert, under_attack' });
  });

  app.post('/api/security/ban-ip', requireAdmin, (req, res) => {
    const rawIp = String(req.body?.ip || '').trim();
    const rawReason = String(req.body?.reason || 'Pemblokiran manual oleh administrator')
      .replace(/[\r\n\t<>]/g, ' ')
      .trim()
      .slice(0, 180);
    const durationMinutes = Math.min(1440, Math.max(1, Math.round(Number(req.body?.durationMinutes) || 60)));

    const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(rawIp) &&
      rawIp.split('.').every((octet) => Number(octet) >= 0 && Number(octet) <= 255);
    const isIpv6 = /^[0-9a-fA-F:]{2,45}$/.test(rawIp) && rawIp.includes(':');
    if (!isIpv4 && !isIpv6) {
      return res.status(400).json({ error: 'Format alamat IP tidak valid (contoh: 203.0.113.10).' });
    }
    if (rawIp === '127.0.0.1' || rawIp === '::1') {
      return res.status(400).json({ error: 'Alamat IP loopback server tidak dapat diblokir.' });
    }

    waf.banIp(rawIp, rawReason || 'Pemblokiran manual oleh administrator', durationMinutes * 60 * 1000);
    waf.recordAttack(
      rawIp,
      '/admin/manual-ban',
      'ADMIN',
      `MANUAL_BAN: ${rawReason || 'Pemblokiran manual oleh administrator'}`,
      'Admin Security Panel',
      'MEDIUM'
    );
    persistWafStats();
    return res.json({ success: true, ip: rawIp, durationMinutes, stats: waf.getStats() });
  });

  app.post('/api/security/unban-ip', requireAdmin, (req, res) => {
    const { ip } = req.body || {};
    if (!ip || typeof ip !== 'string') return res.status(400).json({ error: 'Missing IP' });
    const success = waf.unbanIp(ip.trim());
    res.json({ success, ip: ip.trim(), stats: waf.getStats() });
  });

  app.post('/api/security/reset-stats', requireAdmin, (_req, res) => {
    waf.resetCounters();
    persistWafStats();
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
      res.status(500).json({ error: 'Gagal melakukan deep audit keamanan.' });
    }
  });

  // --- Admin External Integrations & Storage Diagnostics ---
  app.get('/api/system/integrations-status', requireAdmin, (_req, res) => {
    const smtp = resolveSmtpConfig();
    const geminiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
    const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
    const whatsappGatewayConfigured = Boolean(
      (process.env.WHATSAPP_API_URL || '').trim() &&
      (process.env.WHATSAPP_API_TOKEN || '').trim()
    );
    const whatsappProvider = (process.env.WHATSAPP_PROVIDER || 'generic').trim().toLowerCase();

    res.json({
      geminiConfigured,
      smtpConfigured: smtp.configured,
      smtpHost: smtp.host || null,
      smtpPort: smtp.port,
      smtpSecure: smtp.secure,
      smtpFrom: smtp.configured ? smtp.from : null,
      smtpMissingFields: smtp.missingFields,
      emailProvider: smtp.configured ? 'smtp' : 'none',
      whatsappGatewayConfigured,
      whatsappProvider,
      cloudinaryConfigured: hasCloudinaryConfig,
      googleCalendarOAuthConfigured: isGoogleCalendarConfigured(),
      googleMapsKeyConfigured: Boolean((process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()),
      mediaStorageMode: hasCloudinaryConfig
        ? 'cloudinary'
        : hasPersistentMediaDir
          ? 'persistent_disk'
          : 'ephemeral_tmp',
      publicVerifyRestReady: Boolean(firebaseConfig?.projectId && firebaseConfig?.apiKey),
    });
  });

  app.post('/api/system/smtp-verify', requireAdmin, async (_req, res) => {
    const smtp = resolveSmtpConfig();
    if (!smtp.configured) {
      return res.status(400).json({
        ok: false,
        verified: false,
        host: smtp.host || null,
        port: smtp.port,
        secure: smtp.secure,
        from: smtp.from,
        missingFields: smtp.missingFields,
        message: `Konfigurasi SMTP belum lengkap. Variabel server yang masih kosong: ${smtp.missingFields.join(', ')}.`,
      });
    }
    try {
      const transporter = createSmtpTransporter(smtp);
      await transporter.verify();
      return res.json({
        ok: true,
        verified: true,
        provider: 'smtp',
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        from: smtp.from,
        missingFields: [],
        message: `Koneksi SMTP terverifikasi ke ${smtp.host}:${smtp.port}.`,
      });
    } catch (smtpErr: any) {
      return res.status(502).json({
        ok: false,
        verified: false,
        provider: 'smtp',
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        from: smtp.from,
        missingFields: [],
        message: `Verifikasi SMTP gagal: ${smtpErr?.message || 'Tidak dapat terhubung ke server SMTP.'}`,
      });
    }
  });

  app.post('/api/system/smtp-test', requireAdmin, async (req, res) => {
    const cleanEmail = String(req.body?.toEmail || '').trim().slice(0, 200);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ ok: false, emailSent: false, error: 'Alamat email tujuan tidak valid.' });
    }
    const smtp = resolveSmtpConfig();
    if (!smtp.configured) {
      return res.status(400).json({
        ok: false,
        emailSent: false,
        missingFields: smtp.missingFields,
        error: `Konfigurasi SMTP belum lengkap. Atur variabel server: ${smtp.missingFields.join(', ')}.`,
      });
    }
    try {
      const transporter = createSmtpTransporter(smtp);
      const sentAt = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
      const info = await transporter.sendMail({
        from: smtp.from,
        ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
        to: cleanEmail,
        subject: '[Uji Coba] Konfigurasi Email SMTP Caruban Core',
        text: `Assalamu'alaikum Wr. Wb.,\n\nIni adalah email uji coba dari Caruban Core untuk memastikan konfigurasi SMTP server (${smtp.host}:${smtp.port}) berjalan normal.\nWaktu kirim: ${sentAt} WIB.`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
            <h2 style="margin:0 0 10px;color:#059669;">Uji Coba SMTP Berhasil</h2>
            <p style="margin:0 0 12px;font-size:14px;">Assalamu'alaikum Wr. Wb., konfigurasi email SMTP pada server <strong>Caruban Core</strong> aktif dan siap mengirim notifikasi resmi.</p>
            <p style="margin:0;font-size:12px;color:#475569;">Host: ${escapeHtml(smtp.host)}:${smtp.port} · Waktu: ${escapeHtml(sentAt)} WIB</p>
          </div>
        `,
      });
      return res.json({
        ok: true,
        emailSent: true,
        provider: 'smtp',
        to: cleanEmail,
        from: smtp.from,
        messageId: info.messageId,
        message: `Email uji coba berhasil dikirim ke ${cleanEmail}.`,
      });
    } catch (smtpErr: any) {
      return res.status(502).json({
        ok: false,
        emailSent: false,
        error: `Gagal mengirim email uji coba: ${smtpErr?.message || 'Koneksi SMTP ditolak.'}`,
      });
    }
  });

  // --- Public Letter QR Verification Endpoint (REST single-doc primary + Admin SDK fallback) ---
  app.get('/api/surat/verify/:id', async (req, res) => {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!rawId || rawId.length > 160) {
        return res.status(400).json({ valid: false, error: 'Identifier surat tidak valid.' });
      }

      const decodedNomor = decodeURIComponent(rawId);
      const slug = buildPublicVerificationSlug(decodedNomor);
      const slashNomor = decodedNomor.replace(/-/g, '/');
      const candidates = Array.from(new Set([decodedNomor, slashNomor]));

      const formatVerificationResponse = (data: Record<string, any>, fallbackNomor: string, defaultJenis = 'Surat Resmi') => ({
        valid: true,
        source: String(data.source || 'public_verifications'),
        jenisSurat: String(data.jenisSurat || defaultJenis),
        nomorSurat: String(data.nomorSurat || fallbackNomor),
        perihal: String(data.perihal || data.title || '-'),
        tujuan: String(data.tujuan || data.tujuanSurat || data.asalSurat || data.location || '-'),
        tanggal: data.tanggal || data.tanggalKirim || data.tanggalSurat || data.tanggalTerima || data.date || data.createdAt || null,
        status: String(data.status || 'Tercatat'),
        penandatangan: String(data.penandatangan || data.organizer || 'PC IPNU-IPPNU Kabupaten Cirebon'),
      });

      // 1. Firestore REST single-doc lookup on /public_verifications/{slug} (works without GCP IAM!)
      const restResult = slug
        ? await fetchPublicFirestoreDoc('public_verifications', slug)
        : { status: 'not_found' as const };

      if (restResult.status === 'ok') {
        return res.json(formatVerificationResponse(restResult.data, slashNomor));
      }

      // 2. Firebase Admin SDK lookup fallback (handles legacy letters not yet mirrored)
      const dbInstance = firestore;
      let adminAvailable = false;
      if (dbInstance) {
        try {
          if (slug) {
            const publicSnap = await dbInstance.collection('public_verifications').doc(slug).get();
            adminAvailable = true;
            if (publicSnap.exists) {
              return res.json(formatVerificationResponse(publicSnap.data() || {}, slashNomor));
            }
          }

          const collections: Array<{ colName: 'suratKeluar' | 'suratMasuk' | 'agendas'; jenisSurat: string }> = [
            { colName: 'suratKeluar', jenisSurat: 'Surat Keluar' },
            { colName: 'suratMasuk', jenisSurat: 'Surat Masuk' },
            { colName: 'agendas', jenisSurat: 'Surat / Agenda' },
          ];

          for (const { colName, jenisSurat } of collections) {
            for (const nomor of candidates) {
              const snap = await dbInstance.collection(colName).where('nomorSurat', '==', nomor).limit(1).get();
              adminAvailable = true;
              if (!snap.empty) {
                const data = snap.docs[0].data() || {};
                return res.json({
                  ...formatVerificationResponse(data, nomor, jenisSurat),
                  source: colName,
                });
              }
            }
          }
        } catch (adminErr) {
          if (!isFirebaseIamPermissionError(adminErr)) {
            console.warn('Admin letter verify lookup notice:', (adminErr as Error)?.message || adminErr);
          }
        }
      }

      if (restResult.status === 'not_found' || adminAvailable) {
        return res.status(404).json({ valid: false });
      }

      return res.status(503).json({
        valid: false,
        unavailable: true,
        error: 'Layanan verifikasi publik sementara tidak dapat menjangkau database.',
      });
    } catch (error: any) {
      console.warn('Letter verification lookup notice:', error?.message || error);
      return res.status(503).json({
        valid: false,
        unavailable: true,
        error: 'Layanan verifikasi publik sementara tidak dapat menjangkau database.',
      });
    }
  });

  // --- Public SK Kepengurusan Workspace QR Verification Endpoint ---
  app.get('/api/workspace/verify', async (req, res) => {
    try {
      const workspaceId = String(req.query.workspace || req.query.ws || '').trim();
      if (!workspaceId || workspaceId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(workspaceId)) {
        return res.status(400).json({ valid: false, error: 'ID ruang kerja tidak valid.' });
      }

      const dbInstance = firestore;
      let workspaceData: Record<string, any> | null = null;
      let workspaceFoundId = workspaceId;
      let adminVerifiedNotFound = false;

      if (dbInstance) {
        try {
          const snap = await dbInstance.collection('workspaces').doc(workspaceId).get();
          if (snap.exists) {
            workspaceData = snap.data() || {};
            workspaceFoundId = snap.id;
          } else {
            adminVerifiedNotFound = true;
          }
        } catch (adminErr) {
          if (!isFirebaseIamPermissionError(adminErr)) {
            console.warn('Admin workspace verify lookup notice:', (adminErr as Error)?.message || adminErr);
          }
        }
      }

      // REST single-doc fallback on /workspaces/{workspaceId} (allows unauthenticated get in firestore.rules)
      if (!workspaceData && !adminVerifiedNotFound) {
        const restResult = await fetchPublicFirestoreDoc('workspaces', workspaceId);
        if (restResult.status === 'ok') {
          workspaceData = restResult.data;
          workspaceFoundId = String(restResult.data.id || workspaceId);
        } else if (restResult.status === 'not_found') {
          return res.status(404).json({ valid: false });
        } else {
          return res.status(503).json({
            valid: false,
            unavailable: true,
            error: 'Layanan verifikasi SK sementara tidak dapat menjangkau database.',
          });
        }
      }

      if (!workspaceData) {
        return res.status(404).json({ valid: false });
      }

      const sanitizedHistory = Array.isArray(workspaceData.sk_history)
        ? workspaceData.sk_history.slice(0, 20).map((item: any) => ({
            sk_version: Number(item?.sk_version || 1),
            nomor_sk: String(item?.nomor_sk || ''),
            tgl_mulai_sk: String(item?.tgl_mulai_sk || ''),
            tgl_berakhir_sk: String(item?.tgl_berakhir_sk || ''),
            updated_at: String(item?.updated_at || ''),
          }))
        : [];

      let skSusunanRingkas: Array<{ unit_bidang: string; jabatan: string; nama: string }> =
        Array.isArray(workspaceData.sk_susunan_ringkas)
          ? workspaceData.sk_susunan_ringkas
              .filter((r: any) => r && r.nama && r.jabatan)
              .slice(0, 250)
              .map((r: any) => ({
                unit_bidang: String(r.unit_bidang || 'Pengurus Harian'),
                jabatan: String(r.jabatan),
                nama: String(r.nama),
              }))
          : [];

      if (skSusunanRingkas.length === 0 && dbInstance) {
        try {
          const memSnap = await dbInstance
            .collection('workspace_members')
            .where('workspace_id', '==', workspaceFoundId)
            .limit(250)
            .get();
          skSusunanRingkas = memSnap.docs
            .map((d: any) => d.data() || {})
            .filter((m: any) => m.is_active !== false && m.nama && m.jabatan)
            .map((m: any) => ({
              unit_bidang: String(m.unit_bidang || 'Pengurus Harian'),
              jabatan: String(m.jabatan),
              nama: String(m.nama),
            }));
        } catch (memErr) {
          if (!isFirebaseIamPermissionError(memErr)) {
            console.warn('Workspace verify members fallback notice:', memErr);
          }
        }
      }

      return res.json({
        valid: true,
        workspace: {
          id: workspaceFoundId,
          banom: workspaceData.banom || 'IPNU',
          tingkatan: workspaceData.tingkatan || 'PK',
          nama_lembaga: workspaceData.nama_lembaga || '-',
          zona_koorzon: workspaceData.zona_koorzon || '',
          nomor_sk: workspaceData.nomor_sk || '-',
          tgl_mulai_sk: workspaceData.tgl_mulai_sk || '',
          tgl_berakhir_sk: workspaceData.tgl_berakhir_sk || '',
          status_sk: workspaceData.status_sk || 'pending',
          sk_version: Number(workspaceData.sk_version || 1),
          sk_history: sanitizedHistory,
          sk_file_url: String(workspaceData.sk_file_url || ''),
          sk_file_name: String(workspaceData.sk_file_name || ''),
          sk_susunan_ringkas: skSusunanRingkas,
          koordinat_gps: {
            alamat: workspaceData.koordinat_gps?.alamat || '',
          },
          approved_by_name: workspaceData.approved_by_name || '',
          approved_at: workspaceData.approved_at || '',
        },
      });
    } catch (error: any) {
      console.warn('Workspace SK verification lookup notice:', error?.message || error);
      return res.status(503).json({
        valid: false,
        unavailable: true,
        error: 'Layanan verifikasi SK sementara tidak dapat menjangkau database.',
      });
    }
  });

  // --- Google Calendar OAuth Routes ---
  const saveGoogleTokens = async (uid: string, tokens: Record<string, any>) => {
    await new Promise<void>((resolve, reject) => {
      db.run(
        'INSERT OR REPLACE INTO google_oauth_tokens (uid, tokens_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        [uid, JSON.stringify(tokens)],
        (err) => (err ? reject(err) : resolve())
      );
    });

    if (firestore) {
      try {
        await firestore.collection('users').doc(uid).set({ googleCalendarTokens: tokens }, { merge: true });
      } catch (fsErr) {
        if (!isFirebaseIamPermissionError(fsErr)) {
          console.warn('Could not persist calendar tokens to Firestore:', fsErr);
        }
      }
    }
  };

  const loadGoogleTokens = async (uid: string): Promise<Record<string, any> | null> => {
    if (firestore) {
      try {
        const userDoc = await firestore.collection('users').doc(uid).get();
        const tokens = userDoc.data()?.googleCalendarTokens;
        if (tokens) return tokens;
      } catch (fsErr) {
        if (!isFirebaseIamPermissionError(fsErr)) {
          console.warn('Firestore calendar token lookup notice:', fsErr);
        }
      }
    }

    return await new Promise<Record<string, any> | null>((resolve) => {
      db.get('SELECT tokens_json FROM google_oauth_tokens WHERE uid = ?', [uid], (err, row: any) => {
        if (err || !row?.tokens_json) return resolve(null);
        try {
          resolve(JSON.parse(row.tokens_json));
        } catch {
          resolve(null);
        }
      });
    });
  };

  const googleOAuthStates = new Map<string, { uid: string; expiresAt: number }>();
  const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
  const OAUTH_STATE_COOKIE = 'caruban_gcal_state';

  const readCookieValue = (cookieHeader: string | undefined, name: string): string => {
    if (!cookieHeader) return '';
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      if (key === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return '';
  };

  const pruneExpiredOAuthStates = () => {
    const now = Date.now();
    for (const [k, v] of googleOAuthStates.entries()) {
      if (v.expiresAt <= now) googleOAuthStates.delete(k);
    }
    if (googleOAuthStates.size > 500) {
      const oldestKey = googleOAuthStates.keys().next().value;
      if (oldestKey) googleOAuthStates.delete(oldestKey);
    }
  };

  const userRateLimitBuckets = new Map<string, number[]>();
  const checkUserRateLimit = (key: string, maxRequests: number, windowMs: number): boolean => {
    const now = Date.now();
    const recent = (userRateLimitBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      userRateLimitBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    userRateLimitBuckets.set(key, recent);
    if (userRateLimitBuckets.size > 1000) {
      const oldestKey = userRateLimitBuckets.keys().next().value;
      if (oldestKey) userRateLimitBuckets.delete(oldestKey);
    }
    return true;
  };

  const isCallerAuthorizedForDispatch = async (caller: { uid?: string; email?: string | null; role?: string } | undefined): Promise<boolean> => {
    if (!caller?.uid) return false;
    const emailLower = (caller.email || '').trim().toLowerCase();
    if (emailLower && PERMANENT_ADMIN_EMAILS.has(emailLower)) return true;
    if (caller.role && NOTIFICATION_PRIVILEGED_ROLES.has(caller.role)) return true;
    const dbInstance = firestore;
    if (!dbInstance) return false;
    try {
      const callerDoc = await dbInstance.collection('users').doc(caller.uid).get();
      const callerData = callerDoc.exists ? callerDoc.data() : null;
      const callerRole = typeof callerData?.role === 'string' ? callerData.role : '';
      if (NOTIFICATION_PRIVILEGED_ROLES.has(callerRole) || callerData?.isPcSekretaris === true) {
        return true;
      }
      const wsMemSnap = await dbInstance
        .collection('workspace_members')
        .where('uid', '==', caller.uid)
        .where('is_active', '==', true)
        .limit(1)
        .get();
      return !wsMemSnap.empty;
    } catch (authLookupErr: any) {
      console.warn('Dispatch role lookup notice:', authLookupErr?.message || authLookupErr);
      return false;
    }
  };

  app.get('/api/auth/google/url', requireAuth, (req, res) => {
    const uid = req.authUser?.uid;
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });

    const requestedUid = String(req.query.uid || '').trim();
    if (requestedUid && requestedUid !== uid) {
      return res.status(403).json({ error: 'UID tidak sesuai dengan sesi aktif.' });
    }

    if (!isGoogleCalendarConfigured()) {
      return res.status(503).json({
        error: 'GOOGLE_CALENDAR_UNCONFIGURED',
        message: 'Integrasi Google Calendar belum dikonfigurasi (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan APP_URL diperlukan).',
      });
    }

    pruneExpiredOAuthStates();
    const stateNonce = crypto.randomBytes(32).toString('hex');
    googleOAuthStates.set(stateNonce, {
      uid,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
    });
    res.setHeader(
      'Set-Cookie',
      `${OAUTH_STATE_COOKIE}=${encodeURIComponent(stateNonce)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/auth/google/callback; Max-Age=600`
    );

    const oauth2Client = createGoogleOAuthClient(true);
    const scopes = ['https://www.googleapis.com/auth/calendar.events'];
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      prompt: 'consent',
      state: stateNonce,
    });

    res.json({ url });
  });

  app.get('/auth/google/callback', async (req, res) => {
    const { code, state } = req.query;
    if (
      !code ||
      !state ||
      typeof code !== 'string' ||
      typeof state !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(state)
    ) {
      return res.status(400).send('Missing or invalid OAuth parameters');
    }

    const stateEntry = googleOAuthStates.get(state);
    googleOAuthStates.delete(state); // Single-use CSRF state
    const cookieNonce = readCookieValue(req.headers.cookie, OAUTH_STATE_COOKIE);
    res.setHeader(
      'Set-Cookie',
      `${OAUTH_STATE_COOKIE}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/auth/google/callback; Max-Age=0`
    );

    if (!stateEntry || stateEntry.expiresAt < Date.now()) {
      return res.status(403).send('Sesi OAuth sudah kedaluwarsa atau tidak valid.');
    }

    const stateBuf = Buffer.from(state, 'utf8');
    const cookieBuf = Buffer.from(cookieNonce, 'utf8');
    if (
      !cookieNonce ||
      stateBuf.length !== cookieBuf.length ||
      !crypto.timingSafeEqual(stateBuf, cookieBuf)
    ) {
      return res.status(403).send('Validasi keamanan OAuth (CSRF state) gagal.');
    }

    if (!isGoogleCalendarConfigured()) {
      return res.status(503).send('Google Calendar OAuth belum dikonfigurasi di server.');
    }

    try {
      const oauth2Client = createGoogleOAuthClient(true);
      const { tokens } = await oauth2Client.getToken(code);
      await saveGoogleTokens(stateEntry.uid, tokens as Record<string, any>);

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

    if (!(process.env.GOOGLE_CLIENT_ID || '').trim() || !(process.env.GOOGLE_CLIENT_SECRET || '').trim()) {
      return res.status(503).json({
        error: 'GOOGLE_CALENDAR_UNCONFIGURED',
        message: 'Integrasi Google Calendar belum dikonfigurasi di server.',
      });
    }

    try {
      const tokens = await loadGoogleTokens(uid);
      if (!tokens) {
        return res.status(401).json({ error: 'Akun Google Calendar belum dihubungkan oleh pengguna ini.' });
      }

      const auth = createGoogleOAuthClient(false);
      auth.on('tokens', async (newTokens) => {
        const updatedTokens = { ...tokens, ...newTokens };
        await saveGoogleTokens(uid, updatedTokens);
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

      const caller = req.authUser;
      if (!caller?.uid) {
        return res.status(401).json({ error: 'Sesi otentikasi tidak valid.' });
      }

      const emailLower = (caller.email || '').trim().toLowerCase();
      let isAuthorizedBroadcaster =
        (emailLower && PERMANENT_ADMIN_EMAILS.has(emailLower)) ||
        (caller.role ? NOTIFICATION_PRIVILEGED_ROLES.has(caller.role) : false);

      if (!isAuthorizedBroadcaster) {
        try {
          const callerDoc = await dbInstance.collection('users').doc(caller.uid).get();
          const callerData = callerDoc.exists ? callerDoc.data() : null;
          const callerRole = typeof callerData?.role === 'string' ? callerData.role : '';
          if (
            NOTIFICATION_PRIVILEGED_ROLES.has(callerRole) ||
            callerData?.isPcSekretaris === true
          ) {
            isAuthorizedBroadcaster = true;
          } else {
            const wsMemSnap = await dbInstance
              .collection('workspace_members')
              .where('uid', '==', caller.uid)
              .where('is_active', '==', true)
              .limit(1)
              .get();
            if (!wsMemSnap.empty) {
              isAuthorizedBroadcaster = true;
            }
          }
        } catch (authLookupErr: any) {
          console.warn('Notification role lookup notice:', authLookupErr?.message || authLookupErr);
        }
      }

      if (!isAuthorizedBroadcaster) {
        return res.status(403).json({
          error: 'Akses ditolak: Hanya pengurus berwenang yang dapat mengirim siaran notifikasi.',
        });
      }

      if (!topic && (!Array.isArray(uids) || uids.length === 0)) {
        return res.status(400).json({ error: 'Target topic atau daftar uids wajib diisi.' });
      }

      const safeTitle = String(title || '').slice(0, 160);
      const safeBody = String(body || '').slice(0, 500);
      const safeUrl = typeof url === 'string' && url.startsWith('/') ? url : '/';

      const message: any = {
        notification: { title: safeTitle, body: safeBody },
        data: { url: safeUrl },
      };

      if (topic) {
        const cleanTopic = String(topic).trim();
        if (!isValidTopicIdentifier(cleanTopic)) {
          return res.status(400).json({ error: 'Format nama topic notifikasi tidak valid.' });
        }
        message.topic = cleanTopic;
      } else if (uids && Array.isArray(uids)) {
        const tokens: string[] = [];
        try {
          for (const uid of uids.slice(0, 100)) {
            const userDoc = await dbInstance.collection('users').doc(String(uid)).get();
            const token = userDoc.data()?.fcmToken;
            if (token) tokens.push(token);
          }
        } catch (lookupErr) {
          if (isFirebaseIamPermissionError(lookupErr)) {
            console.warn('Firestore Admin lookup unavailable on current IAM tier; using in-app Firestore notification fallback.');
            return res.status(200).json({
              success: true,
              sent: 0,
              mode: 'in_app_firestore',
              message: 'Notifikasi in-app aktif via Firestore; push FCM server memerlukan izin IAM Cloud Messaging.',
            });
          }
          throw lookupErr;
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
      if (isFirebaseIamPermissionError(error)) {
        console.warn('FCM push unavailable on current IAM tier; using in-app Firestore notification fallback.');
        return res.status(200).json({
          success: true,
          sent: 0,
          mode: 'in_app_firestore',
          message: 'Notifikasi in-app aktif via Firestore; push FCM server memerlukan izin IAM Cloud Messaging.',
        });
      }
      console.error('Error sending notification:', error);
      res.status(500).json({ error: 'Failed to send notification' });
    }
  });

  app.post('/api/notifications/subscribe', requireAuth, async (req, res) => {
    const { token, topic } = req.body || {};
    const cleanToken = String(token || '').trim();
    const cleanTopic = String(topic || '').trim();
    if (!cleanToken || !cleanTopic) {
      return res.status(400).json({ error: 'Token dan topic wajib diisi' });
    }
    if (cleanToken.length < 10 || cleanToken.length > 4096) {
      return res.status(400).json({ error: 'Format token FCM tidak valid' });
    }
    if (!isAllowedSubscriptionTopic(cleanTopic, req.authUser?.uid)) {
      return res.status(403).json({ error: 'Topic langganan notifikasi tidak diizinkan' });
    }
    try {
      const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
      await messaging.subscribeToTopic(cleanToken, cleanTopic);
      res.json({ success: true });
    } catch (error) {
      if (isFirebaseIamPermissionError(error)) {
        console.warn('FCM topic subscription unavailable on current IAM tier; using in-app Firestore notification fallback.');
        return res.status(200).json({
          success: true,
          subscribed: false,
          mode: 'in_app_firestore',
        });
      }
      console.error('Subscription error:', error);
      res.status(500).json({ error: 'Failed to subscribe to topic' });
    }
  });

  const sentVisitasiReminderKeys = new Set<string>();
  const getWibDateIso = (date: Date = new Date()): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);

  app.get('/api/notifications/reminders', requireAuth, async (req, res) => {
    try {
      const callerUid = req.authUser?.uid || 'anon';
      const authorized = await isCallerAuthorizedForDispatch(req.authUser);
      if (!authorized) {
        return res.status(403).json({
          error: 'Akses ditolak: Hanya pengurus berwenang yang dapat memicu pengingat visitasi.',
        });
      }
      if (!checkUserRateLimit(`reminders:${callerUid}`, 5, 10 * 60 * 1000)) {
        return res.status(429).json({
          error: 'Terlalu banyak permintaan pengingat dalam waktu singkat. Coba lagi nanti.',
        });
      }

      const dbInstance = firestore;
      if (!dbInstance) throw new Error('Firestore not initialized');

      const now = new Date();
      const todayWib = getWibDateIso(now);
      const tomorrowWib = getWibDateIso(new Date(now.getTime() + 24 * 60 * 60 * 1000));

      // Prune stale in-memory dedup entries from previous days
      for (const existingKey of Array.from(sentVisitasiReminderKeys)) {
        if (!existingKey.startsWith(`${todayWib}:`)) {
          sentVisitasiReminderKeys.delete(existingKey);
        }
      }

      const visitasis = await dbInstance
        .collection('visitasis')
        .where('tanggalVisitasi', '>=', todayWib)
        .where('tanggalVisitasi', '<=', tomorrowWib)
        .get();

      let sentCount = 0;
      let skippedDuplicates = 0;
      for (const docSnap of visitasis.docs) {
        const data = docSnap.data();
        if (data.status !== 'Terjadwal') continue;

        const dedupKey = `${todayWib}:${docSnap.id}`;
        if (
          sentVisitasiReminderKeys.has(dedupKey) ||
          data.lastReminderSentDate === todayWib
        ) {
          skippedDuplicates++;
          continue;
        }

        const messaging = (await import('firebase-admin/messaging')).getMessaging(firebaseApp);
        await messaging.send({
          notification: {
            title: 'Pengingat Visitasi Besok',
            body: `Jadwal visitasi ke ${String(data.targetLembaga || 'lembaga').slice(0, 120)} pukul ${String(data.waktu || '09:00').slice(0, 20)} WIB.`,
          },
          topic: 'management',
          data: { url: '/visitasi' },
        });
        sentVisitasiReminderKeys.add(dedupKey);
        await docSnap.ref.update({ lastReminderSentDate: todayWib }).catch(() => {});
        sentCount++;
      }

      res.json({ success: true, remindersSent: sentCount, skippedDuplicates });
    } catch (error: any) {
      if (isFirebaseIamPermissionError(error)) {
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
  app.use(
    '/uploads',
    (req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      if (shouldForceAttachmentDisposition(undefined, req.path)) {
        res.setHeader('Content-Disposition', 'attachment');
      }
      next();
    },
    express.static(uploadsDir)
  );

  // --- Security: Multer Configuration with Disk Storage ---
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
      const safeOriginal = (file.originalname || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_');
      const sanitizedFilename = `${Date.now()}_${uuidv4().slice(0, 8)}_${safeOriginal}`;
      cb(null, sanitizedFilename);
    },
  });

  const IMAGE_MIME_BY_EXT: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.bmp': 'image/bmp',
  };

  const upload = multer({
    storage,
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB limit
    },
    fileFilter: (_req, file, cb) => {
      const allowedTypes = [
        'image/jpeg',
        'image/jpg',
        'image/pjpeg',
        'image/png',
        'image/x-png',
        'image/gif',
        'image/webp',
        'image/avif',
        'image/heic',
        'image/heif',
        'image/bmp',
        'image/x-ms-bmp',
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'video/x-m4v',
        'video/3gpp',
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
      const allowedExtensions = /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|mp4|webm|mov|m4v|3gp|mp3|wav|ogg|pdf|docx?|xlsx?|txt)$/i;
      const mimeLower = String(file.mimetype || '').toLowerCase();

      if (isDisallowedUploadMimeOrExtension(file.originalname, mimeLower)) {
        cb(new Error('Format SVG/HTML/XML/script tidak diizinkan demi keamanan. Gunakan PNG, JPG, atau WebP.'));
        return;
      }

      if (
        !mimeLower ||
        allowedTypes.includes(mimeLower) ||
        mimeLower.startsWith('image/') ||
        allowedExtensions.test(file.originalname || '')
      ) {
        cb(null, true);
      } else {
        cb(new Error('Tipe file tidak didukung! Gunakan JPG/PNG/WEBP/HEIC, MP4, PDF, atau DOC/DOCX.'));
      }
    },
  });

  app.post('/api/media/upload', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    upload.single('file')(req, res, async (uploadErr: any) => {
      if (uploadErr) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Ukuran file melebihi batas maksimal 50MB.' });
        }
        return res.status(400).json({ error: uploadErr.message || 'Gagal memproses file unggahan' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Tidak ada file yang diunggah' });
      }

      const mediaId = uuidv4();
      const filename = req.file.filename;
      const originalName = req.file.originalname || filename;
      const ext = path.extname(originalName).toLowerCase();
      let resolvedMime = String(req.file.mimetype || '').toLowerCase();
      if (!resolvedMime || resolvedMime === 'application/octet-stream') {
        if (IMAGE_MIME_BY_EXT[ext]) {
          resolvedMime = IMAGE_MIME_BY_EXT[ext];
        } else if (ext === '.pdf') {
          resolvedMime = 'application/pdf';
        } else if (ext === '.docx') {
          resolvedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        } else if (ext === '.doc') {
          resolvedMime = 'application/msword';
        } else {
          resolvedMime = 'application/octet-stream';
        }
      } else if (resolvedMime === 'image/jpg' || resolvedMime === 'image/pjpeg') {
        resolvedMime = 'image/jpeg';
      } else if (resolvedMime === 'image/x-png') {
        resolvedMime = 'image/png';
      }
      const localPath = `/uploads/${filename}`;
      const apiMediaUrl = `/api/media/${mediaId}`;

      try {
        const isImage = resolvedMime.startsWith('image/');
        const isVideo = resolvedMime.startsWith('video/');
        const isAudio = resolvedMime.startsWith('audio/');
        const isPdf = resolvedMime === 'application/pdf' || ext === '.pdf';

        if (hasCloudinaryConfig) {
          try {
            const useRaw = !isImage && !isVideo && !isAudio && !isPdf;
            const uploadOptions: Record<string, any> = {
              folder: useRaw ? 'caruban_core_docs' : 'caruban_core',
              resource_type: useRaw ? 'raw' : 'auto',
            };
            if (useRaw) {
              const safeStem = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'dokumen';
              uploadOptions.public_id = `${mediaId}_${safeStem}${ext || ''}`;
            }

            const result = await cloudinary.uploader.upload(req.file.path, uploadOptions);

            try {
              fs.unlinkSync(req.file.path);
            } catch {
              // Ignore cleanup notice
            }
            return res.json({
              id: mediaId,
              url: result.secure_url,
              filename: originalName,
              mimeType: resolvedMime,
              size: req.file.size,
              isCloudinary: true,
              persistent: true,
              storageMode: 'cloudinary',
            });
          } catch (cloudinaryErr) {
            console.error('Cloudinary upload error, falling back to local storage:', cloudinaryErr);
          }
        }

        const fileBuffer = await fs.promises.readFile(req.file.path);
        db.run(
          'INSERT INTO media (id, data, mimeType, filename, localPath) VALUES (?, ?, ?, ?, ?)',
          [mediaId, fileBuffer, resolvedMime, originalName, localPath],
          (err) => {
            if (err) {
              console.error('Database error:', err);
              fs.promises.unlink(req.file!.path).catch(() => {});
              return res.status(500).json({ error: 'Gagal menyimpan media ke database' });
            }
            return res.json({
              id: mediaId,
              url: apiMediaUrl,
              localPath,
              filename: originalName,
              mimeType: resolvedMime,
              size: req.file.size,
              persistent: hasPersistentMediaDir,
              storageMode: hasPersistentMediaDir ? 'persistent_disk' : 'ephemeral_tmp',
            });
          }
        );
      } catch (error) {
        console.error('File processing error:', error);
        return res.status(500).json({ error: 'Gagal memproses file' });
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
      const forceAttachment = isDownload || shouldForceAttachmentDisposition(row.mimeType, row.filename);
      const mimeLower = String(row.mimeType || '').toLowerCase();
      const isInlinePdf = !forceAttachment && mimeLower.includes('pdf');
      res.setHeader('Content-Type', row.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${forceAttachment ? 'attachment' : 'inline'}; filename="${safeName}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        isInlinePdf ? "frame-ancestors 'self'" : "default-src 'none'; sandbox"
      );
      res.setHeader('Cache-Control', 'public, max-age=31536000');

      if (row.localPath) {
        const filename = path.basename(String(row.localPath));
        const fullPath = path.resolve(uploadsDir, filename);
        if (fullPath.startsWith(uploadsDir + path.sep) && fs.existsSync(fullPath)) {
          return res.sendFile(fullPath);
        }
      }

      if (row.data) {
        return res.send(row.data);
      }

      res.status(404).send('Media tidak ditemukan di penyimpanan');
    });
  });

  // --- Validated Webhooks (fail-closed shared secret verification + AES-256 PII encryption) ---
  const validateWebhookSecret = (req: express.Request, res: express.Response): boolean => {
    const check = verifyWebhookSecretHeader(
      req.headers['x-webhook-secret'],
      process.env.WEBHOOK_SECRET
    );
    if ('status' in check) {
      res.status(check.status).json({ error: check.error });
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
      const encryptedPii = encryptMemberWebhookPayload({
        namaLengkap,
        email,
        noHp: String(body.noHp || '').trim().slice(0, 40),
      });
      await memberRef.set({
        ...encryptedPii,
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
  const getGeminiApiKey = () => (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
  const hasGeminiConfigured = () => {
    const key = getGeminiApiKey();
    return Boolean(key && key !== 'MY_GEMINI_API_KEY');
  };

  const getDeepSeekApiKey = () => (process.env.DEEPSEEK_API_KEY || '').trim();
  const hasDeepSeekConfigured = () => {
    const key = getDeepSeekApiKey();
    return Boolean(key && key !== 'MY_DEEPSEEK_API_KEY');
  };
  const getDeepSeekModel = () => sanitizeDeepSeekModel(process.env.DEEPSEEK_MODEL);

  const getAIClient = () => {
    const apiKey = getGeminiApiKey();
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

  const callDeepSeekChat = async (
    message: string,
    history: unknown,
    systemInstruction: string
  ): Promise<string> => {
    const apiKey = getDeepSeekApiKey();
    if (!apiKey || apiKey === 'MY_DEEPSEEK_API_KEY') {
      const err: any = new Error('DEEPSEEK_API_KEY belum dikonfigurasi di Settings > Secrets.');
      err.status = 503;
      err.code = 'MISSING_DEEPSEEK_API_KEY';
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: getDeepSeekModel(),
          messages: normalizeChatHistoryForDeepSeek(systemInstruction, history, message),
          stream: false,
          temperature: 0.4,
        }),
      });

      if (!response.ok) {
        let errorMsg = `DeepSeek API error (${response.status})`;
        try {
          const errBody: any = await response.json();
          if (errBody?.error?.message) {
            errorMsg = String(errBody.error.message).slice(0, 300);
          }
        } catch {
          // ignore non-JSON error body
        }
        const err: any = new Error(errorMsg);
        err.status = response.status;
        throw err;
      }

      const data: any = await response.json();
      const text = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!text) {
        const err: any = new Error('Respons DeepSeek kosong.');
        err.status = 502;
        err.code = 'EMPTY_STREAM';
        throw err;
      }
      return text;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        const timeoutErr: any = new Error('Respons DeepSeek melebihi batas waktu.');
        timeoutErr.status = 504;
        timeoutErr.code = 'AI_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  const openDeepSeekStream = async (
    message: string,
    history: unknown,
    systemInstruction: string,
    signal?: AbortSignal
  ): Promise<{ firstText: string; readRemaining: (onDelta: (delta: string) => void, isClosed: () => boolean) => Promise<void> }> => {
    const apiKey = getDeepSeekApiKey();
    if (!apiKey || apiKey === 'MY_DEEPSEEK_API_KEY') {
      const err: any = new Error('DEEPSEEK_API_KEY belum dikonfigurasi di Settings > Secrets.');
      err.status = 503;
      err.code = 'MISSING_DEEPSEEK_API_KEY';
      throw err;
    }

    const controller = new AbortController();
    let connectTimedOut = false;
    const connectTimer = setTimeout(() => {
      connectTimedOut = true;
      controller.abort();
    }, 14000);
    const onParentAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onParentAbort, { once: true });
    }

    const cleanup = () => {
      clearTimeout(connectTimer);
      if (signal) signal.removeEventListener('abort', onParentAbort);
    };

    try {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: getDeepSeekModel(),
          messages: normalizeChatHistoryForDeepSeek(systemInstruction, history, message),
          stream: true,
          temperature: 0.4,
        }),
      });

      if (!response.ok || !response.body) {
        let errorMsg = `DeepSeek API stream error (${response.status})`;
        try {
          const errBody: any = await response.json();
          if (errBody?.error?.message) {
            errorMsg = String(errBody.error.message).slice(0, 300);
          }
        } catch {
          // ignore non-JSON error body
        }
        const err: any = new Error(errorMsg);
        err.status = response.status || 502;
        throw err;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let streamDone = false;

      const drainBufferLines = (emit: (delta: string) => void) => {
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') {
            streamDone = true;
            return;
          }
          const delta = extractDeepSeekDeltaText(payload);
          if (delta) emit(delta);
        }
      };

      // Wait for first non-empty delta before committing SSE headers so failover works cleanly
      let firstText = '';
      while (!firstText && !streamDone) {
        const { done, value } = await withTimeout(
          reader.read(),
          14000,
          'Token awal DeepSeek melebihi batas waktu.'
        );
        if (done) {
          streamDone = true;
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        drainBufferLines((delta) => {
          firstText += delta;
        });
      }

      clearTimeout(connectTimer);

      if (!firstText) {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
        cleanup();
        const err: any = new Error('Stream DeepSeek kosong.');
        err.status = 502;
        err.code = 'EMPTY_STREAM';
        throw err;
      }

      return {
        firstText,
        readRemaining: async (onDelta, isClosed) => {
          try {
            while (!streamDone && !isClosed()) {
              const { done, value } = await withTimeout(
                reader.read(),
                18000,
                'Koneksi stream DeepSeek terhenti.'
              );
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              drainBufferLines(onDelta);
            }
          } finally {
            cleanup();
            try {
              await reader.cancel();
            } catch {
              // ignore cancel errors
            }
          }
        },
      };
    } catch (err: any) {
      cleanup();
      if (connectTimedOut || err?.name === 'AbortError') {
        const timeoutErr: any = new Error('Stream DeepSeek melebihi batas waktu.');
        timeoutErr.status = 504;
        timeoutErr.code = 'AI_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    }
  };

  const isQuotaError = (err: any) => {
    const status = err?.status || err?.code;
    const msg = String(err?.message || '');
    return status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || isAiQuotaOrBalanceError(err);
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
    if (error?.code === 'MISSING_GEMINI_API_KEY' || error?.code === 'MISSING_DEEPSEEK_API_KEY') {
      return res.status(503).json({
        error: error.code,
        code: 503,
        message: error.message,
      });
    }
    if (isQuotaError(error)) {
      return res.status(429).json({
        error: 'QUOTA_EXHAUSTED',
        code: 429,
        message: 'Kuota API AI (Gemini/DeepSeek) sedang penuh atau saldo habis. Silakan coba beberapa saat lagi atau periksa API key di Settings > Secrets.',
      });
    }
    if (isAuthKeyError(error)) {
      return res.status(403).json({
        error: 'INVALID_AI_API_KEY',
        code: Number(error?.status) || 403,
        message: 'API key AI tidak valid atau ditolak. Silakan periksa kembali kunci pada panel Settings > Secrets.',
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

  app.get('/api/ai/providers', requireAuth, (_req, res) => {
    res.json({
      gemini: hasGeminiConfigured(),
      deepseek: hasDeepSeekConfigured(),
      deepseekModel: getDeepSeekModel(),
    });
  });

  const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const withTimeout = async <T,>(
    promise: Promise<T>,
    ms: number,
    timeoutMessage = 'Waktu tunggu respons AI habis.'
  ): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err: any = new Error(timeoutMessage);
        err.status = 504;
        err.code = 'AI_TIMEOUT';
        reject(err);
      }, ms);
    });
    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const getCandidateModels = (preferred?: string) => {
    const invalidOrDeprecated = new Set([
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-flash-latest',
      'gemini-1.5-flash',
      'gemini-1.5-pro',
      'gemini-pro',
      'gemini-2.0-flash',
      'gemini-2.0-pro',
      'gemini-2.0-flash-thinking',
    ]);
    const validPreferred =
      preferred && !invalidOrDeprecated.has(preferred) ? preferred : 'gemini-helium';
    return Array.from(new Set([validPreferred, 'gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']));
  };

  const buildModelConfig = (
    modelName: string,
    baseConfig: Record<string, any>,
    withGrounding: boolean,
    omitThinking = false
  ) => {
    const cfg: Record<string, any> = { ...baseConfig };

    // Gemini 4 / helium models do not accept deprecated sampling parameters
    if (modelName.startsWith('gemini-4') || modelName === 'gemini-helium') {
      delete cfg.temperature;
      delete cfg.topP;
      delete cfg.topK;
      delete cfg.candidateCount;
    }

    if (omitThinking) {
      delete cfg.thinkingConfig;
    } else if (modelName.startsWith('gemini-4') || modelName === 'gemini-helium') {
      if (cfg.thinkingConfig?.thinkingLevel === ThinkingLevel.MINIMAL) {
        cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
    } else if (modelName.startsWith('gemini-3.5-flash-lite')) {
      if (!baseConfig.thinkingConfig || baseConfig.thinkingConfig?.thinkingLevel === ThinkingLevel.LOW) {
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
      attempts.push({ model: 'gemini-3.5-flash-lite', grounding: false, omitThinking: true });
    }

    let lastError: any;
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      try {
        const timeoutMs = attempt.grounding ? 18000 : 14000;
        const response = await withTimeout(
          client.models.generateContent({
            model: attempt.model,
            contents,
            config: buildModelConfig(attempt.model, baseConfig, attempt.grounding, attempt.omitThinking),
          }),
          timeoutMs,
          `Respons model ${attempt.model} melebihi batas waktu.`
        );
        return response;
      } catch (err: any) {
        lastError = err;
        if (isAuthKeyError(err)) {
          throw err;
        }
        if (i < attempts.length - 1) {
          await sleepMs(isQuotaError(err) ? 300 * (i + 1) : 120);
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
      const { message, history, systemInstruction, model, useSearchGrounding, preferredProvider } = req.body;
      const cleanMessage = String(message || '').trim();
      if (!cleanMessage) return res.status(400).json({ error: 'Message is required' });

      const resolvedSystem =
        String(systemInstruction || '').trim() ||
        'Anda adalah Rekan AI, asisten pustakawan digital resmi Perpustakaan Digital Caruban CORE PC IPNU IPPNU Kabupaten Cirebon.';

      const providerOrder = resolveProviderOrder(resolveProviderPreference(preferredProvider), {
        gemini: hasGeminiConfigured(),
        deepseek: hasDeepSeekConfigured(),
      });

      if (providerOrder.length === 0) {
        const err: any = new Error(
          'Belum ada API key AI yang dikonfigurasi (GEMINI_API_KEY atau DEEPSEEK_API_KEY). Silakan atur di Settings > Secrets.'
        );
        err.status = 503;
        err.code = 'MISSING_GEMINI_API_KEY';
        throw err;
      }

      const contentsPayload =
        Array.isArray(history) && history.length > 0
          ? [
              ...history.slice(-16).map((h: any) => ({
                role: h.role === 'model' || h.role === 'ai' || h.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: String(h.text || h.content || h.parts?.[0]?.text || '').slice(0, 12000) }],
              })),
              { role: 'user', parts: [{ text: cleanMessage.slice(0, 12000) }] },
            ]
          : cleanMessage.slice(0, 12000);

      let lastError: any = null;
      let failedFirst: AiProvider | undefined;

      for (let idx = 0; idx < providerOrder.length; idx++) {
        const provider = providerOrder[idx];
        try {
          if (provider === 'gemini') {
            const response = await generateWithFallback(
              contentsPayload,
              {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction: resolvedSystem,
              },
              model,
              Boolean(useSearchGrounding)
            );
            const grounding = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
            return res.json({
              text: response.text,
              grounding,
              provider: 'gemini',
              ...(failedFirst ? { fallbackFrom: failedFirst } : {}),
            });
          } else {
            const text = await callDeepSeekChat(cleanMessage, history, resolvedSystem);
            return res.json({
              text,
              grounding: undefined,
              provider: 'deepseek',
              ...(failedFirst ? { fallbackFrom: failedFirst } : {}),
            });
          }
        } catch (err: any) {
          lastError = err;
          if (!failedFirst) failedFirst = provider;
          const canRetryBackup = idx < providerOrder.length - 1 && shouldFallbackToBackupProvider(err);
          if (canRetryBackup) {
            console.warn(
              `[AI Failover] ${provider} gagal (${err?.status || err?.code || 'error'}), beralih ke ${providerOrder[idx + 1]}.`
            );
            continue;
          }
          break;
        }
      }

      throw lastError || new Error('Chat generation failed');
    } catch (error: any) {
      console.error('Server AI Chat Error:', error);
      return sendGeminiErrorResponse(res, error, 'Chat generation failed');
    }
  });

  app.post('/api/gemini/stream', requireAuth, async (req, res) => {
    let clientClosed = false;
    const reqAbortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        reqAbortController.abort();
      }
    });

    try {
      const { message, history, systemInstruction, model, useSearchGrounding, preferredProvider } = req.body;
      const cleanMessage = String(message || '').trim();
      if (!cleanMessage) return res.status(400).json({ error: 'Message is required' });

      const resolvedSystem =
        String(systemInstruction || '').trim() ||
        'Anda adalah Rekan AI, asisten pustakawan digital resmi Perpustakaan Digital Caruban CORE untuk PC IPNU dan IPPNU Kabupaten Cirebon.';

      const providerOrder = resolveProviderOrder(resolveProviderPreference(preferredProvider), {
        gemini: hasGeminiConfigured(),
        deepseek: hasDeepSeekConfigured(),
      });

      if (providerOrder.length === 0) {
        const err: any = new Error(
          'Belum ada API key AI yang dikonfigurasi (GEMINI_API_KEY atau DEEPSEEK_API_KEY). Silakan atur di Settings > Secrets.'
        );
        err.status = 503;
        err.code = 'MISSING_GEMINI_API_KEY';
        throw err;
      }

      const startSseHeaders = () => {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof (res as any).flushHeaders === 'function') {
          (res as any).flushHeaders();
        }
      };

      let lastError: any = null;
      let failedFirst: AiProvider | undefined;

      for (let idx = 0; idx < providerOrder.length; idx++) {
        if (clientClosed) return;
        const provider = providerOrder[idx];

        try {
          if (provider === 'gemini') {
            const client = getAIClient();
            const contentsPayload =
              Array.isArray(history) && history.length > 0
                ? [
                    ...history.slice(-16).map((h: any) => ({
                      role: h.role === 'model' || h.role === 'ai' || h.role === 'assistant' ? 'model' : 'user',
                      parts: [{ text: String(h.text || h.content || h.parts?.[0]?.text || '').slice(0, 12000) }],
                    })),
                    { role: 'user', parts: [{ text: cleanMessage.slice(0, 12000) }] },
                  ]
                : cleanMessage.slice(0, 12000);

            const baseConfig: Record<string, any> = {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: resolvedSystem,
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
            let geminiError: any = null;

            for (let i = 0; i < attempts.length; i++) {
              if (clientClosed) return;
              const attempt = attempts[i];
              try {
                const firstChunkTimeoutMs = attempt.grounding ? 12000 : 9500;
                const responseStream = await withTimeout(
                  client.models.generateContentStream({
                    model: attempt.model,
                    contents: contentsPayload,
                    config: buildModelConfig(attempt.model, baseConfig, attempt.grounding),
                  }),
                  firstChunkTimeoutMs,
                  `Stream ${attempt.model} lambat merespons.`
                );
                const iterator = responseStream[Symbol.asyncIterator]();
                const first = await withTimeout(
                  iterator.next(),
                  firstChunkTimeoutMs,
                  `Token awal ${attempt.model} melebihi batas waktu.`
                );
                activeIterator = iterator;
                firstResult = first;
                break;
              } catch (err: any) {
                geminiError = err;
                if (isAuthKeyError(err)) break;
                if (i < attempts.length - 1) {
                  await sleepMs(isQuotaError(err) ? 250 * (i + 1) : 80);
                  continue;
                }
              }
            }

            if (!activeIterator || !firstResult) {
              throw geminiError || new Error('Gemini streaming unavailable');
            }

            startSseHeaders();

            const emitChunk = (chunk: any) => {
              if (clientClosed || !chunk?.candidates || chunk.candidates.length === 0) return;
              const text = chunk.text || '';
              const grounding = chunk.candidates[0]?.groundingMetadata?.groundingChunks;
              res.write(
                `data: ${JSON.stringify({
                  text,
                  grounding,
                  provider: 'gemini',
                  ...(failedFirst ? { fallbackFrom: failedFirst } : {}),
                })}\n\n`
              );
            };

            if (!firstResult.done) {
              emitChunk(firstResult.value);
              while (!clientClosed) {
                const step = await withTimeout(
                  activeIterator.next(),
                  18000,
                  'Koneksi stream AI terhenti.'
                );
                if (step.done) break;
                emitChunk(step.value);
              }
            }

            if (!clientClosed) {
              res.write('data: [DONE]\n\n');
              res.end();
            }
            return;
          } else {
            const deepSeekStream = await openDeepSeekStream(
              cleanMessage,
              history,
              resolvedSystem,
              reqAbortController.signal
            );

            startSseHeaders();
            if (!clientClosed) {
              res.write(
                `data: ${JSON.stringify({
                  text: deepSeekStream.firstText,
                  provider: 'deepseek',
                  ...(failedFirst ? { fallbackFrom: failedFirst } : {}),
                })}\n\n`
              );
            }

            await deepSeekStream.readRemaining(
              (delta) => {
                if (!clientClosed) {
                  res.write(
                    `data: ${JSON.stringify({
                      text: delta,
                      provider: 'deepseek',
                      ...(failedFirst ? { fallbackFrom: failedFirst } : {}),
                    })}\n\n`
                  );
                }
              },
              () => clientClosed
            );

            if (!clientClosed) {
              res.write('data: [DONE]\n\n');
              res.end();
            }
            return;
          }
        } catch (err: any) {
          if (res.headersSent) {
            throw err;
          }
          lastError = err;
          if (!failedFirst) failedFirst = provider;
          const canRetryBackup = idx < providerOrder.length - 1 && shouldFallbackToBackupProvider(err);
          if (canRetryBackup) {
            console.warn(
              `[AI Stream Failover] ${provider} gagal (${err?.status || err?.code || 'error'}), beralih ke ${providerOrder[idx + 1]}.`
            );
            continue;
          }
          break;
        }
      }

      throw lastError || new Error('Streaming unavailable');
    } catch (error: any) {
      if (!res.headersSent) {
        if (!isQuotaError(error)) {
          console.error('Server AI Stream Error:', error);
        }
        return sendGeminiErrorResponse(res, error, 'Streaming failed');
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ text: '\n\n*(Koneksi stream terhenti sementara. Silakan coba beberapa saat lagi.)*' })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }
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

      const cleanTitle = String(namaKegiatan || '').trim().slice(0, 200);
      if (!cleanTitle) {
        return res.status(400).json({
          error: 'MISSING_ACTIVITY_TITLE',
          message: 'Nama kegiatan wajib diisi sebelum menyusun jadwal otomatis.',
        });
      }

      const safeDurasiHari = Math.min(14, Math.max(1, Math.round(Number(durasiHari) || 1)));
      const safeTanggalMulai =
        typeof tanggalMulai === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tanggalMulai)
          ? tanggalMulai
          : new Date().toISOString().slice(0, 10);
      const safeTingkat = String(tingkat || 'PAC').trim().slice(0, 40);
      const safeWilayah = String(wilayah || 'Kabupaten Cirebon').trim().slice(0, 120);
      const safeOrganisasi = String(organisasi || 'BERSAMA').trim().slice(0, 60);
      const safeLokasi = String(lokasi || 'Gedung MWC NU').trim().slice(0, 200);
      const safeTarget = String(targetPeserta || 'Kader Pelajar & Santri').trim().slice(0, 240);
      const safeNotes = String(catatanKhusus || '').trim().slice(0, 500);
      const defaultOrganizer = `${safeTingkat} ${safeOrganisasi} ${safeWilayah}`.trim();

      const minSessionsPerDay = safeDurasiHari >= 4 ? 3 : 4;
      const maxSessionsPerDay = safeDurasiHari >= 4 ? 5 : 7;
      const totalTargetCap = Math.min(36, safeDurasiHari * maxSessionsPerDay);

      const prompt = [
        'Susunlah jadwal rundown kegiatan terstruktur dalam format JSON untuk kegiatan organisasi berikut:',
        `- Nama Kegiatan: ${cleanTitle}`,
        `- Tingkat Penyelenggara: ${safeTingkat} (${safeWilayah})`,
        `- Organisasi: ${safeOrganisasi}`,
        `- Durasi: ${safeDurasiHari} hari`,
        `- Tanggal Mulai: ${safeTanggalMulai}`,
        `- Lokasi Utama: ${safeLokasi}`,
        `- Target Peserta: ${safeTarget}`,
        `- Catatan Khusus: ${safeNotes || 'Sesuaikan standar baku kaderisasi & ke-NU-an'}`,
        '',
        'Aturan wajib:',
        `1. Buat sesi realistis dan runtut dari dayNumber 1 hingga dayNumber ${safeDurasiHari} (${minSessionsPerDay}–${maxSessionsPerDay} sesi per hari, maksimal ${totalTargetCap} sesi total agar ringkas dan padat).`,
        '2. Sertakan alur lengkap sesuai jenis kegiatan: registrasi, pembukaan, materi pokok/agenda inti (mis. Aswaja, Ke-NU-an, Ke-IPNU/IPPNU-an, Leadership, atau sidang/rapat), ISHOMA/istirahat sholat, serta pembaiatan/RTL/penutupan.',
        `3. Nilai "category" wajib tepat salah satu dari: ${ALLOWED_AGENDA_CATEGORIES.join(', ')}.`,
        '4. Format "startTime" dan "endTime" wajib HH:MM 24 jam (contoh "08:00", "09:30"), dan endTime harus lebih besar dari startTime.',
        '5. Jangan mengarang nomor surat/SK, URL, atau nama tokoh asli yang tidak diberikan; gunakan peran generik seperti "Tim Instruktur", "Narasumber", "Panitia Pelaksana", "Moderator".',
        '6. Kembalikan HANYA objek JSON valid sesuai skema dengan field "summary" dan "items".',
      ].join('\n');

      const agendaJsonSchema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                dayNumber: { type: 'integer' },
                title: { type: 'string' },
                category: { type: 'string', enum: [...ALLOWED_AGENDA_CATEGORIES] },
                startTime: { type: 'string' },
                endTime: { type: 'string' },
                location: { type: 'string' },
                organizer: { type: 'string' },
                description: { type: 'string' },
                targetParticipants: { type: 'string' },
              },
              required: [
                'dayNumber',
                'title',
                'category',
                'startTime',
                'endTime',
                'location',
                'organizer',
                'description',
              ],
            },
          },
        },
        required: ['summary', 'items'],
      };

      const systemInstruction =
        'Anda adalah instruktur kaderisasi dan perancang rundown kegiatan ahli untuk organisasi IPNU-IPPNU Kabupaten Cirebon. Susun jadwal yang realistis, runtut, tidak tumpang tindih jamnya, dan sesuai budaya organisasi pelajar NU. Kembalikan hanya JSON valid tanpa markdown.';

      const client = getAIClient();
      let modelUsed = 'gemini-helium';
      let rawText = '';

      try {
        const interaction = await withTimeout(
          client.interactions.create({
            model: 'gemini-helium',
            input: prompt,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: agendaJsonSchema,
            },
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
          }),
          28000,
          'Penyusunan rundown AI melebihi batas waktu. Coba kurangi durasi hari atau ulangi beberapa saat lagi.'
        );
        rawText = String(interaction.output_text || '').trim();
      } catch (primaryErr: any) {
        if (
          isAuthKeyError(primaryErr) ||
          isQuotaError(primaryErr) ||
          primaryErr?.code === 'MISSING_GEMINI_API_KEY'
        ) {
          throw primaryErr;
        }
        modelUsed = 'gemini-3.5-flash-lite';
        const fallbackInteraction = await withTimeout(
          client.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: `${prompt}\n\nPENTING: Balas HANYA dengan objek JSON murni tanpa teks pengantar dan tanpa blok markdown.`,
            system_instruction: systemInstruction,
            store: false,
          }),
          28000,
          'Penyusunan rundown AI fallback melebihi batas waktu.'
        );
        rawText = String(fallbackInteraction.output_text || '').trim();
      }

      const parsed = parseModelJsonObject(rawText);
      const normalized = normalizeAiRundownPayload(parsed, {
        maxDays: safeDurasiHari,
        defaultTitle: cleanTitle,
        defaultLocation: safeLokasi,
        defaultOrganizer,
        defaultTargetParticipants: safeTarget,
        maxItems: 45,
      });

      if (!normalized) {
        return res.status(502).json({
          error: 'INVALID_AI_RUNDOWN_OUTPUT',
          message: 'Model AI tidak mengembalikan sesi kegiatan yang valid. Silakan coba lagi.',
        });
      }

      return res.json({
        summary: normalized.summary,
        ringkasanAcara: normalized.summary,
        items: normalized.items,
        modelUsed,
      });
    } catch (error: any) {
      console.error('Server Generate Agenda Error:', error);
      return sendGeminiErrorResponse(res, error, 'Gagal menghasilkan draf rundown AI');
    }
  });

  app.post('/api/gemini/generate-tor', requireAuth, async (req, res) => {
    try {
      const {
        namaKegiatan,
        kategori = '',
        penyelenggara = '',
        unitBidang = '',
        tingkat = '',
        banom = '',
        tanggal = '',
        waktu = '',
        lokasi = '',
        targetPeserta = '',
        deskripsi = '',
        estimasiPeserta,
        durasiHari = 1,
        estimasiAnggaran,
        catatanKhusus = '',
        rundownDraft,
      } = req.body || {};

      const cleanTitle = String(namaKegiatan || '').trim().slice(0, 200);
      if (!cleanTitle) {
        return res.status(400).json({
          error: 'MISSING_ACTIVITY_TITLE',
          message: 'Nama kegiatan atau program kerja wajib diisi sebelum membuat TOR otomatis.',
        });
      }

      const safeDurasi = Math.min(14, Math.max(1, Math.round(Number(durasiHari) || 1)));
      const safePesertaNum =
        Number.isFinite(Number(estimasiPeserta)) && Number(estimasiPeserta) > 0
          ? Math.min(5000, Math.round(Number(estimasiPeserta)))
          : 0;
      const safeBudgetNum =
        Number.isFinite(Number(estimasiAnggaran)) && Number(estimasiAnggaran) > 0
          ? Math.min(1_000_000_000, Math.round(Number(estimasiAnggaran)))
          : 0;

      const draftRundownLines = Array.isArray(rundownDraft)
        ? rundownDraft
            .slice(0, 25)
            .map((row: any, idx: number) => {
              const t = String(row?.waktu || row?.startTime || '').trim();
              const a = String(row?.agenda || row?.title || '').trim();
              const p = String(row?.pengisi || row?.organizer || '').trim();
              if (!a) return '';
              return `${idx + 1}. ${t ? `[${t}] ` : ''}${a}${p ? ` (${p})` : ''}`;
            })
            .filter(Boolean)
        : [];

      const contextLines = [
        `- Nama Kegiatan / Program: ${cleanTitle}`,
        kategori ? `- Kategori: ${String(kategori).trim().slice(0, 80)}` : '',
        penyelenggara ? `- Penyelenggara: ${String(penyelenggara).trim().slice(0, 160)}` : '',
        banom ? `- Banom / Organisasi: ${String(banom).trim().slice(0, 80)}` : '',
        tingkat ? `- Tingkatan: ${String(tingkat).trim().slice(0, 60)}` : '',
        unitBidang ? `- Unit / Bidang / Departemen: ${String(unitBidang).trim().slice(0, 120)}` : '',
        tanggal ? `- Tanggal Pelaksanaan: ${String(tanggal).trim().slice(0, 60)}` : '',
        waktu ? `- Waktu: ${String(waktu).trim().slice(0, 80)}` : '',
        lokasi ? `- Lokasi / Tempat: ${String(lokasi).trim().slice(0, 200)}` : '',
        targetPeserta ? `- Sasaran Peserta: ${String(targetPeserta).trim().slice(0, 240)}` : '',
        safePesertaNum > 0 ? `- Estimasi Jumlah Peserta: ${safePesertaNum} orang` : '',
        `- Durasi Kegiatan: ${safeDurasi} hari`,
        safeBudgetNum > 0 ? `- Acuan Plafon Anggaran: Rp ${safeBudgetNum.toLocaleString('id-ID')}` : '',
        deskripsi ? `- Deskripsi Awal / Tujuan Singkat: ${String(deskripsi).trim().slice(0, 600)}` : '',
        catatanKhusus ? `- Fokus / Catatan Khusus Panitia: ${String(catatanKhusus).trim().slice(0, 500)}` : '',
      ].filter(Boolean);

      const prompt = [
        'Susun dokumen Kerangka Acuan Kerja (TOR / Term of Reference) profesional dan siap pakai dalam Bahasa Indonesia baku untuk kegiatan organisasi berikut:',
        ...contextLines,
        draftRundownLines.length > 0
          ? `\nDraf sesi acara awal (jadikan rujukan utama untuk menyempurnakan susunan_acara):\n${draftRundownLines.join('\n')}`
          : '',
        '\nKetentuan wajib penyusunan:',
        '1. Sesuaikan nuansa, istilah, dan materi dengan kultur organisasi pelajar/kepemudaan Nahdlatul Ulama (IPNU/IPPNU) bila relevan dengan penyelenggara, atau sesuaikan secara umum jika non-NU.',
        '2. JANGAN mengarang nomor surat/SK, nama tokoh asli yang tidak diberikan, atau URL fiktif. Gunakan peran/jabatan generik seperti "Ketua Pimpinan", "Narasumber", "Tim Instruktur", "Moderator", "Panitia Kesekretariatan".',
        '3. Susun "tujuan" sebagai daftar bernomor (3–5 poin jelas).',
        '4. Susun "susunan_acara" yang realistis dan runtut sesuai durasi kegiatan (5–16 sesi). Format "waktu" seperti "08.00 - 09.00" (atau tambahkan "H1 08.00 - 09.00" bila lebih dari 1 hari).',
        '5. Susun "rincian_anggaran" (RAB) yang wajib terbagi ke tepat 3 kategori: "Kesekretariatan", "Konsumsi", dan "Lainnya" (total 6–12 item realistis tingkat daerah/Kabupaten Cirebon). Nilai "nominal" harus berupa angka bulat Rupiah (tanpa titik/simbol Rp) yang selaras dengan estimasi peserta & durasi' +
          (safeBudgetNum > 0
            ? ` serta mendekati acuan plafon sekitar Rp ${safeBudgetNum.toLocaleString('id-ID')}.`
            : '.'),
        '6. Kembalikan HANYA JSON sesuai skema.',
      ]
        .filter(Boolean)
        .join('\n');

      const torJsonSchema = {
        type: 'object',
        properties: {
          tema: { type: 'string' },
          latar_belakang: { type: 'string' },
          tujuan: { type: 'string' },
          sasaran_peserta: { type: 'string' },
          metode_pelaksanaan: { type: 'string' },
          indikator_keberhasilan: { type: 'string' },
          panitia_pelaksana: { type: 'string' },
          susunan_acara: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                waktu: { type: 'string' },
                agenda: { type: 'string' },
                pengisi: { type: 'string' },
              },
              required: ['waktu', 'agenda', 'pengisi'],
            },
          },
          rincian_anggaran: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kategori: { type: 'string', enum: ['Kesekretariatan', 'Konsumsi', 'Lainnya'] },
                uraian: { type: 'string' },
                volume: { type: 'string' },
                nominal: { type: 'number' },
              },
              required: ['kategori', 'uraian', 'volume', 'nominal'],
            },
          },
        },
        required: [
          'tema',
          'latar_belakang',
          'tujuan',
          'sasaran_peserta',
          'metode_pelaksanaan',
          'indikator_keberhasilan',
          'panitia_pelaksana',
          'susunan_acara',
          'rincian_anggaran',
        ],
      };

      const systemInstruction =
        'Anda adalah penyusun dokumen administrasi dan Kerangka Acuan Kerja (TOR) profesional untuk organisasi pelajar dan kepemudaan IPNU-IPPNU Kabupaten Cirebon. Tulis ringkas, rapi, sistematis, dan realistis. Kembalikan hanya objek JSON valid tanpa markdown.';

      const client = getAIClient();
      let modelUsed = 'gemini-helium';
      let rawText = '';

      try {
        const interaction = await withTimeout(
          client.interactions.create({
            model: 'gemini-helium',
            input: prompt,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: torJsonSchema,
            },
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
          }),
          24000,
          'Penyusunan TOR AI melebihi batas waktu.'
        );
        rawText = String(interaction.output_text || '').trim();
      } catch (primaryErr: any) {
        if (
          isAuthKeyError(primaryErr) ||
          isQuotaError(primaryErr) ||
          primaryErr?.code === 'MISSING_GEMINI_API_KEY'
        ) {
          throw primaryErr;
        }
        modelUsed = 'gemini-3.5-flash-lite';
        const fallbackInteraction = await withTimeout(
          client.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: `${prompt}\n\nPENTING: Balas HANYA dengan objek JSON murni berisi key: tema, latar_belakang, tujuan, sasaran_peserta, metode_pelaksanaan, indikator_keberhasilan, panitia_pelaksana, susunan_acara (array {waktu, agenda, pengisi}), rincian_anggaran (array {kategori: "Kesekretariatan"|"Konsumsi"|"Lainnya", uraian, volume, nominal}).`,
            system_instruction: systemInstruction,
            store: false,
          }),
          24000,
          'Penyusunan TOR AI fallback melebihi batas waktu.'
        );
        rawText = String(fallbackInteraction.output_text || '').trim();
      }

      const parsed = parseModelJsonObject(rawText);
      const normalizedTor = normalizeAiTorDraft(parsed);

      if (!normalizedTor) {
        return res.status(502).json({
          error: 'INVALID_AI_TOR_OUTPUT',
          message: 'Model AI tidak mengembalikan struktur TOR yang valid. Silakan coba lagi.',
        });
      }

      return res.json({
        tor: normalizedTor,
        estimasiTotalRab: computeTorRabTotal(normalizedTor),
        modelUsed,
      });
    } catch (error: any) {
      console.error('Server Generate TOR Error:', error);
      return sendGeminiErrorResponse(res, error, 'Gagal menyusun TOR otomatis dengan AI');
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

  // SMTP Email Notification Endpoint (Nodemailer transport with safe HTML escaping & mailto fallback)
  app.post('/api/notifications/send-email', requireAuth, async (req, res) => {
    try {
      const callerUid = req.authUser?.uid || 'anon';
      if (!checkUserRateLimit(`email:${callerUid}`, 15, 10 * 60 * 1000)) {
        return res.status(429).json({
          error: 'Terlalu banyak permintaan email dalam waktu singkat. Coba lagi beberapa menit lagi.',
        });
      }
      const { toEmail, subject, statusTag, reason, letterNumber, perihal, applicantName } = req.body || {};
      const cleanEmail = String(toEmail || '').replace(/[\r\n]/g, '').trim().slice(0, 200);
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
          error: 'Alamat email tujuan tidak valid.',
        });
      }

      const cleanStatus = String(statusTag || 'INFORMASI').replace(/[\r\n]/g, ' ').trim().slice(0, 40);
      const cleanLetterNumber = String(letterNumber || '-').replace(/[\r\n]/g, ' ').trim().slice(0, 160);
      const cleanPerihal = String(perihal || '-').replace(/[\r\n]/g, ' ').trim().slice(0, 300);
      const cleanApplicant = String(applicantName || 'Pengaju Surat').replace(/[\r\n]/g, ' ').trim().slice(0, 160);
      const cleanReason = String(reason || 'Sesuai Pedoman Administrasi IPNU-IPPNU').trim().slice(0, 1500);
      const cleanSubject = String(subject || `Notifikasi Peninjauan Surat: ${cleanStatus}`).replace(/[\r\n]+/g, ' ').trim().slice(0, 220);

      const textBody = [
        `Assalamu'alaikum Wr. Wb.,`,
        `Yth. ${cleanApplicant},`,
        '',
        `Berikut pemberitahuan status peninjauan surat Anda:`,
        `Nomor Surat : ${cleanLetterNumber}`,
        `Perihal     : ${cleanPerihal}`,
        `Status      : ${cleanStatus}`,
        `Catatan     : ${cleanReason}`,
        '',
        'Terima kasih.',
        'Sekretariat PC IPNU-IPPNU Kabupaten Cirebon',
      ].join('\n');

      const mailtoUrl = `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(
        cleanSubject
      )}&body=${encodeURIComponent(textBody)}`;

      const emailLog = {
        to: cleanEmail,
        subject: cleanSubject,
        status: cleanStatus,
        letterNumber: cleanLetterNumber,
        applicantName: cleanApplicant,
        reason: cleanReason,
        timestamp: new Date().toISOString(),
      };

      const canUseServerSmtp = await isCallerAuthorizedForDispatch(req.authUser);
      const smtp = resolveSmtpConfig();
      let smtpErrorReason = '';
      if (smtp.configured && canUseServerSmtp) {
        try {
          const transporter = createSmtpTransporter(smtp);

          const htmlBody = `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
              <h2 style="margin:0 0 12px;color:#0f766e;">Pemberitahuan Peninjauan Surat</h2>
              <p style="margin:0 0 16px;">Assalamu'alaikum Wr. Wb., Yth. <strong>${escapeHtml(cleanApplicant)}</strong>,</p>
              <table style="width:100%;border-collapse:collapse;background:#f8fafc;border-radius:8px;overflow:hidden;font-size:14px;">
                <tr><td style="padding:8px 12px;font-weight:bold;width:140px;">Nomor Surat</td><td style="padding:8px 12px;">${escapeHtml(cleanLetterNumber)}</td></tr>
                <tr><td style="padding:8px 12px;font-weight:bold;">Perihal</td><td style="padding:8px 12px;">${escapeHtml(cleanPerihal)}</td></tr>
                <tr><td style="padding:8px 12px;font-weight:bold;">Status</td><td style="padding:8px 12px;"><strong>${escapeHtml(cleanStatus)}</strong></td></tr>
                <tr><td style="padding:8px 12px;font-weight:bold;">Catatan</td><td style="padding:8px 12px;">${escapeHtml(cleanReason)}</td></tr>
              </table>
              <p style="margin:18px 0 0;font-size:12px;color:#475569;">Dikirim otomatis oleh Sekretariat PC IPNU-IPPNU Kabupaten Cirebon.</p>
            </div>
          `;

          const info = await transporter.sendMail({
            from: smtp.from,
            ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
            to: cleanEmail,
            subject: cleanSubject,
            text: textBody,
            html: htmlBody,
          });

          return res.json({
            success: true,
            emailSent: true,
            mode: 'smtp',
            messageId: info.messageId,
            mailtoUrl,
            message: 'Email notifikasi berhasil dikirim melalui transport SMTP.',
            emailLog,
          });
        } catch (smtpErr: any) {
          smtpErrorReason = String(smtpErr?.message || 'Koneksi SMTP gagal');
          console.warn('SMTP send notice (falling back to mailto):', smtpErrorReason);
        }
      }

      return res.json({
        success: true,
        emailSent: false,
        mode: 'mailto_fallback',
        mailtoUrl,
        ...(smtpErrorReason ? { smtpError: smtpErrorReason } : {}),
        message: smtpErrorReason
          ? `Pengiriman SMTP gagal (${smtpErrorReason}); tautan email manual (mailto) disiapkan.`
          : 'Notifikasi in-app tersimpan; transport SMTP belum aktif sehingga tautan email manual (mailto) disiapkan.',
        emailLog,
      });
    } catch (err: any) {
      console.error('Send Email Notification Error:', err);
      res.status(500).json({ error: 'Gagal memproses notifikasi email.' });
    }
  });

  // WhatsApp notification dispatch endpoint (server gateway via env or safe wa.me link fallback)
  app.post('/api/notifications/send-whatsapp', requireAuth, async (req, res) => {
    try {
      const callerUid = req.authUser?.uid || 'anon';
      if (!checkUserRateLimit(`wa:${callerUid}`, 20, 10 * 60 * 1000)) {
        return res.status(429).json({
          error: 'Terlalu banyak permintaan WhatsApp dalam waktu singkat. Coba lagi beberapa menit lagi.',
        });
      }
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

      const canUseServerGateway = await isCallerAuthorizedForDispatch(req.authUser);
      if (gatewayUrlRaw && gatewayToken && canUseServerGateway) {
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
      res.status(500).json({ error: 'Gagal memproses notifikasi WhatsApp.' });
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

  // In-App Address Geocoding Proxy (Nominatim + Photon OpenStreetMap, biased to Kabupaten Cirebon)
  app.post('/api/maps/geocode', requireAuth, async (req, res) => {
    try {
      const rawAddressFull = String(req.body?.address || '').trim();
      const rawKecamatan = String(req.body?.kecamatan || '').trim();
      const rawNamaLembaga = String(req.body?.namaLembaga || '').trim();

      if (!rawAddressFull && !rawKecamatan && !rawNamaLembaga) {
        return res.status(400).json({ ok: false, error: 'Alamat, kecamatan, atau nama lembaga harus diisi.' });
      }

      const tokens = extractGeocodeTokens({
        address: rawAddressFull,
        kecamatan: rawKecamatan,
        namaLembaga: rawNamaLembaga,
      });

      const uniqueCandidates = buildGeocodeCandidates({
        address: rawAddressFull,
        kecamatan: rawKecamatan,
        namaLembaga: rawNamaLembaga,
      });

      const matchContext = {
        rawAddress: tokens.rawAddress,
        cleanKec: tokens.cleanKec,
        extractedVillage: tokens.extractedVillage,
      };

      const isOutsideCirebon = isExplicitNonCirebonQuery(tokens.rawAddress);
      const viewboxMeta = getDynamicCirebonViewbox(tokens.anchorCoords);

      const fetchNominatim = async (
        cand: GeocodeCandidateQuery,
        useBoundedCirebon: boolean
      ): Promise<GeocodePlaceResult[]> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const params = new URLSearchParams({
            format: 'jsonv2',
            limit: '6',
            addressdetails: '1',
            countrycodes: 'id',
            q: cand.query,
          });
          if (!isOutsideCirebon) {
            params.set('viewbox', viewboxMeta.nominatimViewbox);
            params.set('bounded', useBoundedCirebon ? '1' : '0');
          }

          const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'CarubanCORE-IPNU-IPPNU-Cirebon/1.0',
              'Accept-Language': 'id,en',
              'Accept': 'application/json',
            },
          });
          if (!nomRes.ok) return [];
          const results: any = await nomRes.json();
          if (!Array.isArray(results)) return [];

          const mapped: GeocodePlaceResult[] = [];
          for (const r of results) {
            const lat = Number(r?.lat);
            const lng = Number(r?.lon);
            const displayName = formatNominatimDisplayName(r) || String(r?.display_name || cand.query);
            const matchDisplayName = `${displayName} ${String(r?.display_name || '')}`.trim();
            if (!isMatchingGeoCandidate({ lat, lng, displayName: matchDisplayName }, matchContext)) continue;
            const precision = classifyNominatimResultPrecision(r, cand.precision);
            mapped.push({
              lat,
              lng,
              displayName,
              shortName: String(r?.name || displayName.split(',')[0] || displayName).trim(),
              precision,
              queryUsed: cand.query,
              source: 'nominatim',
            });
          }
          return mapped;
        } catch {
          return [];
        } finally {
          clearTimeout(timer);
        }
      };

      const fetchPhoton = async (queryText: string): Promise<GeocodePlaceResult[]> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const params = new URLSearchParams({
            q: queryText,
            lat: viewboxMeta.biasLat,
            lon: viewboxMeta.biasLon,
            limit: '6',
          });
          if (!isOutsideCirebon) {
            params.set('bbox', viewboxMeta.photonBbox);
          }
          const phRes = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'CarubanCORE-IPNU-IPPNU-Cirebon/1.0',
              'Accept': 'application/json',
            },
          });
          if (!phRes.ok) return [];
          const data: any = await phRes.json();
          if (!Array.isArray(data?.features)) return [];

          const mapped: GeocodePlaceResult[] = [];
          for (const feat of data.features) {
            const coords = feat?.geometry?.coordinates;
            if (!Array.isArray(coords) || coords.length < 2) continue;
            const lng = Number(coords[0]);
            const lat = Number(coords[1]);
            const props = feat?.properties || {};
            if (props.countrycode && String(props.countrycode).toUpperCase() !== 'ID') continue;
            const displayName = formatPhotonDisplayName(props) || queryText;
            if (!isMatchingGeoCandidate({ lat, lng, displayName }, matchContext)) continue;
            mapped.push({
              lat,
              lng,
              displayName,
              shortName: String(props.name || props.street || displayName.split(',')[0] || displayName).trim(),
              precision: classifyPhotonPrecision(props),
              queryUsed: queryText,
              source: 'photon',
            });
          }
          return mapped;
        } catch {
          return [];
        } finally {
          clearTimeout(timer);
        }
      };

      const nonKecCandidates = uniqueCandidates.filter((c) => c.precision !== 'kecamatan');
      const kecCandidates = uniqueCandidates.filter((c) => c.precision === 'kecamatan');

      const specificPool: GeocodePlaceResult[] = [];
      const kecamatanPool: GeocodePlaceResult[] = [];

      // Always include top address candidates AND the primary village candidate so unrelated roads never short-circuit village fallback
      const addressCands = nonKecCandidates.filter((c) => c.precision === 'address').slice(0, 4);
      const villageCands = nonKecCandidates.filter((c) => c.precision === 'village').slice(0, 2);
      const nominatimQueue = [...addressCands, ...villageCands];

      for (const candidate of nominatimQueue) {
        const found = await fetchNominatim(candidate, !isOutsideCirebon);
        for (const item of found) {
          if (item.precision === 'kecamatan') kecamatanPool.push(item);
          else specificPool.push(item);
        }
        const highConfidenceAddressHits = specificPool.filter(
          (i) => i.precision === 'address' && scoreGeoResult(i, tokens) >= 150
        ).length;
        if (highConfidenceAddressHits >= 2) break;
      }

      // Unbounded Nominatim retry when bounded Cirebon search yielded no specific hits (e.g. border kecamatan or unindexed tag)
      if (specificPool.length === 0 && !isOutsideCirebon) {
        for (const candidate of nominatimQueue.slice(0, 2)) {
          const found = await fetchNominatim(candidate, false);
          for (const item of found) {
            if (item.precision === 'kecamatan') kecamatanPool.push(item);
            else specificPool.push(item);
          }
          if (specificPool.length >= 2) break;
        }
      }

      // Supplement with Photon fuzzy OSM search (street, landmarks/patokan, gang, blok, village, clean address)
      const highQualityCount = specificPool.filter((i) => scoreGeoResult(i, tokens) >= 135).length;
      if (highQualityCount < 2) {
        const primaryLandmark = tokens.landmarks[0] || '';
        const primaryWay = tokens.streetOnly || tokens.gangOnly || '';
        const photonQueries = Array.from(
          new Set(
            [
              primaryWay && tokens.extractedVillage
                ? `${primaryWay}, ${tokens.extractedVillage}, Cirebon`
                : '',
              primaryWay && tokens.cleanKec
                ? `${primaryWay}, ${tokens.cleanKec}, Cirebon`
                : '',
              primaryLandmark && tokens.extractedVillage
                ? `${primaryLandmark}, ${tokens.extractedVillage}, Cirebon`
                : '',
              primaryLandmark && tokens.cleanKec
                ? `${primaryLandmark}, ${tokens.cleanKec}, Cirebon`
                : '',
              primaryLandmark ? `${primaryLandmark}, Cirebon` : '',
              tokens.extractedVillage && tokens.cleanKec
                ? `${tokens.extractedVillage}, ${tokens.cleanKec}, Cirebon`
                : '',
              tokens.osmCleanAddress && tokens.cleanKec
                ? `${tokens.osmCleanAddress}, ${tokens.cleanKec}, Cirebon`
                : '',
              tokens.osmCleanAddress ? `${tokens.osmCleanAddress}, Cirebon` : '',
            ]
              .map((q) => q.trim())
              .filter((q) => q.length >= 3)
          )
        ).slice(0, 4);

        for (const pq of photonQueries) {
          const phResults = await fetchPhoton(pq);
          for (const item of phResults) {
            if (item.precision === 'kecamatan') kecamatanPool.push(item);
            else specificPool.push(item);
          }
          if (specificPool.filter((i) => scoreGeoResult(i, tokens) >= 145).length >= 2) break;
        }
      }

      if (specificPool.length > 0) {
        const ranked = [...specificPool].sort(
          (a, b) => scoreGeoResult(b, tokens) - scoreGeoResult(a, tokens)
        );
        const topResults = deduplicateGeoResults(ranked, 6);
        const best = topResults[0];
        return res.json({
          ok: true,
          lat: best.lat,
          lng: best.lng,
          displayName: best.displayName,
          shortName: best.shortName,
          precision: best.precision,
          queryUsed: best.queryUsed,
          source: best.source,
          results: topResults,
        });
      }

      // Strictly last resort: Kecamatan-level search
      for (const candidate of kecCandidates) {
        const found = await fetchNominatim(candidate, !isOutsideCirebon);
        kecamatanPool.push(...found);
        if (kecamatanPool.length > 0) break;
      }

      if (kecamatanPool.length > 0) {
        const topKec = deduplicateGeoResults(kecamatanPool, 4);
        const best = topKec[0];
        return res.json({
          ok: true,
          lat: best.lat,
          lng: best.lng,
          displayName: best.displayName,
          shortName: best.shortName,
          precision: 'kecamatan',
          queryUsed: best.queryUsed,
          source: best.source,
          results: topKec,
        });
      }

      return res.json({
        ok: false,
        results: [],
        error: 'Alamat spesifik tidak ditemukan pada layanan peta; silakan pilih titik langsung pada peta.',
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
        const road = addr.road || addr.pedestrian || addr.residential || '';
        const hamlet = addr.hamlet || addr.neighbourhood || addr.quarter || '';
        const village = addr.village || addr.suburb || '';
        const kecamatan = addr.city_district || addr.subdistrict || addr.municipality || addr.town || '';
        const cityOrCounty = addr.county || addr.city || 'Kabupaten Cirebon';
        const postcode = addr.postcode || '';

        const cleanedDisplay = [
          road,
          hamlet,
          village ? `Desa ${village}` : '',
          kecamatan && !village.toLowerCase().includes(kecamatan.toLowerCase()) ? `Kec. ${kecamatan}` : '',
          cityOrCounty,
          postcode,
        ]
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

  // SSRF-safe Linktree Importer for Kaderisasi Linktree Tab (Admin/Developer only)
  app.post('/api/linktree/fetch', requireAdmin, async (req, res) => {
    const result = await fetchAndParseLinktreeProfile(req.body?.url);
    if (result.ok === false) {
      const fail = result as { ok: false; status: number; error: string };
      return res.status(fail.status).json({ ok: false, error: fail.error });
    }
    return res.json({ ok: true, profile: result.profile });
  });

  // Register modular library proxy routes (Google Drive public shelves + Archive.org PDF/OCR proxies)
  registerLibraryProxyRoutes(app);
  registerSkDriveParserRoutes(app, requireAuth, {
    uploadsDir,
    readMediaById: (mediaId: string) =>
      new Promise((resolve) => {
        db.get(
          'SELECT data, mimeType, filename, localPath FROM media WHERE id = ?',
          [mediaId],
          (err, row: any) => {
            if (err || !row) {
              resolve(null);
              return;
            }
            if (row.localPath) {
              const safeName = path.basename(String(row.localPath));
              const fullPath = path.resolve(uploadsDir, safeName);
              if (fullPath.startsWith(uploadsDir + path.sep) && fs.existsSync(fullPath)) {
                try {
                  resolve({
                    buffer: new Uint8Array(fs.readFileSync(fullPath)),
                    filename: row.filename || safeName,
                    mimeType: row.mimeType || undefined,
                  });
                  return;
                } catch {
                  // fall back to DB blob below
                }
              }
            }
            if (row.data) {
              const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
              resolve({
                buffer: new Uint8Array(buf),
                filename: row.filename || `${mediaId}.pdf`,
                mimeType: row.mimeType || undefined,
              });
              return;
            }
            resolve(null);
          }
        );
      }),
    restoreMissingMediaById: ({ id, buffer, filename, mimeType }) =>
      new Promise((resolve) => {
        const safeName = path.basename(String(filename || `${id}.pdf`)).replace(/[^a-zA-Z0-9._-]/g, '_') || `${id}.pdf`;
        const localRel = `/uploads/${id}_${safeName}`;
        const fullPath = path.resolve(uploadsDir, `${id}_${safeName}`);
        db.get('SELECT id FROM media WHERE id = ?', [id], (checkErr, existing: any) => {
          if (checkErr || existing) {
            resolve(false);
            return;
          }
          try {
            if (fullPath.startsWith(uploadsDir + path.sep)) {
              fs.writeFileSync(fullPath, Buffer.from(buffer));
            }
          } catch {
            // blob fallback below still works
          }
          db.run(
            'INSERT OR IGNORE INTO media (id, data, mimeType, filename, localPath) VALUES (?, ?, ?, ?, ?)',
            [id, Buffer.from(buffer), mimeType || 'application/pdf', filename || safeName, localRel],
            (err) => {
              resolve(!err);
            }
          );
        });
      }),
    extractStrukturWithAi: async ({ bytes, mimeType, fileName, organisasi, namaPk }) => {
      if (!hasGeminiConfigured()) return null;
      if (bytes.byteLength === 0 || bytes.byteLength > 14 * 1024 * 1024) return null;

      const isPdf = mimeType === 'application/pdf';
      const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
      if (!isPdf && !isImage) return null;

      const base64Data = Buffer.from(bytes).toString('base64');
      const client = getAIClient();
      const prompt = [
        `Ekstrak SELURUH data Surat Pengesahan (SP) dan Lampiran Susunan Pengurus organisasi ${organisasi || 'IPNU/IPPNU'} untuk "${namaPk || fileName}".`,
        'PENTING:',
        '- Baca seluruh halaman dokumen (termasuk halaman 2, 3, dan seterusnya yang berisi tabel/daftar lampiran susunan pengurus).',
        '- JANGAN masukkan kalimat konsideran (Menimbang, Mengingat, Memperhatikan, Menetapkan, Kesatu, Kedua, Ditetapkan, Tembusan, Kop Surat).',
        '- Masukkan semua pengurus secara lengkap dan persis sesuai nama di dokumen:',
        '  * pelindung: array nama/jabatan pelindung (contoh: Kepala MAN 3 Cirebon).',
        '  * dewanPembina: array nama dewan pembina.',
        '  * bph: array objek { jabatan, nama } untuk Ketua, Wakil Ketua, Sekretaris, Wakil Sekretaris, Bendahara, Wakil Bendahara.',
        '  * departemen: array objek { namaDepartemen, koordinator, anggota }.',
        '  * lembaga: array objek { namaLembaga, anggota: [{ jabatan, nama }] } (misal LPP, CBP/KPP, dll. bila ada).',
        '- Format tanggal ISO YYYY-MM-DD jika tertulis jelas, jika tidak kosongkan string.',
        '- Format masaKhidmat YYYY-YYYY (pastikan tahun wajar, misal 2026-2027 bukan typo 2927).',
      ].join('\n');

      const mediaPart: any = isPdf
        ? { type: 'document', mime_type: 'application/pdf', data: base64Data }
        : { type: 'image', mime_type: mimeType, data: base64Data };

      const interaction = await withTimeout(
        client.interactions.create({
          model: 'gemini-helium',
          input: [mediaPart, { type: 'text', text: prompt }],
          system_instruction:
            'Anda adalah sistem pembaca dokumen Surat Pengesahan (SP) IPNU dan IPPNU Kabupaten Cirebon. Ekstrak struktur kepengurusan secara akurat dan lengkap hanya dalam format JSON sesuai skema.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                nomorSp: { type: 'string' },
                tanggalDitetapkan: { type: 'string' },
                tanggalBerakhir: { type: 'string' },
                masaKhidmat: { type: 'string' },
                namaKetua: { type: 'string' },
                namaSekretaris: { type: 'string' },
                namaPembina: { type: 'string' },
                pelindung: { type: 'array', items: { type: 'string' } },
                dewanPembina: { type: 'array', items: { type: 'string' } },
                bph: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      jabatan: { type: 'string' },
                      nama: { type: 'string' },
                    },
                    required: ['jabatan', 'nama'],
                  },
                },
                departemen: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      namaDepartemen: { type: 'string' },
                      koordinator: { type: 'string' },
                      anggota: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['namaDepartemen', 'anggota'],
                  },
                },
                lembaga: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      namaLembaga: { type: 'string' },
                      anggota: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            jabatan: { type: 'string' },
                            nama: { type: 'string' },
                          },
                          required: ['jabatan', 'nama'],
                        },
                      },
                    },
                    required: ['namaLembaga', 'anggota'],
                  },
                },
              },
              required: ['pelindung', 'dewanPembina', 'bph', 'departemen', 'lembaga'],
            },
          },
          generation_config: {
            thinking_level: 'low',
          },
          store: false,
        }),
        45000,
        'Waktu tunggu pembacaan dokumen SP habis. Silakan coba lagi.'
      );

      const parsed = parseModelJsonObject(interaction.output_text);
      return {
        nomorSp: typeof parsed.nomorSp === 'string' ? parsed.nomorSp.trim() : '',
        tanggalDitetapkan:
          typeof parsed.tanggalDitetapkan === 'string' ? parsed.tanggalDitetapkan.trim() : '',
        tanggalBerakhir:
          typeof parsed.tanggalBerakhir === 'string' ? parsed.tanggalBerakhir.trim() : '',
        masaKhidmat: typeof parsed.masaKhidmat === 'string' ? parsed.masaKhidmat.trim() : '',
        namaKetua: typeof parsed.namaKetua === 'string' ? parsed.namaKetua.trim() : '',
        namaSekretaris:
          typeof parsed.namaSekretaris === 'string' ? parsed.namaSekretaris.trim() : '',
        namaPembina: typeof parsed.namaPembina === 'string' ? parsed.namaPembina.trim() : '',
        struktur: {
          pelindung: Array.isArray(parsed.pelindung) ? parsed.pelindung : [],
          dewanPembina: Array.isArray(parsed.dewanPembina) ? parsed.dewanPembina : [],
          bph: Array.isArray(parsed.bph) ? parsed.bph : [],
          departemen: Array.isArray(parsed.departemen) ? parsed.departemen : [],
          lembaga: Array.isArray(parsed.lembaga) ? parsed.lembaga : [],
        },
      };
    },
  });
  registerMarketplacePaymentRoutes(app, requireAuth, db, () => firestore);
  registerBiometricAuthRoutes(app, requireAuth, db, () => firebaseApp);
  registerMarketplacePreviewRoutes(app, requireAuth);

  // Server-side AI payment proof image verification (rejects random non-receipt photos)
  app.post('/api/marketplace/payment/analyze-proof', requireAuth, async (req, res) => {
    try {
      const rawDataUrl = String(req.body?.imageBase64 || '').trim();
      const rawMime = String(req.body?.mimeType || '').toLowerCase().trim();
      const expectedAmountRp = Math.max(0, Math.round(Number(req.body?.expectedAmountRp) || 0));

      if (!rawDataUrl) {
        return res.status(400).json({ ok: false, error: 'Data gambar bukti pembayaran wajib disertakan.' });
      }

      const dataUrlMatch = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      const detectedMime = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : rawMime;
      const base64Data = dataUrlMatch ? dataUrlMatch[2] : rawDataUrl;

      const safeMime =
        detectedMime === 'image/jpg' || detectedMime === 'image/pjpeg'
          ? 'image/jpeg'
          : detectedMime === 'image/x-png'
            ? 'image/png'
            : detectedMime;

      if (!['image/jpeg', 'image/png', 'image/webp'].includes(safeMime)) {
        return res.status(400).json({
          ok: false,
          error: 'Format gambar harus JPG, PNG, atau WEBP agar dapat diverifikasi.',
        });
      }

      // Base64 length cap (~5 MB binary max)
      if (base64Data.length < 1000 || base64Data.length > 7_000_000) {
        return res.status(400).json({
          ok: false,
          error: 'Ukuran gambar bukti pembayaran tidak valid (maksimal ~5 MB).',
        });
      }

      const client = getAIClient();
      const prompt = [
        'Periksa apakah gambar ini BENAR-BENAR bukti pembayaran resmi yang valid di Indonesia:',
        '- Tangkapan layar transfer m-banking / internet banking (BCA, BRI, BNI, Mandiri, BSI, Jago, SeaBank, dll.)',
        '- Struk pembayaran QRIS berhasil',
        '- Tangkapan layar transfer e-wallet berhasil (DANA, OVO, GoPay, ShopeePay, LinkAja)',
        '- Struk ATM / EDC / kuitansi pembayaran resmi',
        '',
        'TOLAK (isPaymentProof: false) jika gambar berupa:',
        '- Foto acak, selfie, wajah, orang, makanan, barang, pemandangan, hewan, meme, stiker',
        '- Tangkapan layar obrolan/chat WhatsApp tanpa struk resmi',
        '- Gambar kosong, buram total, gelap, atau tidak terbaca sama sekali',
        '- Gambar halaman produk/keranjang/invoice yang BELUM dibayar (menunggu pembayaran)',
        expectedAmountRp > 0
          ? `\nNominal tagihan yang diharapkan: Rp ${expectedAmountRp.toLocaleString('id-ID')}. Ekstrak nominal transfer (angka bulat Rupiah) bila terlihat jelas.`
          : '',
        'Tulis alasan singkat dan jelas dalam Bahasa Indonesia.',
      ].join('\n');

      const interaction = await client.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: safeMime,
            data: base64Data,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction:
          'Anda adalah pemeriksa keaslian bukti transfer Marketplace organisasi. Bersikap ketat: tolak semua gambar yang bukan bukti transaksi pembayaran berhasil. Kembalikan hanya JSON sesuai skema.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              isPaymentProof: { type: 'boolean' },
              detectedType: {
                type: 'string',
                enum: ['bank_transfer', 'qris', 'ewallet', 'cash_receipt', 'not_payment_proof'],
              },
              detectedAmountRp: { type: ['number', 'null'] },
              detectedRef: { type: 'string' },
              confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
              reason: { type: 'string' },
            },
            required: ['isPaymentProof', 'detectedType', 'detectedRef', 'confidence', 'reason'],
          },
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const rawText = String(interaction.output_text || '').trim();
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        }
      }

      if (!parsed || typeof parsed.isPaymentProof !== 'boolean') {
        return res.status(502).json({
          ok: false,
          skipped: true,
          error: 'Hasil verifikasi otomatis tidak terbaca. Silakan coba unggah ulang foto yang lebih jelas.',
        });
      }

      const detectedAmountRp =
        typeof parsed.detectedAmountRp === 'number' && Number.isFinite(parsed.detectedAmountRp) && parsed.detectedAmountRp > 0
          ? Math.round(parsed.detectedAmountRp)
          : null;
      const amountMismatch =
        parsed.isPaymentProof &&
        detectedAmountRp !== null &&
        expectedAmountRp > 0 &&
        Math.abs(detectedAmountRp - expectedAmountRp) > 0;

      return res.json({
        ok: true,
        analysis: {
          isPaymentProof: Boolean(parsed.isPaymentProof),
          detectedType: ['bank_transfer', 'qris', 'ewallet', 'cash_receipt', 'not_payment_proof'].includes(parsed.detectedType)
            ? parsed.detectedType
            : parsed.isPaymentProof
              ? 'bank_transfer'
              : 'not_payment_proof',
          detectedAmountRp,
          detectedRef: String(parsed.detectedRef || '').trim().slice(0, 120),
          confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'medium',
          reason: String(parsed.reason || '').trim().slice(0, 300),
          amountMismatch,
        },
      });
    } catch (error: any) {
      if (error?.code === 'MISSING_GEMINI_API_KEY') {
        return res.status(503).json({
          ok: false,
          skipped: true,
          code: 'MISSING_GEMINI_API_KEY',
          message: 'Pemeriksaan foto otomatis belum aktif. Penjual wajib memverifikasi bukti transfer secara manual.',
        });
      }
      console.error('Payment proof analysis error:', error?.message || error);
      return sendGeminiErrorResponse(res, error, 'Gagal memeriksa foto bukti pembayaran secara otomatis.');
    }
  });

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

  const shouldServeShareHtml = (req: express.Request) => {
    if (req.method !== 'GET') return false;
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/src/') ||
      req.path.startsWith('/node_modules/') ||
      req.path.startsWith('/assets/')
    ) {
      return false;
    }
    if (path.extname(req.path)) return false;
    const accept = String(req.headers.accept || '');
    const ua = String(req.get('user-agent') || '');
    const isPreviewBot =
      /WhatsApp|TelegramBot|facebookexternalhit|Facebot|Twitterbot|Discordbot|Slackbot|LinkedInBot|Googlebot/i.test(
        ua
      );
    return isPreviewBot || accept.includes('text/html') || req.path === '/' || req.path === '/login';
  };

  if (process.env.NODE_ENV !== 'production') {
    const devAllowedHosts = [
      '.run.app',
      '.aistudio.google.com',
      '.googleusercontent.com',
      'localhost',
      '127.0.0.1',
    ];
    if (process.env.APP_URL) {
      try {
        const appHost = new URL(process.env.APP_URL).hostname;
        if (appHost && !devAllowedHosts.includes(appHost)) {
          devAllowedHosts.push(appHost);
        }
      } catch {
        // ignore invalid APP_URL
      }
    }

    let viteInstance: any = null;
    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            allowedHosts: devAllowedHosts,
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      })
      .catch((err) => {
        console.error('Vite dev middleware initialization error:', err);
        return null;
      });

    app.use(async (req, res, next) => {
      if (req.method === 'GET' && req.path === '/sw.js') {
        return res.status(404).type('text/plain').end('Service worker is disabled in development mode.');
      }
      if (!viteInstance) {
        await viteReadyPromise;
      }
      if (viteInstance) {
        if (shouldServeShareHtml(req)) {
          try {
            const indexPath = path.join(process.cwd(), 'index.html');
            const rawHtml = await fs.promises.readFile(indexPath, 'utf-8');
            const transformed = await viteInstance.transformIndexHtml(req.originalUrl, rawHtml);
            const origin = resolveShareOrigin({
              forwardedProto: req.headers['x-forwarded-proto'],
              forwardedHost: req.headers['x-forwarded-host'],
              host: req.headers.host,
              protocol: req.protocol,
              fallbackUrl: process.env.APP_URL,
            });
            const finalHtml = injectShareMetaTags(transformed, origin, req.path);
            return res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
          } catch (htmlErr) {
            viteInstance.ssrFixStacktrace?.(htmlErr as Error);
            return next(htmlErr);
          }
        }
        return viteInstance.middlewares(req, res, next);
      }
      next();
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    const sendProdShareHtml = async (req: express.Request, res: express.Response) => {
      if (isStaticAssetOrSpecialPath(req.path)) {
        return res.status(404).type('text/plain').send('Not Found');
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      try {
        const rawHtml = await fs.promises.readFile(distIndexPath, 'utf-8');
        const origin = resolveShareOrigin({
          forwardedProto: req.headers['x-forwarded-proto'],
          forwardedHost: req.headers['x-forwarded-host'],
          host: req.headers.host,
          protocol: req.protocol,
          fallbackUrl: process.env.APP_URL,
        });
        return res
          .status(200)
          .set({ 'Content-Type': 'text/html' })
          .send(injectShareMetaTags(rawHtml, origin, req.path));
      } catch {
        return res.sendFile(distIndexPath);
      }
    };

    app.get('/', sendProdShareHtml);
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalizedFile = filePath.replace(/\\/g, '/');
          if (normalizedFile.endsWith('/index.html') || normalizedFile.endsWith('/sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (normalizedFile.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', sendProdShareHtml);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
