import { describe, expect, it } from 'vitest';
import {
  derEcdsaToP1363,
  handleWorkerBiometricRoute,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from '../../workerBiometric';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function p1363ToDer(sig: Uint8Array): Uint8Array {
  const half = sig.byteLength / 2;
  const encodeInt = (part: Uint8Array): number[] => {
    let i = 0;
    while (i < part.length - 1 && part[i] === 0) i++;
    const trimmed = Array.from(part.subarray(i));
    if (trimmed[0] & 0x80) trimmed.unshift(0);
    return [0x02, trimmed.length, ...trimmed];
  };
  const rDer = encodeInt(sig.subarray(0, half));
  const sDer = encodeInt(sig.subarray(half));
  const body = [...rDer, ...sDer];
  return new Uint8Array([0x30, body.length, ...body]);
}

function createFakeD1(): D1DatabaseLike {
  const creds = new Map<string, any>();
  const faces = new Map<string, any>();
  const challenges = new Map<string, any>();
  const attempts = new Map<string, any>();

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
          if (sql.includes('DELETE FROM biometric_challenges')) {
            const cutoff = Number(args[0] || 0);
            for (const [k, v] of challenges.entries()) {
              if (v.expires_at < cutoff || v.used === 1) challenges.delete(k);
            }
            return { success: true };
          }
          if (sql.includes('INSERT INTO biometric_challenges')) {
            if (sql.includes("'register'")) {
              const [challenge, uid, email_lower, rp_id, expires_at] = args as any[];
              challenges.set(challenge, { challenge, kind: 'register', uid, email_lower, rp_id, expires_at, used: 0 });
            } else {
              const [challenge, email_lower, rp_id, expires_at] = args as any[];
              challenges.set(challenge, { challenge, kind: 'login', uid: null, email_lower, rp_id, expires_at, used: 0 });
            }
            return { success: true };
          }
          if (sql.includes('UPDATE biometric_challenges SET used = 1')) {
            const row = challenges.get(String(args[0]));
            if (row) row.used = 1;
            return { success: true };
          }
          if (sql.includes('INSERT INTO biometric_credentials')) {
            const [credential_id, uid, email_lower, public_key_spki, algorithm, label, rp_id, created_at] =
              args as any[];
            creds.set(credential_id, {
              credential_id,
              uid,
              email_lower,
              public_key_spki,
              algorithm,
              sign_count: 0,
              label,
              rp_id,
              created_at,
              last_used_at: null,
            });
            return { success: true };
          }
          if (sql.includes('UPDATE biometric_credentials SET sign_count')) {
            const [sign_count, last_used_at, credential_id] = args as any[];
            const row = creds.get(credential_id);
            if (row) {
              row.sign_count = sign_count;
              row.last_used_at = last_used_at;
            }
            return { success: true };
          }
          if (sql.includes('DELETE FROM biometric_credentials')) {
            const [credential_id, uid] = args as any[];
            const row = creds.get(credential_id);
            if (row && row.uid === uid) creds.delete(credential_id);
            return { success: true };
          }
          if (sql.includes('INSERT INTO biometric_face_templates')) {
            const [uid, email_lower, descriptor_json, enrolled_at, updated_at] = args as any[];
            faces.set(uid, { uid, email_lower, descriptor_json, enrolled_at, updated_at });
            return { success: true };
          }
          if (sql.includes('DELETE FROM biometric_face_templates')) {
            faces.delete(String(args[0]));
            return { success: true };
          }
          if (sql.includes('INSERT INTO biometric_face_attempts')) {
            const [throttle_key, count, locked_until] = args as any[];
            attempts.set(throttle_key, { throttle_key, count, locked_until });
            return { success: true };
          }
          if (sql.includes('DELETE FROM biometric_face_attempts')) {
            attempts.delete(String(args[0]));
            return { success: true };
          }
          return { success: true };
        },
        async first<T>() {
          if (sql.includes('FROM biometric_face_templates WHERE email_lower = ?')) {
            for (const row of faces.values()) {
              if (row.email_lower === args[0]) return row as T;
            }
            return null;
          }
          if (sql.includes('FROM biometric_face_templates WHERE uid = ?')) {
            return (faces.get(String(args[0])) || null) as T | null;
          }
          if (sql.includes('FROM biometric_challenges WHERE challenge = ?')) {
            const row = challenges.get(String(args[0]));
            if (!row) return null;
            if (sql.includes("kind = 'register'") && row.kind !== 'register') return null;
            if (sql.includes("kind = 'login'") && row.kind !== 'login') return null;
            return row as T;
          }
          if (sql.includes('FROM biometric_credentials WHERE credential_id = ?')) {
            return (creds.get(String(args[0])) || null) as T | null;
          }
          if (sql.includes('FROM biometric_face_attempts WHERE throttle_key = ?')) {
            return (attempts.get(String(args[0])) || null) as T | null;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes('FROM biometric_credentials WHERE uid = ?')) {
            return {
              results: Array.from(creds.values()).filter((r) => r.uid === args[0]) as T[],
            };
          }
          if (sql.includes('FROM biometric_credentials WHERE email_lower = ?')) {
            return {
              results: Array.from(creds.values()).filter((r) => r.email_lower === args[0]) as T[],
            };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

describe('workerBiometric routes', () => {
  const origin = 'https://caruban.example.workers.dev';
  const rpId = 'caruban.example.workers.dev';
  const user = { uid: 'uid-123', email: 'pengurus@example.com' };
  const authed = async () => ({ user });

  it('converts DER ECDSA signature to raw IEEE P1363 format accurately', () => {
    const raw = new Uint8Array(64);
    raw[0] = 0x91; // forces leading 0x00 in ASN.1 DER
    raw[31] = 0x05;
    raw[32] = 0x7f;
    raw[63] = 0x42;
    const der = p1363ToDer(raw);
    const roundTripped = derEcdsaToP1363(der, 32);
    expect(roundTripped).not.toBeNull();
    expect(Array.from(roundTripped!)).toEqual(Array.from(raw));
  });

  it('supports full passkey register -> status -> login verify (DER) -> delete flow', async () => {
    const db = createFakeD1();
    const call = (path: string, init: RequestInit = {}) => {
      const url = new URL(`${origin}${path}`);
      return handleWorkerBiometricRoute(new Request(url.toString(), init), url, db, authed);
    };

    // 1) Initial /me
    const meEmpty = await call('/api/auth/biometric/me');
    expect(meEmpty?.status).toBe(200);
    expect(await meEmpty!.json()).toMatchObject({ ok: true, passkeys: [], faceEnabled: false });

    // 2) Register challenge
    const chRes = await call('/api/auth/biometric/register-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ rpId }),
    });
    expect(chRes?.status).toBe(200);
    const chData = (await chRes!.json()) as any;
    expect(chData.ok).toBe(true);
    expect(chData.rpId).toBe(rpId);

    // Generate real Web Crypto P-256 keypair like browser WebAuthn
    const kp = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
    const credentialId = 'cred-abc-123';
    const regClientData = new TextEncoder().encode(
      JSON.stringify({ type: 'webauthn.create', challenge: chData.challenge, origin })
    );

    // 3) Register verify
    const regVerifyRes = await call('/api/auth/biometric/register-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({
        challenge: chData.challenge,
        credentialId,
        clientDataJSON: bytesToBase64Url(regClientData),
        publicKeySpki: bytesToBase64Url(spki),
        algorithm: -7,
        label: 'Android · Caruban Core',
      }),
    });
    expect(regVerifyRes?.status).toBe(200);
    expect(await regVerifyRes!.json()).toMatchObject({ ok: true, credentialId });

    // 4) Replay register challenge should fail
    const replayRes = await call('/api/auth/biometric/register-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({
        challenge: chData.challenge,
        credentialId,
        clientDataJSON: bytesToBase64Url(regClientData),
        publicKeySpki: bytesToBase64Url(spki),
        algorithm: -7,
      }),
    });
    expect(replayRes?.status).toBe(400);

    // 5) Public status reflects passkey
    const statusRes = await call(
      `/api/auth/biometric/status?email=${encodeURIComponent(user.email)}&rpId=${rpId}`
    );
    expect(await statusRes!.json()).toMatchObject({
      ok: true,
      hasPasskey: true,
      hasPasskeyForHost: true,
      passkeyCount: 1,
      hasFace: false,
    });

    // 6) Login challenge + real ASN.1 DER signed assertion
    const loginChRes = await call('/api/auth/biometric/login-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ email: user.email, rpId }),
    });
    const loginCh = (await loginChRes!.json()) as any;
    expect(loginCh.ok).toBe(true);

    const rpHash = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId))
    );
    const authData = new Uint8Array(37);
    authData.set(rpHash, 0);
    authData[32] = 0x05; // UP + UV
    authData[36] = 0x01; // signCount = 1

    const loginClientData = new TextEncoder().encode(
      JSON.stringify({ type: 'webauthn.get', challenge: loginCh.challenge, origin })
    );
    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', loginClientData));
    const signedData = new Uint8Array(authData.byteLength + clientDataHash.byteLength);
    signedData.set(authData, 0);
    signedData.set(clientDataHash, authData.byteLength);

    const p1363Sig = new Uint8Array(
      await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signedData)
    );
    const derSig = p1363ToDer(p1363Sig);

    const loginVerifyRes = await call('/api/auth/biometric/login-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({
        challenge: loginCh.challenge,
        credentialId,
        authenticatorData: bytesToBase64Url(authData),
        clientDataJSON: bytesToBase64Url(loginClientData),
        signature: bytesToBase64Url(derSig),
      }),
    });
    expect(loginVerifyRes?.status).toBe(200);
    expect(await loginVerifyRes!.json()).toMatchObject({
      ok: true,
      verified: true,
      method: 'webauthn',
      email: user.email,
    });

    // 7) Delete passkey
    const delRes = await call(`/api/auth/biometric/passkey/${encodeURIComponent(credentialId)}`, {
      method: 'DELETE',
    });
    expect(delRes?.status).toBe(200);
    const meAfter = await call('/api/auth/biometric/me');
    expect(await meAfter!.json()).toMatchObject({ ok: true, passkeys: [] });
  });

  it('supports face enroll, verify, brute-force throttle, and delete', async () => {
    const db = createFakeD1();
    const call = (path: string, init: RequestInit = {}) => {
      const url = new URL(`${origin}${path}`);
      return handleWorkerBiometricRoute(new Request(url.toString(), init), url, db, authed);
    };

    const enrolled = Array.from({ length: 128 }, (_, i) => (i === 0 ? 1 : 0.05));
    const enrollRes = await call('/api/auth/biometric/face/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptor: enrolled }),
    });
    expect(enrollRes?.status).toBe(200);

    // Matching face succeeds
    const matchRes = await call('/api/auth/biometric/face/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        descriptor: enrolled,
        livenessPassed: true,
      }),
    });
    expect(matchRes?.status).toBe(200);
    expect(await matchRes!.json()).toMatchObject({ ok: true, verified: true, method: 'face' });

    // Non-matching face fails and locks out after 5 failures
    const wrong = Array.from({ length: 128 }, (_, i) => (i === 50 ? 1 : 0));
    for (let i = 0; i < 5; i++) {
      const failRes = await call('/api/auth/biometric/face/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          descriptor: wrong,
          livenessPassed: true,
        }),
      });
      expect(failRes?.status).toBe(401);
    }

    const lockedRes = await call('/api/auth/biometric/face/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        descriptor: enrolled,
        livenessPassed: true,
      }),
    });
    expect(lockedRes?.status).toBe(429);

    // Delete face
    const delRes = await call('/api/auth/biometric/face', { method: 'DELETE' });
    expect(delRes?.status).toBe(200);
  });
});
