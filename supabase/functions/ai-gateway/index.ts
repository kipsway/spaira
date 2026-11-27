// Supabase Edge Function: SPAIRA AI Gateway
// Handles AES-GCM encryption of API keys, SSRF protection for custom URLs,
// and unified adapters for OpenAI, Anthropic, Google Gemini, and Custom OpenAI-compatible APIs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// SSRF protection for custom provider URLs
function validateSafeHttpsUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Разрешены только HTTPS-адреса');
  }

  const host = parsed.hostname.toLowerCase();
  const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'];
  if (blockedHosts.includes(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Локальные и внутренние адреса запрещены');
  }

  // Block private IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      throw new Error('Приватные IP-адреса запрещены');
    }
  }

  return parsed.toString().replace(/\/+$/, '');
}

async function getEncryptionKey(): Promise<CryptoKey> {
  const secret = Deno.env.get('SPAIRA_KEY_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'spaira-default-dev-secret-32b';
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptSecret(plain: string): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plain);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decryptSecret(cipherB64: string): Promise<string> {
  const key = await getEncryptionKey();
  const raw = Uint8Array.from(atob(cipherB64), (c) => c.charCodeAt(0));
  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return new TextDecoder().decode(plainBuf);
}

interface ProviderCallParams {
  providerType: 'openai' | 'anthropic' | 'gemini' | 'custom';
  baseUrl: string | null;
  modelName: string;
  apiKey: string;
  systemPrompt: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}

async function parseJsonSafe(res: Response) {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    return { error: { message: raw.slice(0, 200) || `HTTP ${res.status}` } };
  }
}

