import type { D1DatabaseLike } from './workerBiometric';

export interface SecurityWorkerUser {
  uid: string;
  email: string | null;
  role?: string;
}

export type SecurityRequireAuthFn = (
  request: Request
) => Promise<{ user: SecurityWorkerUser } | { response: Response }>;

export interface SecurityIntegrationsEnv {
  GEMINI_API_KEY?: string;
  VITE_GEMINI_API_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
  SMTP_REPLY_TO?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  WHATSAPP_API_URL?: string;
  WHATSAPP_API_TOKEN?: string;
  WHATSAPP_PROVIDER?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  GOOGLE_CALENDAR_CLIENT_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_MAPS_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_API_KEY?: string;
}

export type DefenseMode = 'normal' | 'high_alert' | 'under_attack';

interface WafStateRow {
  id: string;
  defense_mode: string;
  total_requests: number;
  total_attacks: number;
  total_flood: number;
  total_probes: number;
  total_bruteforce: number;
  updated_at: string;
}

interface BannedIpRow {
  ip: string;
  reason: string;
  banned_at: number;
  ban_expires_at: number;
  attack_count: number;
}

interface WafEventRow {
  id: string;
  timestamp: string;
  ip: string;
  path: string;
  method: string;
  reason: string;
  user_agent: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

const LIMITS: Record<DefenseMode, { global: number; sensitive: number; upload: number; windowMs: number }> = {
  normal: { global: 150, sensitive: 30, upload: 15, windowMs: 60 * 1000 },
  high_alert: { global: 90, sensitive: 20, upload: 10, windowMs: 60 * 1000 },
  under_attack: { global: 40, sensitive: 10, upload: 5, windowMs: 60 * 1000 },
};

const MALICIOUS_USER_AGENTS = [
  'sqlmap', 'nikto', 'dirbuster', 'gobuster', 'masscan', 'zgrab',
  'nmap', 'acunetix', 'havij', 'wpscan', 'hydra', 'curl/7.2',
  'python-requests/2.1', 'libwww-perl', 'morfeus', 'semrushbot',
];

const PROBING_PATTERNS = [
  /\.env/i,
  /wp-login|wp-admin|xmlrpc\.php/i,
  /phpmyadmin|pma|adminer/i,
  /\/cgi-bin\//i,
  /\/etc\/passwd/i,
  /\.\.\//,
  /<script.*?>/i,
  /union.*select/i,
  /\.git\/config/i,
  /\.aws\//i,
];

const initializedDbs = new WeakSet<D1DatabaseLike>();

// Per-isolate pending request counter & short-lived ban cache to keep D1 usage light
interface IsolateRuntimeState {
  pendingRequests: number;
  cachedBans: Map<string, BannedIpRow>;
  bansCachedAt: number;
  rateMap: Map<string, { count: number; firstTime: number; violations: number }>;
  defenseMode: DefenseMode;
}

const isolateStates = new WeakMap<D1DatabaseLike, IsolateRuntimeState>();
const BAN_CACHE_TTL_MS = 15 * 1000;

function getIsolateState(db: D1DatabaseLike): IsolateRuntimeState {
  let state = isolateStates.get(db);
  if (!state) {
    state = {
      pendingRequests: 0,
      cachedBans: new Map(),
      bansCachedAt: 0,
      rateMap: new Map(),
      defenseMode: 'high_alert',
    };
    isolateStates.set(db, state);
  }
  return state;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizeDefenseMode(raw: unknown): DefenseMode | null {
  if (raw === 'normal' || raw === 'high_alert' || raw === 'under_attack') {
    return raw;
  }
  return null;
}

function getClientIp(request: Request): string {
  const cfIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfIp) return cfIp.replace(/^::ffff:/, '');
  const xff = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (xff) return xff.replace(/^::ffff:/, '');
  return 'unknown';
}

function isValidIpAddress(rawIp: string): boolean {
  const isIpv4 =
    /^(\d{1,3}\.){3}\d{1,3}$/.test(rawIp) &&
    rawIp.split('.').every((octet) => {
      const n = Number(octet);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  const isIpv6 = /^[0-9a-fA-F:]{2,45}$/.test(rawIp) && rawIp.includes(':');
  return isIpv4 || isIpv6;
}

async function ensureSecurityTables(db: D1DatabaseLike): Promise<void> {
  if (initializedDbs.has(db)) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS waf_state (
      id TEXT PRIMARY KEY,
      defense_mode TEXT NOT NULL DEFAULT 'high_alert',
      total_requests INTEGER NOT NULL DEFAULT 0,
      total_attacks INTEGER NOT NULL DEFAULT 0,
      total_flood INTEGER NOT NULL DEFAULT 0,
      total_probes INTEGER NOT NULL DEFAULT 0,
      total_bruteforce INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS waf_banned_ips (
      ip TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      banned_at INTEGER NOT NULL,
      ban_expires_at INTEGER NOT NULL,
      attack_count INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS waf_events (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      ip TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      reason TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      severity TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_waf_events_timestamp ON waf_events (timestamp DESC)`,
  ];
  for (const sql of statements) {
    await db.prepare(sql).run();
  }
  await db
    .prepare(
      `INSERT OR IGNORE INTO waf_state (
        id, defense_mode, total_requests, total_attacks, total_flood, total_probes, total_bruteforce, updated_at
      ) VALUES ('global', 'high_alert', 0, 0, 0, 0, 0, ?)`
    )
    .bind(new Date().toISOString())
    .run();

  initializedDbs.add(db);
}

async function readWafStateRow(db: D1DatabaseLike): Promise<WafStateRow> {
  const row = await db
    .prepare(`SELECT * FROM waf_state WHERE id = 'global'`)
    .first<WafStateRow>();
  if (row) return row;
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO waf_state (
        id, defense_mode, total_requests, total_attacks, total_flood, total_probes, total_bruteforce, updated_at
      ) VALUES ('global', 'high_alert', 0, 0, 0, 0, 0, ?)`
    )
    .bind(nowIso)
    .run();
  return {
    id: 'global',
    defense_mode: 'high_alert',
    total_requests: 0,
    total_attacks: 0,
    total_flood: 0,
    total_probes: 0,
    total_bruteforce: 0,
    updated_at: nowIso,
  };
}

async function flushPendingRequests(db: D1DatabaseLike): Promise<void> {
  const state = getIsolateState(db);
  const delta = state.pendingRequests;
  if (delta <= 0) return;
  state.pendingRequests = 0;
  try {
    await db
      .prepare(
        `UPDATE waf_state
         SET total_requests = total_requests + ?, updated_at = ?
         WHERE id = 'global'`
      )
      .bind(delta, new Date().toISOString())
      .run();
  } catch {
    state.pendingRequests += delta;
  }
}

async function recordWafEvent(
  db: D1DatabaseLike,
  event: {
    ip: string;
    path: string;
    method: string;
    reason: string;
    userAgent: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  }
): Promise<void> {
  const id = `ATK-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timestamp = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO waf_events (id, timestamp, ip, path, method, reason, user_agent, severity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      timestamp,
      String(event.ip || 'unknown').slice(0, 64),
      String(event.path || '/').slice(0, 240),
      String(event.method || 'GET').slice(0, 16),
      String(event.reason || 'UNKNOWN').slice(0, 240),
      String(event.userAgent || '').slice(0, 80),
      event.severity
    )
    .run();

  // Keep only latest 100 events in D1
  try {
    await db
      .prepare(
        `DELETE FROM waf_events
         WHERE id NOT IN (SELECT id FROM waf_events ORDER BY timestamp DESC LIMIT 100)`
      )
      .run();
  } catch {
    // non-fatal prune error
  }
}

async function refreshBanCache(db: D1DatabaseLike, force = false): Promise<Map<string, BannedIpRow>> {
  const state = getIsolateState(db);
  const now = Date.now();
  if (!force && now - state.bansCachedAt < BAN_CACHE_TTL_MS) {
    return state.cachedBans;
  }
  const rows = await db
    .prepare(`SELECT ip, reason, banned_at, ban_expires_at, attack_count FROM waf_banned_ips WHERE ban_expires_at > ?`)
    .bind(now)
    .all<BannedIpRow>();
  const map = new Map<string, BannedIpRow>();
  for (const row of Array.isArray(rows?.results) ? rows.results : []) {
    map.set(row.ip, row);
  }
  state.cachedBans = map;
  state.bansCachedAt = now;
  return map;
}

async function buildWafStats(db: D1DatabaseLike) {
  await flushPendingRequests(db);
  const now = Date.now();

  // Clean expired bans opportunistically on admin read
  try {
    await db.prepare(`DELETE FROM waf_banned_ips WHERE ban_expires_at <= ?`).bind(now).run();
  } catch {
    // non-fatal cleanup
  }

  const [stateRow, bansRes, eventsRes] = await Promise.all([
    readWafStateRow(db),
    db
      .prepare(`SELECT ip, reason, banned_at, ban_expires_at, attack_count FROM waf_banned_ips WHERE ban_expires_at > ? ORDER BY banned_at DESC`)
      .bind(now)
      .all<BannedIpRow>(),
    db
      .prepare(`SELECT id, timestamp, ip, path, method, reason, user_agent, severity FROM waf_events ORDER BY timestamp DESC LIMIT 30`)
      .all<WafEventRow>(),
  ]);

  const defenseMode = normalizeDefenseMode(stateRow.defense_mode) || 'high_alert';
  const isolate = getIsolateState(db);
  isolate.defenseMode = defenseMode;

  const activeBans = Array.isArray(bansRes?.results) ? bansRes.results : [];
  const banMap = new Map<string, BannedIpRow>();
  for (const b of activeBans) banMap.set(b.ip, b);
  isolate.cachedBans = banMap;
  isolate.bansCachedAt = now;

  const events = Array.isArray(eventsRes?.results) ? eventsRes.results : [];

  return {
    defenseMode,
    totalRequestsHandled: Number(stateRow.total_requests || 0),
    totalAttacksBlocked: Number(stateRow.total_attacks || 0),
    totalFloodAttempts: Number(stateRow.total_flood || 0),
    totalScannerProbes: Number(stateRow.total_probes || 0),
    totalBruteForceBlocked: Number(stateRow.total_bruteforce || 0),
    bannedIpsCount: activeBans.length,
    bannedIpsList: activeBans.map((b) => ({
      ip: b.ip,
      reason: b.reason,
      bannedAt: new Date(Number(b.banned_at || now)).toISOString(),
      expiresInSeconds: Math.max(0, Math.ceil((Number(b.ban_expires_at || 0) - now) / 1000)),
      attackCount: Number(b.attack_count || 1),
    })),
    recentAttackEvents: events.map((e) => ({
      id: e.id,
      timestamp: e.timestamp,
      ip: e.ip,
      path: e.path,
      method: e.method,
      reason: e.reason,
      userAgent: e.user_agent,
      severity: e.severity,
    })),
    currentLimits: LIMITS[defenseMode],
  };
}

/**
 * Lightweight Worker WAF request guard for `/api/*` requests.
 * Tracks request counts in memory (flushed on attack/admin read) and enforces bans/signatures.
 * Returns a blocking `Response` when blocked, or `null` to allow the request to proceed.
 */
export async function inspectWorkerApiRequest(
  request: Request,
  url: URL,
  db: D1DatabaseLike | undefined
): Promise<Response | null> {
  if (!db) return null;
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/')) return null;

  // Never lock out admin WAF management endpoints from the admin panel itself
  const isSecurityAdminRoute = pathname.startsWith('/api/security/');
  const state = getIsolateState(db);
  state.pendingRequests += 1;

  if (isSecurityAdminRoute) return null;

  const ip = getClientIp(request);
  const userAgent = (request.headers.get('user-agent') || '').toLowerCase();
  const fullPath = `${pathname}${url.search || ''}`;
  const now = Date.now();

  try {
    await ensureSecurityTables(db);
    const activeBans = await refreshBanCache(db);
    const banInfo = activeBans.get(ip);
    if (banInfo && now < Number(banInfo.ban_expires_at || 0)) {
      await db
        .prepare(
          `UPDATE waf_banned_ips SET attack_count = attack_count + 1 WHERE ip = ?`
        )
        .bind(ip)
        .run();
      await db
        .prepare(
          `UPDATE waf_state SET total_attacks = total_attacks + 1, updated_at = ? WHERE id = 'global'`
        )
        .bind(new Date().toISOString())
        .run();
      return jsonResponse(
        {
          error: 'IP_BLOCKED_BY_WAF',
          message:
            'Akses dari IP Anda diblokir sementara oleh sistem pertahanan Caruban Core karena terdeteksi aktivitas anomali/serangan siber.',
          retryAfterSeconds: Math.max(1, Math.ceil((Number(banInfo.ban_expires_at) - now) / 1000)),
          incidentId: `CARUBAN-SEC-${now.toString(36).toUpperCase()}`,
        },
        429
      );
    }

    const matchedBot = MALICIOUS_USER_AGENTS.some((agent) => userAgent.includes(agent));
    const matchedProbe = PROBING_PATTERNS.some((pattern) => pattern.test(fullPath));
    if (matchedBot || matchedProbe) {
      const reason = matchedBot
        ? 'MALICIOUS_USER_AGENT_BOT'
        : 'VULNERABILITY_PROBE_PATH';
      const banReason = matchedBot
        ? 'Terdeteksi scanner / automated attack bot'
        : 'Percobaan scanning direktori terlarang / exploit probe';
      const durationMs = (matchedBot ? 30 : 15) * 60 * 1000;

      if (ip !== '127.0.0.1' && ip !== '::1' && ip !== 'unknown') {
        await db
          .prepare(
            `INSERT INTO waf_banned_ips (ip, reason, banned_at, ban_expires_at, attack_count)
             VALUES (?, ?, ?, ?, 1)
             ON CONFLICT(ip) DO UPDATE SET
               reason = excluded.reason,
               banned_at = excluded.banned_at,
               ban_expires_at = excluded.ban_expires_at,
               attack_count = waf_banned_ips.attack_count + 1`
          )
          .bind(ip, banReason, now, now + durationMs)
          .run();
        state.bansCachedAt = 0;
      }

      await db
        .prepare(
          `UPDATE waf_state
           SET total_attacks = total_attacks + 1,
               total_probes = total_probes + 1,
               updated_at = ?
           WHERE id = 'global'`
        )
        .bind(new Date().toISOString())
        .run();

      await recordWafEvent(db, {
        ip,
        path: fullPath,
        method: request.method,
        reason,
        userAgent,
        severity: 'HIGH',
      });

      return jsonResponse(
        {
          error: matchedBot ? 'FORBIDDEN_ATTACK_DETECTED' : 'ACCESS_DENIED',
          message: 'Permintaan ditolak oleh Caruban Security WAF.',
        },
        403
      );
    }

    // Per-isolate sliding-window flood check
    const limits = LIMITS[state.defenseMode];
    const routeLimit = pathname.startsWith('/api/gemini/')
      ? limits.sensitive
      : pathname.startsWith('/api/media/upload')
      ? limits.upload
      : limits.global;
    const bucket = pathname.startsWith('/api/gemini/')
      ? 'ai'
      : pathname.startsWith('/api/media/upload')
      ? 'upload'
      : 'general';
    const key = `${ip}:${bucket}`;
    const existing = state.rateMap.get(key);
    if (!existing || now - existing.firstTime > limits.windowMs) {
      state.rateMap.set(key, { count: 1, firstTime: now, violations: existing?.violations || 0 });
    } else {
      existing.count += 1;
      if (existing.count > routeLimit) {
        existing.violations += 1;
        await db
          .prepare(
            `UPDATE waf_state
             SET total_attacks = total_attacks + 1,
                 total_flood = total_flood + 1,
                 updated_at = ?
             WHERE id = 'global'`
          )
          .bind(new Date().toISOString())
          .run();

        if (
          (existing.violations >= 3 || existing.count > routeLimit * 2.5) &&
          ip !== '127.0.0.1' &&
          ip !== '::1' &&
          ip !== 'unknown'
        ) {
          await db
            .prepare(
              `INSERT INTO waf_banned_ips (ip, reason, banned_at, ban_expires_at, attack_count)
               VALUES (?, ?, ?, ?, 1)
               ON CONFLICT(ip) DO UPDATE SET
                 reason = excluded.reason,
                 banned_at = excluded.banned_at,
                 ban_expires_at = excluded.ban_expires_at,
                 attack_count = waf_banned_ips.attack_count + 1`
            )
            .bind(
              ip,
              `Serangan HTTP Flood / DDoS terdeteksi (${existing.count} req/menit melebihi batas ${routeLimit})`,
              now,
              now + 15 * 60 * 1000
            )
            .run();
          state.bansCachedAt = 0;
          await recordWafEvent(db, {
            ip,
            path: fullPath,
            method: request.method,
            reason: 'HTTP_FLOOD_DDOS',
            userAgent,
            severity: 'CRITICAL',
          });
        }

        return new Response(
          JSON.stringify({
            error: 'TOO_MANY_REQUESTS',
            message:
              'Terlalu banyak permintaan dalam waktu singkat. Sistem membatasi frekuensi untuk menjaga stabilitas dari serangan siber.',
            limit: routeLimit,
            current: existing.count,
            shieldMode: state.defenseMode,
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'Retry-After': '60',
            },
          }
        );
      }
    }
  } catch {
    // Fail open on transient WAF storage errors so legitimate traffic is not disrupted
  }

  return null;
}

async function readJsonBody(request: Request): Promise<Record<string, any>> {
  try {
    const text = await request.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

function unwrapFirestoreValue(field: any): any {
  if (!field || typeof field !== 'object') return undefined;
  if ('booleanValue' in field) return Boolean(field.booleanValue);
  if ('stringValue' in field) return String(field.stringValue);
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('nullValue' in field) return null;
  if ('mapValue' in field) return field.mapValue;
  return undefined;
}

async function runFirestoreDeepAudit(
  projectId: string,
  databaseId: string,
  idToken: string,
  apiKey?: string
): Promise<Record<string, unknown>> {
  const collections = ['members', 'pimpinan', 'security_audit_logs'];
  const auditResult: {
    timestamp: string;
    collections: Record<
      string,
      { totalScanned: number; encrypted: number; plain: number; health: string; errorCode?: number }
    >;
    overallStatus: 'SECURE' | 'WARNING';
    anomalies: string[];
  } = {
    timestamp: new Date().toISOString(),
    collections: {},
    overallStatus: 'SECURE',
    anomalies: [],
  };

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
    Accept: 'application/json',
  };
  if (apiKey) {
    headers['x-goog-api-key'] = apiKey;
  }

  for (const colName of collections) {
    const queryParams = new URLSearchParams({ pageSize: '100' });
    if (apiKey) queryParams.set('key', apiKey);
    const resp = await fetch(`${baseUrl}/${encodeURIComponent(colName)}?${queryParams.toString()}`, {
      headers,
    });
    if (!resp.ok) {
      let detail = '';
      try {
        const errJson = (await resp.json()) as { error?: { message?: string } };
        detail = String(errJson?.error?.message || '').trim();
      } catch {
        detail = '';
      }
      auditResult.collections[colName] = {
        totalScanned: 0,
        encrypted: 0,
        plain: 0,
        health: 'WARNING',
        errorCode: resp.status,
      };
      auditResult.overallStatus = 'WARNING';
      auditResult.anomalies.push(
        detail
          ? `Gagal memindai koleksi ${colName} (HTTP ${resp.status}: ${detail}).`
          : `Gagal memindai koleksi ${colName} (HTTP ${resp.status}).`
      );
      continue;
    }

    const data = (await resp.json()) as { documents?: Array<{ fields?: Record<string, any> }> };
    const docs = Array.isArray(data.documents) ? data.documents : [];
    let encryptedCount = 0;
    let plainCount = 0;

    for (const doc of docs) {
      const fields = doc.fields || {};
      const _isEncrypted = unwrapFirestoreValue(fields._isEncrypted);
      const isEncryptedFlag = unwrapFirestoreValue(fields.isEncrypted);
      const namaLengkap = unwrapFirestoreValue(fields.namaLengkap);
      const cipherPayload = unwrapFirestoreValue(fields.cipherPayload);

      const isEncrypted =
        _isEncrypted === true ||
        isEncryptedFlag === true ||
        (typeof namaLengkap === 'string' && namaLengkap.length > 50) ||
        Boolean(cipherPayload);

      if (isEncrypted) encryptedCount++;
      else plainCount++;
    }

    auditResult.collections[colName] = {
      totalScanned: docs.length,
      encrypted: encryptedCount,
      plain: plainCount,
      health: plainCount === 0 ? 'HEALTHY' : 'WARNING',
    };

    if (plainCount > 0 && colName !== 'security_audit_logs') {
      auditResult.overallStatus = 'WARNING';
      auditResult.anomalies.push(`Koleksi ${colName} memiliki ${plainCount} data tidak terenkripsi.`);
    }
  }

  return auditResult;
}

function escapeEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inferSmtpHostFromEmail(email: string): string {
  const domain = String(email || '').split('@')[1]?.toLowerCase().trim() || '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') return 'smtp.gmail.com';
  if (domain === 'outlook.com' || domain === 'hotmail.com' || domain === 'live.com') {
    return 'smtp.office365.com';
  }
  if (domain === 'yahoo.com' || domain === 'yahoo.co.id') return 'smtp.mail.yahoo.com';
  return '';
}

function parseFromHeader(rawFrom: string, fallbackEmail: string): { email: string; name: string } {
  const trimmed = String(rawFrom || '').trim();
  const angleMatch = trimmed.match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
  if (angleMatch) {
    return {
      name: angleMatch[1].trim() || 'Caruban Core',
      email: angleMatch[2].trim(),
    };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { name: 'Caruban Core', email: trimmed };
  }
  return { name: 'Caruban Core', email: fallbackEmail };
}

function resolveWorkerEmailConfig(env: SecurityIntegrationsEnv) {
  const user = String(env.SMTP_USER || '').trim();
  const host = String(env.SMTP_HOST || '').trim() || inferSmtpHostFromEmail(user);
  const rawPass = String(env.SMTP_PASS || '').trim();
  const pass = host.toLowerCase().includes('gmail') ? rawPass.replace(/\s+/g, '') : rawPass;
  const rawPort = Number(env.SMTP_PORT || '');
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 465;
  const rawSecure = String(env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = rawSecure === 'true' ? true : rawSecure === 'false' ? false : port === 465;
  const from = String(env.SMTP_FROM || '').trim() || (user ? `"Caruban Core" <${user}>` : '');
  const replyTo = String(env.SMTP_REPLY_TO || '').trim();

  const missingFields: string[] = [];
  if (!host) missingFields.push('SMTP_HOST');
  if (!user) missingFields.push('SMTP_USER');
  if (!pass) missingFields.push('SMTP_PASS');

  const resendApiKey = String(env.RESEND_API_KEY || '').trim();
  const brevoApiKey = String(env.BREVO_API_KEY || '').trim();
  const smtpEnvComplete = missingFields.length === 0;

  let emailProvider: 'resend' | 'brevo' | 'smtp_node_only' | 'none' = 'none';
  if (resendApiKey) emailProvider = 'resend';
  else if (brevoApiKey) emailProvider = 'brevo';
  else if (smtpEnvComplete) emailProvider = 'smtp_node_only';

  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    replyTo,
    missingFields,
    resendApiKey,
    brevoApiKey,
    smtpEnvComplete,
    emailProvider,
    configured: Boolean(resendApiKey || brevoApiKey || smtpEnvComplete),
  };
}

async function sendEmailViaWorkerProvider(
  cfg: ReturnType<typeof resolveWorkerEmailConfig>,
  payload: { to: string; subject: string; text: string; html: string }
): Promise<{ ok: boolean; provider?: 'resend' | 'brevo'; messageId?: string; error?: string }> {
  if (cfg.resendApiKey) {
    const sender = cfg.from || 'Caruban Core <onboarding@resend.dev>';
    const body: Record<string, unknown> = {
      from: sender,
      to: [payload.to],
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    };
    if (cfg.replyTo) body.reply_to = cfg.replyTo;
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, any>;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data?.message || data?.error || `Resend HTTP ${resp.status}`),
      };
    }
    return { ok: true, provider: 'resend', messageId: String(data?.id || '') };
  }

  if (cfg.brevoApiKey) {
    const senderParsed = parseFromHeader(cfg.from, cfg.user);
    if (!senderParsed.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderParsed.email)) {
      return {
        ok: false,
        error: 'SMTP_FROM atau SMTP_USER berisi email pengirim wajib diisi untuk Brevo.',
      };
    }
    const body: Record<string, unknown> = {
      sender: senderParsed,
      to: [{ email: payload.to }],
      subject: payload.subject,
      textContent: payload.text,
      htmlContent: payload.html,
    };
    if (cfg.replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.replyTo)) {
      body.replyTo = { email: cfg.replyTo };
    }
    const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': cfg.brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, any>;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data?.message || data?.code || `Brevo HTTP ${resp.status}`),
      };
    }
    return { ok: true, provider: 'brevo', messageId: String(data?.messageId || '') };
  }

  return {
    ok: false,
    error: cfg.smtpEnvComplete
      ? 'Pengiriman TCP SMTP langsung (Nodemailer) aktif pada server Node/Express. Pada Cloudflare Workers, tambahkan RESEND_API_KEY atau BREVO_API_KEY sebagai relay HTTPS.'
      : `Konfigurasi email server belum lengkap. Variabel yang masih kosong: ${cfg.missingFields.join(', ')}.`,
  };
}

