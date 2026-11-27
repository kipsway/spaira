import { supabase } from '@/lib/supabase';

export type AiProviderType = 'openai' | 'anthropic' | 'gemini' | 'custom';

export interface AiProviderMeta {
  id: string;
  provider_type: AiProviderType;
  base_url: string | null;
  model_name: string;
  is_active: boolean;
  validation_status: string;
}

export const DEFAULT_MODELS: Record<AiProviderType, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
  anthropic: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  custom: [],
};

async function invokeGateway<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('ai-gateway', {
    body: payload,
  });

  if (error) {
    // Extract real server JSON error from FunctionsHttpError context if available
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { error?: string };
        if (errBody?.error) {
          throw new Error(errBody.error);
        }
      } catch (inner) {
        if (inner instanceof Error && inner.message !== 'Unexpected end of JSON input') {
          throw inner;
        }
      }
    }
    throw new Error(error.message || 'Ошибка соединения с AI-шлюзом');
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }
  return data as T;
}

export async function getAiProviderMeta(spaceId: string): Promise<AiProviderMeta | null> {
  const res = await invokeGateway<{ provider: AiProviderMeta | null }>({
    action: 'get_provider_meta',
    spaceId,
  });
  return res.provider;
}

export async function saveAiProvider(params: {
  spaceId: string;
  providerType: AiProviderType;
  baseUrl?: string;
  modelName: string;
  apiKey: string;
}): Promise<AiProviderMeta> {
  const res = await invokeGateway<{ provider: AiProviderMeta }>({
    action: 'save_provider',
    ...params,
  });
  return res.provider;
}

export async function verifyAiProvider(spaceId: string): Promise<string> {
  const res = await invokeGateway<{ status: string }>({
    action: 'verify_provider',
    spaceId,
  });
  return res.status;
}

export async function deleteAiProvider(spaceId: string): Promise<void> {
  await invokeGateway<{ ok: boolean }>({
    action: 'delete_provider',
    spaceId,
  });
}

export async function sendAiChatCompletion(params: {
  spaceId: string;
  systemPrompt: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}): Promise<string> {
  const res = await invokeGateway<{ text: string }>({
    action: 'chat_completion',
    ...params,
  });
  return res.text;
}