async function callUpstreamProvider(p: ProviderCallParams): Promise<{
  text: string;
  inputTokens: number;
  outputTokens: number;
}> {
  if (p.providerType === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': p.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: p.modelName,
        max_tokens: 1024,
        system: p.systemPrompt,
        messages: p.messages,
      }),
    });

    const data = await parseJsonSafe(res);
    if (!res.ok) throw new Error(data.error?.message || `Anthropic error ${res.status}`);
    return {
      text: data.content?.[0]?.text || '',
      inputTokens: data.usage?.input_tokens || 0,
      outputTokens: data.usage?.output_tokens || 0,
    };
  }

  if (p.providerType === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      p.modelName
    )}:generateContent?key=${encodeURIComponent(p.apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: p.systemPrompt }] },
        contents: p.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
      }),
    });

    const data = await parseJsonSafe(res);
    if (!res.ok) throw new Error(data.error?.message || `Gemini error ${res.status}`);
    return {
      text: data.candidates?.[0]?.content?.parts?.[0]?.text || '',
      inputTokens: data.usageMetadata?.promptTokenCount || 0,
      outputTokens: data.usageMetadata?.candidatesTokenCount || 0,
    };
  }

  // OpenAI or Custom OpenAI-compatible
  const base =
    p.providerType === 'custom' && p.baseUrl
      ? p.baseUrl
      : 'https://api.openai.com/v1';
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${p.apiKey}`,
    },
    body: JSON.stringify({
      model: p.modelName,
      messages: [{ role: 'system', content: p.systemPrompt }, ...p.messages],
    }),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error?.message || `Provider error ${res.status}`);
  return {
    text: data.choices?.[0]?.message?.content || '',
    inputTokens: data.usage?.prompt_tokens || 0,
    outputTokens: data.usage?.completion_tokens || 0,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = jwt ? await userClient.auth.getUser(jwt) : await userClient.auth.getUser();

    if (authErr || !user) {
      return jsonResponse({ error: 'Требуется авторизация' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const { action, spaceId } = body;

    if (!spaceId) {
      return jsonResponse({ error: 'spaceId обязателен' }, 400);
    }

    // Verify user is a member of this space using userClient (guaranteed by RLS)
    const { data: member, error: memErr } = await userClient
      .from('members')
      .select('id, role, nickname')
      .eq('space_id', spaceId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memErr) {
      return jsonResponse({ error: `Ошибка проверки доступа: ${memErr.message}` }, 500);
    }

    if (!member) {
      return jsonResponse({ error: 'Нет доступа к комнате' }, 403);
    }

    if (action === 'get_provider_meta') {
      const { data: provider } = await admin
        .from('ai_providers')
        .select('id, provider_type, base_url, model_name, is_active, validation_status')
        .eq('space_id', spaceId)
        .maybeSingle();

      return jsonResponse({ provider: provider ?? null });
    }

    if (action === 'save_provider') {
      if (member.role !== 'owner') {
        return jsonResponse({ error: 'Только владелец может настраивать ИИ' }, 403);
      }

      const { providerType, baseUrl, modelName, apiKey } = body;
      if (!providerType || !modelName || !apiKey) {
        return jsonResponse({ error: 'Заполните провайдера, модель и API-ключ' }, 400);
      }

      const safeUrl =
        providerType === 'custom' && baseUrl ? validateSafeHttpsUrl(baseUrl) : null;
      const apiKeyEncrypted = await encryptSecret(apiKey.trim());

      const { data: saved, error: saveErr } = await admin
        .from('ai_providers')
        .upsert(
          {
            space_id: spaceId,
            provider_type: providerType,
            base_url: safeUrl,
            model_name: modelName.trim(),
            api_key_encrypted: apiKeyEncrypted,
            is_active: true,
            validation_status: 'configured',
          },
          { onConflict: 'space_id' }
        )
        .select('id, provider_type, base_url, model_name, is_active, validation_status')
        .single();

      if (saveErr) throw new Error(saveErr.message);
      return jsonResponse({ provider: saved });
    }

    if (action === 'verify_provider') {
      if (member.role !== 'owner') {
        return jsonResponse({ error: 'Только владелец может проверять ИИ' }, 403);
      }

      const { data: provider } = await admin
        .from('ai_providers')
        .select('*')
        .eq('space_id', spaceId)
        .maybeSingle();

      if (!provider) {
        return jsonResponse({ error: 'Провайдер не настроен' }, 404);
      }

      const apiKey = await decryptSecret(provider.api_key_encrypted);
      await callUpstreamProvider({
        providerType: provider.provider_type,
        baseUrl: provider.base_url,
        modelName: provider.model_name,
        apiKey,
        systemPrompt: 'Reply with OK.',
        messages: [{ role: 'user', content: 'ping' }],
      });

      await admin
        .from('ai_providers')
        .update({ validation_status: 'verified' })
        .eq('id', provider.id);

      return jsonResponse({ status: 'verified' });
    }

    if (action === 'delete_provider') {
      if (member.role !== 'owner') {
        return jsonResponse({ error: 'Только владелец может удалить ИИ' }, 403);
      }
      await admin.from('ai_providers').delete().eq('space_id', spaceId);
      return jsonResponse({ ok: true });
    }

    if (action === 'chat_completion') {
      const { data: provider } = await admin
        .from('ai_providers')
        .select('*')
        .eq('space_id', spaceId)
        .eq('is_active', true)
        .maybeSingle();

      if (!provider) {
        return jsonResponse({ error: 'Владелец ещё не подключил нейросеть в этой комнате' }, 400);
      }

      const apiKey = await decryptSecret(provider.api_key_encrypted);
      const result = await callUpstreamProvider({
        providerType: provider.provider_type,
        baseUrl: provider.base_url,
        modelName: provider.model_name,
        apiKey,
        systemPrompt: body.systemPrompt || 'Ты — SPAIRA Core, дружелюбный ассистент компании друзей.',
        messages: body.messages || [],
      });

      await admin.from('ai_usage').insert({
        space_id: spaceId,
        member_id: member.id,
        provider_type: provider.provider_type,
        model_name: provider.model_name,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        status: 'success',
      });

      return jsonResponse({ text: result.text });
    }

    return jsonResponse({ error: 'Неизвестное действие' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Внутренняя ошибка сервера' },
      500
    );
  }
});