/**
 * Handles all `/api/security/*`, `/api/system/integrations-status`, `/api/system/smtp-*`,
 * and `/api/notifications/send-email` routes on Cloudflare Workers.
 * Returns `null` if the pathname is not handled here.
 */
export async function handleWorkerSecurityRoute(
  request: Request,
  url: URL,
  db: D1DatabaseLike | undefined,
  env: SecurityIntegrationsEnv,
  firebaseDefaults: { projectId?: string; apiKey?: string; firestoreDatabaseId?: string },
  requireAuthFn: SecurityRequireAuthFn,
  isCallerAdminFn: (user: SecurityWorkerUser) => boolean
): Promise<Response | null> {
  const { pathname } = url;
  const isSecurityRoute = pathname.startsWith('/api/security/');
  const isIntegrationsRoute = pathname === '/api/system/integrations-status';
  const isSmtpVerifyRoute = pathname === '/api/system/smtp-verify';
  const isSmtpTestRoute = pathname === '/api/system/smtp-test';
  const isSendEmailRoute = pathname === '/api/notifications/send-email';

  if (
    !isSecurityRoute &&
    !isIntegrationsRoute &&
    !isSmtpVerifyRoute &&
    !isSmtpTestRoute &&
    !isSendEmailRoute
  ) {
    return null;
  }

  const method = request.method.toUpperCase();

  // All routes require authentication; security & system routes additionally require admin/developer
  const auth = await requireAuthFn(request);
  if ('response' in auth) return auth.response;

  // Authenticated notification email endpoint (available to signed-in users, matching Express)
  if (isSendEmailRoute && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const cleanEmail = String(body.toEmail || '').trim().slice(0, 200);
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return jsonResponse({ error: 'Alamat email tujuan tidak valid.' }, 400);
      }

      const cleanStatus = String(body.statusTag || 'INFORMASI').trim().slice(0, 40);
      const cleanLetterNumber = String(body.letterNumber || '-').trim().slice(0, 160);
      const cleanPerihal = String(body.perihal || '-').trim().slice(0, 300);
      const cleanApplicant = String(body.applicantName || 'Pengaju Surat').trim().slice(0, 160);
      const cleanReason = String(body.reason || 'Sesuai Pedoman Administrasi IPNU-IPPNU')
        .trim()
        .slice(0, 1500);
      const cleanSubject = String(body.subject || `Notifikasi Peninjauan Surat: ${cleanStatus}`)
        .trim()
        .slice(0, 220);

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

      const emailCfg = resolveWorkerEmailConfig(env);
      let smtpErrorReason = '';
      if (emailCfg.resendApiKey || emailCfg.brevoApiKey) {
        const htmlBody = `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
            <h2 style="margin:0 0 12px;color:#0f766e;">Pemberitahuan Peninjauan Surat</h2>
            <p style="margin:0 0 16px;">Assalamu'alaikum Wr. Wb., Yth. <strong>${escapeEmailHtml(cleanApplicant)}</strong>,</p>
            <table style="width:100%;border-collapse:collapse;background:#f8fafc;border-radius:8px;overflow:hidden;font-size:14px;">
              <tr><td style="padding:8px 12px;font-weight:bold;width:140px;">Nomor Surat</td><td style="padding:8px 12px;">${escapeEmailHtml(cleanLetterNumber)}</td></tr>
              <tr><td style="padding:8px 12px;font-weight:bold;">Perihal</td><td style="padding:8px 12px;">${escapeEmailHtml(cleanPerihal)}</td></tr>
              <tr><td style="padding:8px 12px;font-weight:bold;">Status</td><td style="padding:8px 12px;"><strong>${escapeEmailHtml(cleanStatus)}</strong></td></tr>
              <tr><td style="padding:8px 12px;font-weight:bold;">Catatan</td><td style="padding:8px 12px;">${escapeEmailHtml(cleanReason)}</td></tr>
            </table>
            <p style="margin:18px 0 0;font-size:12px;color:#475569;">Dikirim otomatis oleh Sekretariat PC IPNU-IPPNU Kabupaten Cirebon.</p>
          </div>
        `;
        const sendRes = await sendEmailViaWorkerProvider(emailCfg, {
          to: cleanEmail,
          subject: cleanSubject,
          text: textBody,
          html: htmlBody,
        });
        if (sendRes.ok) {
          return jsonResponse({
            success: true,
            emailSent: true,
            mode: sendRes.provider,
            messageId: sendRes.messageId,
            mailtoUrl,
            message: `Email notifikasi berhasil dikirim melalui ${sendRes.provider.toUpperCase()}.`,
            emailLog,
          });
        }
        smtpErrorReason = sendRes.error;
      } else if (emailCfg.smtpEnvComplete) {
        smtpErrorReason =
          'Server Worker membutuhkan RESEND_API_KEY atau BREVO_API_KEY (TCP SMTP langsung hanya berjalan di Node/Express).';
      }

      return jsonResponse({
        success: true,
        emailSent: false,
        mode: 'mailto_fallback',
        mailtoUrl,
        ...(smtpErrorReason ? { smtpError: smtpErrorReason } : {}),
        message: smtpErrorReason
          ? `Relay email gagal (${smtpErrorReason}). Gunakan tautan mailto: sebagai fallback.`
          : 'Layanan email otomatis belum aktif di server Worker. Gunakan tautan mailto: untuk mengirim manual.',
        emailLog,
      });
    } catch (err: any) {
      return jsonResponse(
        { error: err?.message || 'Gagal memproses notifikasi email.' },
        500
      );
    }
  }

  if (!isCallerAdminFn(auth.user)) {
    return jsonResponse(
      { ok: false, error: 'Akses ditolak. Hanya administrator/developer yang diizinkan.' },
      403
    );
  }

  if (isIntegrationsRoute && method === 'GET') {
    const geminiKey = String(env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY || '').trim();
    const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
    const emailCfg = resolveWorkerEmailConfig(env);
    const whatsappGatewayConfigured = Boolean(
      String(env.WHATSAPP_API_URL || '').trim() && String(env.WHATSAPP_API_TOKEN || '').trim()
    );
    const whatsappProvider = String(env.WHATSAPP_PROVIDER || 'generic').trim().toLowerCase();
    const cloudinaryConfigured = Boolean(
      String(env.CLOUDINARY_CLOUD_NAME || '').trim() &&
        String(env.CLOUDINARY_API_KEY || '').trim() &&
        String(env.CLOUDINARY_API_SECRET || '').trim()
    );
    const googleCalendarOAuthConfigured = Boolean(
      String(env.GOOGLE_CALENDAR_CLIENT_ID || env.GOOGLE_CLIENT_ID || '').trim()
    );
    const googleMapsKeyConfigured = Boolean(String(env.VITE_GOOGLE_MAPS_API_KEY || '').trim());
    const projectId = String(env.FIREBASE_PROJECT_ID || firebaseDefaults.projectId || '').trim();
    const apiKey = String(env.FIREBASE_API_KEY || firebaseDefaults.apiKey || '').trim();

    return jsonResponse({
      geminiConfigured,
      smtpConfigured: emailCfg.configured,
      smtpHost: emailCfg.host || null,
      smtpPort: emailCfg.port,
      smtpSecure: emailCfg.secure,
      smtpFrom: emailCfg.configured ? emailCfg.from || null : null,
      smtpMissingFields: emailCfg.resendApiKey || emailCfg.brevoApiKey ? [] : emailCfg.missingFields,
      emailProvider: emailCfg.emailProvider,
      whatsappGatewayConfigured,
      whatsappProvider,
      cloudinaryConfigured,
      googleCalendarOAuthConfigured,
      googleMapsKeyConfigured,
      mediaStorageMode: cloudinaryConfigured ? 'cloudinary' : db ? 'persistent_disk' : 'ephemeral_tmp',
      publicVerifyRestReady: Boolean(projectId && apiKey),
    });
  }

  if (isSmtpVerifyRoute && method === 'POST') {
    const emailCfg = resolveWorkerEmailConfig(env);
    if (emailCfg.resendApiKey || emailCfg.brevoApiKey) {
      const provider = emailCfg.resendApiKey ? 'resend' : 'brevo';
      return jsonResponse({
        ok: true,
        verified: true,
        provider,
        host: provider === 'resend' ? 'api.resend.com' : 'api.brevo.com',
        port: 443,
        secure: true,
        from: emailCfg.from || (provider === 'resend' ? 'onboarding@resend.dev' : null),
        missingFields: [],
        message: `Relay HTTPS email (${provider.toUpperCase()}) terkonfigurasi dan siap mengirim dari Cloudflare Workers.`,
      });
    }
    if (emailCfg.smtpEnvComplete) {
      return jsonResponse(
        {
          ok: false,
          verified: false,
          provider: 'smtp_node_only',
          host: emailCfg.host,
          port: emailCfg.port,
          secure: emailCfg.secure,
          from: emailCfg.from || null,
          missingFields: [],
          message:
            'Variabel SMTP sudah lengkap untuk server Node/Express (Nodemailer). Karena deployment ini berjalan di Cloudflare Workers tanpa soket TCP SMTP langsung, tambahkan RESEND_API_KEY atau BREVO_API_KEY agar pengiriman otomatis aktif.',
        },
        200
      );
    }
    return jsonResponse(
      {
        ok: false,
        verified: false,
        provider: 'none',
        host: emailCfg.host || null,
        port: emailCfg.port,
        secure: emailCfg.secure,
        from: emailCfg.from || null,
        missingFields: emailCfg.missingFields,
        message: `Konfigurasi SMTP belum lengkap. Variabel server yang masih kosong: ${emailCfg.missingFields.join(', ')} (atau tambahkan RESEND_API_KEY / BREVO_API_KEY untuk Cloudflare Workers).`,
      },
      400
    );
  }

  if (isSmtpTestRoute && method === 'POST') {
    const body = await readJsonBody(request);
    const cleanEmail = String(body.toEmail || '').trim().slice(0, 200);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return jsonResponse(
        { ok: false, emailSent: false, error: 'Alamat email tujuan tidak valid.' },
        400
      );
    }
    const emailCfg = resolveWorkerEmailConfig(env);
    if (!emailCfg.resendApiKey && !emailCfg.brevoApiKey) {
      const errorMsg = emailCfg.smtpEnvComplete
        ? 'Variabel SMTP terdeteksi, namun Cloudflare Workers memerlukan relay HTTPS (RESEND_API_KEY atau BREVO_API_KEY) untuk mengirim email langsung.'
        : `Konfigurasi email belum lengkap. Atur variabel server: ${emailCfg.missingFields.join(', ')} (atau RESEND_API_KEY / BREVO_API_KEY).`;
      return jsonResponse(
        {
          ok: false,
          emailSent: false,
          provider: emailCfg.emailProvider,
          missingFields: emailCfg.missingFields,
          error: errorMsg,
        },
        400
      );
    }

    const sentAt = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    const sendRes = await sendEmailViaWorkerProvider(emailCfg, {
      to: cleanEmail,
      subject: '[Uji Coba] Konfigurasi Email Caruban Core',
      text: `Assalamu'alaikum Wr. Wb.,\n\nIni adalah email uji coba dari Caruban Core melalui relay ${emailCfg.emailProvider.toUpperCase()}.\nWaktu kirim: ${sentAt} WIB.`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
          <h2 style="margin:0 0 10px;color:#059669;">Uji Coba Email Berhasil</h2>
          <p style="margin:0 0 12px;font-size:14px;">Assalamu'alaikum Wr. Wb., konfigurasi email pada server <strong>Caruban Core</strong> (${escapeEmailHtml(emailCfg.emailProvider.toUpperCase())}) aktif dan siap mengirim notifikasi resmi.</p>
          <p style="margin:0;font-size:12px;color:#475569;">Waktu: ${escapeEmailHtml(sentAt)} WIB</p>
        </div>
      `,
    });

    if (!sendRes.ok) {
      return jsonResponse(
        {
          ok: false,
          emailSent: false,
          error: `Gagal mengirim email uji coba: ${sendRes.error}`,
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      emailSent: true,
      provider: sendRes.provider,
      to: cleanEmail,
      from: emailCfg.from || null,
      messageId: sendRes.messageId,
      message: `Email uji coba berhasil dikirim ke ${cleanEmail} via ${sendRes.provider.toUpperCase()}.`,
    });
  }

  // Deep audit reads Firestore directly using the caller's Bearer token
  if (pathname === '/api/security/deep-audit' && method === 'GET') {
    const authHeader = request.headers.get('authorization') || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const idToken = tokenMatch ? tokenMatch[1].trim() : '';
    const projectId = String(env.FIREBASE_PROJECT_ID || firebaseDefaults.projectId || '').trim();
    const apiKey = String(env.FIREBASE_API_KEY || firebaseDefaults.apiKey || '').trim();
    const databaseId = String(firebaseDefaults.firestoreDatabaseId || '(default)').trim();
    if (!projectId || !idToken) {
      return jsonResponse({ ok: false, error: 'Konfigurasi audit Firestore belum tersedia.' }, 503);
    }
    try {
      const result = await runFirestoreDeepAudit(projectId, databaseId, idToken, apiKey || undefined);
      return jsonResponse(result);
    } catch (err: any) {
      return jsonResponse(
        { ok: false, error: err?.message || 'Gagal melakukan deep audit enkripsi.' },
        500
      );
    }
  }

  if (!db) {
    return jsonResponse(
      { ok: false, error: 'Database keamanan WAF (D1) belum terhubung pada server.' },
      503
    );
  }

  try {
    await ensureSecurityTables(db);
  } catch (err) {
    console.error('Security WAF D1 schema init error:', err);
    return jsonResponse(
      { ok: false, error: 'Gagal menyiapkan penyimpanan keamanan WAF di server.' },
      500
    );
  }

  // 1. GET /api/security/waf-stats
  if (pathname === '/api/security/waf-stats' && method === 'GET') {
    try {
      const stats = await buildWafStats(db);
      return jsonResponse(stats);
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal memuat statistik WAF.' }, 500);
    }
  }

  // 2. POST /api/security/toggle-shield
  if (pathname === '/api/security/toggle-shield' && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const mode = normalizeDefenseMode(body.mode);
      if (!mode) {
        return jsonResponse(
          { ok: false, error: 'Mode tidak valid. Pilihan: normal, high_alert, under_attack' },
          400
        );
      }
      await db
        .prepare(`UPDATE waf_state SET defense_mode = ?, updated_at = ? WHERE id = 'global'`)
        .bind(mode, new Date().toISOString())
        .run();
      getIsolateState(db).defenseMode = mode;
      const stats = await buildWafStats(db);
      return jsonResponse({ success: true, mode, stats });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal mengubah mode pertahanan WAF.' }, 500);
    }
  }

  // 3. POST /api/security/ban-ip
  if (pathname === '/api/security/ban-ip' && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const rawIp = String(body.ip || '').trim();
      const rawReason = String(body.reason || 'Pemblokiran manual oleh administrator')
        .replace(/[\r\n\t<>]/g, ' ')
        .trim()
        .slice(0, 180);
      const durationMinutes = Math.min(
        1440,
        Math.max(1, Math.round(Number(body.durationMinutes) || 60))
      );

      if (!isValidIpAddress(rawIp)) {
        return jsonResponse(
          { ok: false, error: 'Format alamat IP tidak valid (contoh: 203.0.113.10).' },
          400
        );
      }
      if (rawIp === '127.0.0.1' || rawIp === '::1') {
        return jsonResponse(
          { ok: false, error: 'Alamat IP loopback server tidak dapat diblokir.' },
          400
        );
      }

      const now = Date.now();
      const reason = rawReason || 'Pemblokiran manual oleh administrator';
      await db
        .prepare(
          `INSERT INTO waf_banned_ips (ip, reason, banned_at, ban_expires_at, attack_count)
           VALUES (?, ?, ?, ?, 1)
           ON CONFLICT(ip) DO UPDATE SET
             reason = excluded.reason,
             banned_at = excluded.banned_at,
             ban_expires_at = excluded.ban_expires_at,
             attack_count = waf_banned_ips.attack_count + 1`
        )
        .bind(rawIp, reason, now, now + durationMinutes * 60 * 1000)
        .run();

      await recordWafEvent(db, {
        ip: rawIp,
        path: '/admin/manual-ban',
        method: 'ADMIN',
        reason: `MANUAL_BAN: ${reason}`,
        userAgent: 'Admin Security Panel',
        severity: 'MEDIUM',
      });

      getIsolateState(db).bansCachedAt = 0;
      const stats = await buildWafStats(db);
      return jsonResponse({ success: true, ip: rawIp, durationMinutes, stats });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal memblokir alamat IP.' }, 500);
    }
  }

  // 4. POST /api/security/unban-ip
  if (pathname === '/api/security/unban-ip' && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const rawIp = String(body.ip || '').trim();
      if (!rawIp) {
        return jsonResponse({ ok: false, error: 'Alamat IP wajib diisi.' }, 400);
      }
      const delRes = await db
        .prepare(`DELETE FROM waf_banned_ips WHERE ip = ?`)
        .bind(rawIp)
        .run();
      const isolate = getIsolateState(db);
      isolate.cachedBans.delete(rawIp);
      isolate.bansCachedAt = 0;
      const stats = await buildWafStats(db);
      return jsonResponse({
        success: delRes.meta?.changes !== undefined ? delRes.meta.changes > 0 : true,
        ip: rawIp,
        stats,
      });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal memulihkan alamat IP.' }, 500);
    }
  }

  // 5. POST /api/security/reset-stats
  if (pathname === '/api/security/reset-stats' && method === 'POST') {
    try {
      const isolate = getIsolateState(db);
      isolate.pendingRequests = 0;
      isolate.rateMap.clear();
      await db
        .prepare(
          `UPDATE waf_state
           SET total_requests = 0,
               total_attacks = 0,
               total_flood = 0,
               total_probes = 0,
               total_bruteforce = 0,
               updated_at = ?
           WHERE id = 'global'`
        )
        .bind(new Date().toISOString())
        .run();
      await db.prepare(`DELETE FROM waf_events`).run();

      const stats = await buildWafStats(db);
      return jsonResponse({ success: true, stats });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal me-reset statistik WAF.' }, 500);
    }
  }

  return jsonResponse({ ok: false, error: `API route keamanan tidak ditemukan: ${pathname}` }, 404);
}
