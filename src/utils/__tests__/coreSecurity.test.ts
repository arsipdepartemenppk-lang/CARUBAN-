import { describe, it, expect } from 'vitest';
import {
  isPermanentAdminDeveloperEmail,
  isAdminOrDeveloper,
  isPCOrAbove,
  isPKOrAbove,
  isPROrAbove,
  getAllowedOrgTiers,
  normalizeRole,
} from '../rbac';
import {
  generateDynamicAgendaToken,
  verifyDynamicAgendaToken,
  parseAgendaQRPayload,
  getCurrentTimeSlot,
} from '../dynamicQrUtils';
import { escapeHtml, sanitizeMediaUrl } from '../pdfUtils';

describe('RBAC Hierarchy & Permanent Admin Guard', () => {
  it('identifies permanent admin/developer emails case-insensitively', () => {
    expect(isPermanentAdminDeveloperEmail('arsipdepartemenppk@gmail.com')).toBe(true);
    expect(isPermanentAdminDeveloperEmail('  SYIFAUDINA15@GMAIL.COM ')).toBe(true);
    expect(isPermanentAdminDeveloperEmail('member@example.com')).toBe(false);
    expect(isPermanentAdminDeveloperEmail(null)).toBe(false);
  });

  it('enforces tier ordering accurately across admin, PC, PAC, PK, PR, Anggota, user', () => {
    expect(isAdminOrDeveloper('admin')).toBe(true);
    expect(isAdminOrDeveloper('developer')).toBe(true);
    expect(isAdminOrDeveloper('PC')).toBe(false);

    expect(isPCOrAbove('admin')).toBe(true);
    expect(isPCOrAbove('PC')).toBe(true);
    expect(isPCOrAbove('PAC')).toBe(false);

    expect(isPKOrAbove('PAC')).toBe(true);
    expect(isPKOrAbove('PK')).toBe(true);
    expect(isPKOrAbove('PR')).toBe(false);

    expect(isPROrAbove('PR')).toBe(true);
    expect(isPROrAbove('Anggota')).toBe(false);
  });

  it('maps allowed organizational tiers and normalizes unknown roles safely', () => {
    expect(getAllowedOrgTiers('PC')).toEqual(['PC', 'PAC', 'PK', 'PR']);
    expect(getAllowedOrgTiers('PK')).toEqual(['PK', 'PR']);
    expect(getAllowedOrgTiers('Anggota')).toEqual([]);
    expect(normalizeRole('unknown_role')).toBe('user');
  });
});

describe('Dynamic Agenda QR Cryptography & Parsing', () => {
  it('generates and verifies dynamic HMAC tokens within active slot window', () => {
    const agendaId = 'agenda_rapim_2026';
    const interval = 30;
    const nowMs = 1_780_000_000_000;
    const slot = getCurrentTimeSlot(interval, nowMs);
    const token = generateDynamicAgendaToken(agendaId, slot, interval);

    const valid = verifyDynamicAgendaToken(agendaId, token, slot, interval, nowMs);
    expect(valid.status).toBe('valid');
    expect(valid.isAcceptable).toBe(true);
    expect(valid.isDynamic).toBe(true);

    const tampered = verifyDynamicAgendaToken(agendaId, 'DEADBEEF1234', slot, interval, nowMs);
    expect(tampered.status).toBe('invalid');
    expect(tampered.isAcceptable).toBe(false);

    const expired = verifyDynamicAgendaToken(agendaId, token, slot, interval, nowMs + interval * 5 * 1000);
    expect(expired.status).toBe('expired');
    expect(expired.isAcceptable).toBe(false);
  });

  it('accepts static fallback links cleanly and parses both URL & JSON QR payloads', () => {
    const staticCheck = verifyDynamicAgendaToken('agenda_1', undefined, undefined, 30);
    expect(staticCheck.status).toBe('static');
    expect(staticCheck.isAcceptable).toBe(true);

    const urlParsed = parseAgendaQRPayload('https://carubancore.app/presensi/public/ag123?dyn=ABCDEF123456&slot=999&iv=30');
    expect(urlParsed?.agendaId).toBe('ag123');
    expect(urlParsed?.isDynamic).toBe(true);
    expect(urlParsed?.slot).toBe(999);

    const jsonParsed = parseAgendaQRPayload(JSON.stringify({ agendaId: 'ag999', dyn: 'XYZ123', slot: 42, iv: 60 }));
    expect(jsonParsed?.agendaId).toBe('ag999');
    expect(jsonParsed?.intervalSeconds).toBe(60);
  });
});

describe('PDF / Printable Card Sanitization', () => {
  it('escapes HTML meta-characters to neutralize XSS payloads', () => {
    const payload = `<img src=x onerror="alert('xss')"> & 'test'`;
    expect(escapeHtml(payload)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; &amp; &#39;test&#39;'
    );
  });

  it('permits safe http/https/relative/image data URLs and blocks javascript/html URLs', () => {
    expect(sanitizeMediaUrl('https://res.cloudinary.com/demo/image.png')).toBe(
      'https://res.cloudinary.com/demo/image.png'
    );
    expect(sanitizeMediaUrl('/pwa-192x192.png')).toBe('/pwa-192x192.png');
    expect(sanitizeMediaUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(sanitizeMediaUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeMediaUrl('data:text/html,<script>alert(1)</script>')).toBe('');
  });
});
