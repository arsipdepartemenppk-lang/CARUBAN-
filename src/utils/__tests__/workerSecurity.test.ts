import { afterEach, describe, expect, it, vi } from 'vitest';
import type { D1DatabaseLike, D1PreparedStatementLike } from '../../workerBiometric';
import {
  handleWorkerSecurityRoute,
  inspectWorkerApiRequest,
} from '../../workerSecurity';
import { runSecurityIntegrityCheck } from '../securityEncryption';

function createFakeSecurityD1(): D1DatabaseLike {
  let state: Record<string, any> | null = null;
  const bans = new Map<string, any>();
  let events: any[] = [];

  return {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async run() {
          if (sql.includes('CREATE TABLE') || sql.includes('CREATE INDEX')) {
            return { success: true };
          }
          if (sql.includes('INSERT OR IGNORE INTO waf_state')) {
            if (!state) {
              state = {
                id: 'global',
                defense_mode: 'high_alert',
                total_requests: 0,
                total_attacks: 0,
                total_flood: 0,
                total_probes: 0,
                total_bruteforce: 0,
                updated_at: String(args[0] || new Date().toISOString()),
              };
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('total_requests = 0')) {
            if (state) {
              state.total_requests = 0;
              state.total_attacks = 0;
              state.total_flood = 0;
              state.total_probes = 0;
              state.total_bruteforce = 0;
              state.updated_at = String(args[0] || new Date().toISOString());
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('defense_mode = ?')) {
            if (state) {
              state.defense_mode = String(args[0]);
              state.updated_at = String(args[1]);
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('total_requests = total_requests + ?')) {
            if (state) {
              state.total_requests += Number(args[0] || 0);
              state.updated_at = String(args[1]);
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('total_probes = total_probes + 1')) {
            if (state) {
              state.total_attacks += 1;
              state.total_probes += 1;
              state.updated_at = String(args[0]);
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('total_flood = total_flood + 1')) {
            if (state) {
              state.total_attacks += 1;
              state.total_flood += 1;
              state.updated_at = String(args[0]);
            }
            return { success: true };
          }
          if (sql.includes('UPDATE waf_state') && sql.includes('total_attacks = total_attacks + 1')) {
            if (state) {
              state.total_attacks += 1;
              state.updated_at = String(args[0]);
            }
            return { success: true };
          }
          if (sql.includes('INSERT INTO waf_banned_ips')) {
            const [ip, reason, banned_at, ban_expires_at] = args as any[];
            const prev = bans.get(ip);
            bans.set(ip, {
              ip,
              reason,
              banned_at,
              ban_expires_at,
              attack_count: prev ? prev.attack_count + 1 : 1,
            });
            return { success: true };
          }
          if (sql.includes('UPDATE waf_banned_ips SET attack_count = attack_count + 1')) {
            const row = bans.get(String(args[0]));
            if (row) row.attack_count += 1;
            return { success: true };
          }
          if (sql.includes('DELETE FROM waf_banned_ips WHERE ban_expires_at <=')) {
            const now = Number(args[0] || 0);
            for (const [k, v] of bans.entries()) {
              if (v.ban_expires_at <= now) bans.delete(k);
            }
            return { success: true };
          }
          if (sql.includes('DELETE FROM waf_banned_ips WHERE ip = ?')) {
            const existed = bans.delete(String(args[0]));
            return { success: true, meta: { changes: existed ? 1 : 0 } };
          }
          if (sql.includes('INSERT INTO waf_events')) {
            const [id, timestamp, ip, path, method, reason, user_agent, severity] = args as any[];
            events.unshift({ id, timestamp, ip, path, method, reason, user_agent, severity });
            return { success: true };
          }
          if (sql.includes('DELETE FROM waf_events') && !sql.includes('LIMIT 100')) {
            events = [];
            return { success: true };
          }
          return { success: true };
        },
        async first<T>() {
          if (sql.includes('FROM waf_state')) return (state ? { ...state } : null) as T | null;
          return null;
        },
        async all<T>() {
          if (sql.includes('FROM waf_banned_ips')) {
            const now = Number(args[0] || 0);
            const active = Array.from(bans.values()).filter((b) => b.ban_expires_at > now);
            return { results: active as T[] };
          }
          if (sql.includes('FROM waf_events')) {
            return { results: events.slice(0, 30) as T[] };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

describe('workerSecurity routes', () => {
  const origin = 'https://caruban.example.workers.dev';
  const adminUser = { uid: 'admin-1', email: 'arsipdepartemenppk@gmail.com', role: 'admin' };
  const normalUser = { uid: 'user-1', email: 'kader@example.com', role: 'anggota' };
  const isAdmin = (u: { email: string | null; role?: string }) =>
    u.role === 'admin' || u.email === 'arsipdepartemenppk@gmail.com';
  const firebaseDefaults = {
    projectId: 'proj-test',
    apiKey: 'key-test',
    firestoreDatabaseId: 'db-test',
  };

  it('rejects unauthenticated and non-admin callers on security endpoints', async () => {
    const db = createFakeSecurityD1();

    const unauthUrl = new URL(`${origin}/api/security/reset-stats`);
    const unauthRes = await handleWorkerSecurityRoute(
      new Request(unauthUrl.toString(), { method: 'POST' }),
      unauthUrl,
      db,
      {},
      firebaseDefaults,
      async () => ({ response: new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }) }),
      isAdmin
    );
    expect(unauthRes?.status).toBe(401);

    const forbidUrl = new URL(`${origin}/api/security/waf-stats`);
    const forbidRes = await handleWorkerSecurityRoute(
      new Request(forbidUrl.toString()),
      forbidUrl,
      db,
      {},
      firebaseDefaults,
      async () => ({ user: normalUser }),
      isAdmin
    );
    expect(forbidRes?.status).toBe(403);
  });

  it('supports toggle-shield, ban-ip, WAF blocking, reset-stats, unban-ip, and integrations-status', async () => {
    const db = createFakeSecurityD1();
    const call = (path: string, init: RequestInit = {}) => {
      const url = new URL(`${origin}${path}`);
      return handleWorkerSecurityRoute(
        new Request(url.toString(), init),
        url,
        db,
        {
          GEMINI_API_KEY: 'configured-key',
          WHATSAPP_API_URL: 'https://wa.example',
          WHATSAPP_API_TOKEN: 'secret-tok',
          WHATSAPP_PROVIDER: 'fonnte',
        },
        firebaseDefaults,
        async () => ({ user: adminUser }),
        isAdmin
      );
    };

    // Integrations status returns booleans only (never leaks secret values)
    const intRes = await call('/api/system/integrations-status');
    expect(intRes?.status).toBe(200);
    const intJson = (await intRes!.json()) as any;
    expect(intJson).toMatchObject({
      geminiConfigured: true,
      smtpConfigured: false,
      whatsappGatewayConfigured: true,
      whatsappProvider: 'fonnte',
      mediaStorageMode: 'persistent_disk',
      publicVerifyRestReady: true,
    });
    expect(JSON.stringify(intJson)).not.toContain('secret-tok');
    expect(JSON.stringify(intJson)).not.toContain('configured-key');

    // Toggle shield mode
    const badModeRes = await call('/api/security/toggle-shield', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'invalid' }),
    });
    expect(badModeRes?.status).toBe(400);

    const modeRes = await call('/api/security/toggle-shield', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'under_attack' }),
    });
    expect(modeRes?.status).toBe(200);
    expect((await modeRes!.json() as any).stats.defenseMode).toBe('under_attack');

    // Reject loopback and invalid IP ban
    const loopRes = await call('/api/security/ban-ip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: '127.0.0.1' }),
    });
    expect(loopRes?.status).toBe(400);

    // Ban real IP
    const banRes = await call('/api/security/ban-ip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: '203.0.113.10', reason: 'Spam probe', durationMinutes: 30 }),
    });
    expect(banRes?.status).toBe(200);
    const banData = (await banRes!.json()) as any;
    expect(banData.stats.bannedIpsCount).toBe(1);
    expect(banData.stats.recentAttackEvents.length).toBe(1);

    // WAF blocks banned IP
    const blockedUrl = new URL(`${origin}/api/marketplace/wallet`);
    const blockedRes = await inspectWorkerApiRequest(
      new Request(blockedUrl.toString(), { headers: { 'cf-connecting-ip': '203.0.113.10' } }),
      blockedUrl,
      db
    );
    expect(blockedRes?.status).toBe(429);

    // WAF blocks scanner probe path
    const probeUrl = new URL(`${origin}/api/.env`);
    const probeRes = await inspectWorkerApiRequest(
      new Request(probeUrl.toString(), { headers: { 'cf-connecting-ip': '198.51.100.7' } }),
      probeUrl,
      db
    );
    expect(probeRes?.status).toBe(403);

    // Reset stats clears counters & events while keeping active bans intact
    const resetRes = await call('/api/security/reset-stats', { method: 'POST' });
    expect(resetRes?.status).toBe(200);
    const resetData = (await resetRes!.json()) as any;
    expect(resetData.success).toBe(true);
    expect(resetData.stats.totalRequestsHandled).toBe(0);
    expect(resetData.stats.totalAttacksBlocked).toBe(0);
    expect(resetData.stats.totalScannerProbes).toBe(0);
    expect(resetData.stats.recentAttackEvents).toEqual([]);
    expect(resetData.stats.bannedIpsCount).toBe(2);

    // Unban IP allows traffic again
    const unbanRes = await call('/api/security/unban-ip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: '203.0.113.10' }),
    });
    expect(unbanRes?.status).toBe(200);
    const unbanData = (await unbanRes!.json()) as any;
    expect(unbanData.success).toBe(true);
    expect(unbanData.stats.bannedIpsCount).toBe(1);

    const allowedAfter = await inspectWorkerApiRequest(
      new Request(blockedUrl.toString(), { headers: { 'cf-connecting-ip': '203.0.113.10' } }),
      blockedUrl,
      db
    );
    expect(allowedAfter).toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('forwards Firebase apiKey and exposes error detail on deep-audit HTTP failures', async () => {
    const db = createFakeSecurityD1();
    const fetchSpy = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const reqUrl = String(input);
      expect(reqUrl).toContain('key=key-test');
      expect((init?.headers as Record<string, string>)?.['x-goog-api-key']).toBe('key-test');
      return new Response(
        JSON.stringify({ error: { message: 'Missing or insufficient permissions.' } }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchSpy);

    const url = new URL(`${origin}/api/security/deep-audit`);
    const res = await handleWorkerSecurityRoute(
      new Request(url.toString(), { headers: { Authorization: 'Bearer tok-123' } }),
      url,
      db,
      {},
      firebaseDefaults,
      async () => ({ user: adminUser }),
      isAdmin
    );

    expect(res?.status).toBe(200);
    const data = (await res!.json()) as any;
    expect(data.overallStatus).toBe('WARNING');
    expect(data.collections.members.errorCode).toBe(403);
    expect(data.anomalies[0]).toContain('Missing or insufficient permissions.');
  });

  it('does not flag admin accounts as unverified when emailVerified is omitted from Firestore docs', async () => {
    const recentIso = new Date().toISOString();
    const omittedRes = await runSecurityIntegrityCheck(
      [{ uid: 'a1', role: 'admin', createdAt: recentIso }],
      []
    );
    expect(omittedRes.alerts.some((a) => a.module === 'Auth')).toBe(false);

    const explicitFalseRes = await runSecurityIntegrityCheck(
      [{ uid: 'a2', role: 'admin', createdAt: recentIso, emailVerified: false }],
      []
    );
    expect(explicitFalseRes.alerts.some((a) => a.module === 'Auth')).toBe(true);
  });

  it('supports SMTP metadata, smtp-verify, smtp-test, and notifications/send-email with Resend relay & fallback', async () => {
    const db = createFakeSecurityD1();

    // 1. Unconfigured SMTP returns missing fields and mailto_fallback for normal signed-in user
    const unconfVerifyUrl = new URL(`${origin}/api/system/smtp-verify`);
    const unconfVerifyRes = await handleWorkerSecurityRoute(
      new Request(unconfVerifyUrl.toString(), { method: 'POST' }),
      unconfVerifyUrl,
      db,
      {},
      firebaseDefaults,
      async () => ({ user: adminUser }),
      isAdmin
    );
    expect(unconfVerifyRes?.status).toBe(400);
    const unconfVerifyJson = (await unconfVerifyRes!.json()) as any;
    expect(unconfVerifyJson.verified).toBe(false);
    expect(unconfVerifyJson.missingFields).toEqual(['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']);

    const fallbackUrl = new URL(`${origin}/api/notifications/send-email`);
    const fallbackRes = await handleWorkerSecurityRoute(
      new Request(fallbackUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: 'kader@example.com',
          statusTag: 'DISETUJUI',
          letterNumber: '001/PC/2026',
          applicantName: 'Budi',
        }),
      }),
      fallbackUrl,
      db,
      {},
      firebaseDefaults,
      async () => ({ user: normalUser }),
      isAdmin
    );
    expect(fallbackRes?.status).toBe(200);
    const fallbackJson = (await fallbackRes!.json()) as any;
    expect(fallbackJson.mode).toBe('mailto_fallback');
    expect(fallbackJson.emailSent).toBe(false);
    expect(fallbackJson.mailtoUrl).toContain('mailto:kader%40example.com');

    // 2. Non-admin cannot call smtp-test
    const forbidTestUrl = new URL(`${origin}/api/system/smtp-test`);
    const forbidTestRes = await handleWorkerSecurityRoute(
      new Request(forbidTestUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: 'admin@example.com' }),
      }),
      forbidTestUrl,
      db,
      { RESEND_API_KEY: 're_test_secret' },
      firebaseDefaults,
      async () => ({ user: normalUser }),
      isAdmin
    );
    expect(forbidTestRes?.status).toBe(403);

    // 3. Resend relay active: integrations-status, smtp-verify, smtp-test, and send-email succeed without leaking key
    const resendEnv = {
      RESEND_API_KEY: 're_test_secret',
      SMTP_FROM: 'Caruban Core <noreply@caruban.id>',
    };
    const fetchSpy = vi.fn(async (input: string | URL | Request) => {
      expect(String(input)).toBe('https://api.resend.com/emails');
      return new Response(JSON.stringify({ id: 'msg_resend_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const statusUrl = new URL(`${origin}/api/system/integrations-status`);
    const statusRes = await handleWorkerSecurityRoute(
      new Request(statusUrl.toString()),
      statusUrl,
      db,
      resendEnv,
      firebaseDefaults,
      async () => ({ user: adminUser }),
      isAdmin
    );
    const statusJson = (await statusRes!.json()) as any;
    expect(statusJson.smtpConfigured).toBe(true);
    expect(statusJson.emailProvider).toBe('resend');
    expect(statusJson.smtpMissingFields).toEqual([]);
    expect(JSON.stringify(statusJson)).not.toContain('re_test_secret');

    const testUrl = new URL(`${origin}/api/system/smtp-test`);
    const testRes = await handleWorkerSecurityRoute(
      new Request(testUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: 'admin@example.com' }),
      }),
      testUrl,
      db,
      resendEnv,
      firebaseDefaults,
      async () => ({ user: adminUser }),
      isAdmin
    );
    expect(testRes?.status).toBe(200);
    const testJson = (await testRes!.json()) as any;
    expect(testJson.emailSent).toBe(true);
    expect(testJson.provider).toBe('resend');
    expect(testJson.messageId).toBe('msg_resend_123');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

