export type AiProvider = 'gemini' | 'deepseek';
export type AiProviderPreference = 'auto' | AiProvider;

export interface ProviderAvailability {
  gemini: boolean;
  deepseek: boolean;
}

export interface DeepSeekChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
const SAFE_MODEL_REGEX = /^[a-zA-Z0-9._-]{2,64}$/;

export function sanitizeDeepSeekModel(raw: string | undefined): string {
  const cleaned = String(raw || '').trim();
  if (cleaned && SAFE_MODEL_REGEX.test(cleaned)) {
    return cleaned;
  }
  return DEFAULT_DEEPSEEK_MODEL;
}

export function resolveProviderPreference(raw: unknown): AiProviderPreference {
  if (raw === 'gemini' || raw === 'deepseek' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function resolveProviderOrder(
  preferred: AiProviderPreference | undefined,
  availability: ProviderAvailability
): AiProvider[] {
  const mode = resolveProviderPreference(preferred);
  const candidates: AiProvider[] =
    mode === 'deepseek' ? ['deepseek', 'gemini'] : ['gemini', 'deepseek'];

  return candidates.filter((provider) => availability[provider]);
}

export function isAiQuotaOrBalanceError(err: unknown): boolean {
  const anyErr = err as { status?: number | string; code?: number | string; message?: string } | null;
  const status = Number(anyErr?.status || anyErr?.code || 0);
  const msg = String(anyErr?.message || '').toLowerCase();
  return (
    status === 429 ||
    status === 402 ||
    msg.includes('429') ||
    msg.includes('402') ||
    msg.includes('resource_exhausted') ||
    msg.includes('insufficient balance') ||
    msg.includes('insufficient_quota') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  );
}

export function shouldFallbackToBackupProvider(err: unknown): boolean {
  const anyErr = err as { status?: number | string; code?: number | string; message?: string; name?: string } | null;
  const status = Number(anyErr?.status || 0);
  if (status === 400) {
    return false;
  }
  if (isAiQuotaOrBalanceError(err)) return true;
  if (status === 401 || status === 403 || status === 404 || status === 408 || status >= 500) {
    return true;
  }
  const code = String(anyErr?.code || '');
  if (
    code === 'MISSING_GEMINI_API_KEY' ||
    code === 'MISSING_DEEPSEEK_API_KEY' ||
    code === 'AI_TIMEOUT' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EMPTY_STREAM'
  ) {
    return true;
  }
  if (anyErr?.name === 'AbortError' || anyErr?.name === 'TypeError') {
    return true;
  }
  const msg = String(anyErr?.message || '').toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('batas waktu') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('unavailable') ||
    msg.includes('api_key_invalid') ||
    msg.includes('permission_denied') ||
    msg.includes('overloaded') ||
    msg.includes('authentication')
  );
}

export function normalizeChatHistoryForDeepSeek(
  systemInstruction: string,
  history: unknown,
  message: string,
  maxHistory = 16,
  maxCharsPerMessage = 12000
): DeepSeekChatMessage[] {
  const messages: DeepSeekChatMessage[] = [];
  const trimmedSystem = String(systemInstruction || '').trim();
  if (trimmedSystem) {
    messages.push({
      role: 'system',
      content: trimmedSystem.slice(0, 24000),
    });
  }

  if (Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-Math.max(1, maxHistory));
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const h = item as { role?: string; text?: string; content?: string; parts?: Array<{ text?: string }> };
      const rawText = String(h.text ?? h.content ?? h.parts?.[0]?.text ?? '').trim();
      if (!rawText) continue;
      const role: 'user' | 'assistant' =
        h.role === 'model' || h.role === 'ai' || h.role === 'assistant' ? 'assistant' : 'user';
      messages.push({
        role,
        content: rawText.slice(0, maxCharsPerMessage),
      });
    }
  }

  const trimmedUser = String(message || '').trim();
  if (trimmedUser) {
    messages.push({
      role: 'user',
      content: trimmedUser.slice(0, maxCharsPerMessage),
    });
  }

  return messages;
}

export function extractDeepSeekDeltaText(rawDataPayload: string): string {
  const trimmed = String(rawDataPayload || '').trim();
  if (!trimmed || trimmed === '[DONE]') return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
    };
    const content = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : '';
  } catch {
    return '';
  }
}

export function getProviderLabel(provider: AiProvider): string {
  return provider === 'deepseek' ? 'DeepSeek' : 'Gemini';
}
