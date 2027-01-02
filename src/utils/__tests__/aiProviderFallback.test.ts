import { describe, expect, it } from 'vitest';
import {
  extractDeepSeekDeltaText,
  isAiQuotaOrBalanceError,
  normalizeChatHistoryForDeepSeek,
  resolveProviderOrder,
  resolveProviderPreference,
  sanitizeDeepSeekModel,
  shouldFallbackToBackupProvider,
} from '../aiProviderFallback';

describe('aiProviderFallback', () => {
  it('resolves provider preference safely', () => {
    expect(resolveProviderPreference('gemini')).toBe('gemini');
    expect(resolveProviderPreference('deepseek')).toBe('deepseek');
    expect(resolveProviderPreference('auto')).toBe('auto');
    expect(resolveProviderPreference('unknown')).toBe('auto');
    expect(resolveProviderPreference(undefined)).toBe('auto');
  });

  it('orders providers bidirectionally based on preference and availability', () => {
    expect(resolveProviderOrder('auto', { gemini: true, deepseek: true })).toEqual([
      'gemini',
      'deepseek',
    ]);
    expect(resolveProviderOrder('gemini', { gemini: true, deepseek: true })).toEqual([
      'gemini',
      'deepseek',
    ]);
    expect(resolveProviderOrder('deepseek', { gemini: true, deepseek: true })).toEqual([
      'deepseek',
      'gemini',
    ]);
    expect(resolveProviderOrder('auto', { gemini: false, deepseek: true })).toEqual(['deepseek']);
    expect(resolveProviderOrder('deepseek', { gemini: true, deepseek: false })).toEqual(['gemini']);
    expect(resolveProviderOrder('auto', { gemini: false, deepseek: false })).toEqual([]);
  });

  it('sanitizes DeepSeek model identifiers with safe default', () => {
    expect(sanitizeDeepSeekModel('deepseek-reasoner')).toBe('deepseek-reasoner');
    expect(sanitizeDeepSeekModel('  deepseek-chat  ')).toBe('deepseek-chat');
    expect(sanitizeDeepSeekModel('')).toBe('deepseek-chat');
    expect(sanitizeDeepSeekModel('bad model/name!')).toBe('deepseek-chat');
  });

  it('detects quota, balance, timeout, auth, and server errors for failover', () => {
    expect(isAiQuotaOrBalanceError({ status: 429 })).toBe(true);
    expect(isAiQuotaOrBalanceError({ status: 402, message: 'Insufficient Balance' })).toBe(true);
    expect(isAiQuotaOrBalanceError({ message: 'RESOURCE_EXHAUSTED' })).toBe(true);
    expect(isAiQuotaOrBalanceError({ status: 400, message: 'Bad request' })).toBe(false);

    expect(shouldFallbackToBackupProvider({ status: 429 })).toBe(true);
    expect(shouldFallbackToBackupProvider({ status: 402 })).toBe(true);
    expect(shouldFallbackToBackupProvider({ status: 503 })).toBe(true);
    expect(shouldFallbackToBackupProvider({ status: 401 })).toBe(true);
    expect(shouldFallbackToBackupProvider({ code: 'AI_TIMEOUT' })).toBe(true);
    expect(shouldFallbackToBackupProvider({ code: 'MISSING_GEMINI_API_KEY' })).toBe(true);
    expect(shouldFallbackToBackupProvider({ name: 'AbortError' })).toBe(true);
    expect(shouldFallbackToBackupProvider({ status: 400, message: 'Invalid argument' })).toBe(false);
  });

  it('normalizes chat history roles and trims empty entries for DeepSeek', () => {
    const msgs = normalizeChatHistoryForDeepSeek(
      'Sistem Pustakawan',
      [
        { role: 'user', text: 'Halo' },
        { role: 'model', text: 'Assalamualaikum' },
        { role: 'ai', text: 'Ada yang bisa dibantu?' },
        { role: 'user', text: '   ' },
        { role: 'user', parts: [{ text: 'Aturan IPNU' }] },
      ],
      'Kode organisasi IPNU?'
    );

    expect(msgs).toEqual([
      { role: 'system', content: 'Sistem Pustakawan' },
      { role: 'user', content: 'Halo' },
      { role: 'assistant', content: 'Assalamualaikum' },
      { role: 'assistant', content: 'Ada yang bisa dibantu?' },
      { role: 'user', content: 'Aturan IPNU' },
      { role: 'user', content: 'Kode organisasi IPNU?' },
    ]);
  });

  it('extracts delta content safely from DeepSeek SSE JSON payloads', () => {
    expect(
      extractDeepSeekDeltaText(JSON.stringify({ choices: [{ delta: { content: 'Salam' } }] }))
    ).toBe('Salam');
    expect(extractDeepSeekDeltaText('[DONE]')).toBe('');
    expect(extractDeepSeekDeltaText('{bad json')).toBe('');
    expect(extractDeepSeekDeltaText(JSON.stringify({ choices: [{ delta: {} }] }))).toBe('');
  });
});
