import { supabase } from '@/lib/supabase';
import { sendAiChatCompletion } from '@/services/aiService';
import { sendMessage } from '@/services/chatService';
import { startGroupGameSession } from '@/services/gameSessionService';
import { updateSpaceSplash } from '@/services/spaceService';
import type { Member, Space, SpaceIndex } from '@/types/database';

export interface CoreAction {
  type: 'send_chat_message' | 'create_animation' | 'create_game' | 'start_group_game' | 'set_splash';
  payload: Record<string, unknown>;
}

/**
 * Builds a compact, token-efficient system instruction for SPAIRA Core.
 * Never dumps the entire room history; only passes current space + member summary.
 */
export function buildSpairaCorePrompt(params: {
  space: Space;
  members: Member[];
  currentMember: Member;
  activeSpaceIndex: SpaceIndex;
}): string {
  const memberList = params.members
    .map((m) => `${m.nickname}${m.role === 'owner' ? ' (владелец)' : ''}`)
    .join(', ');

  return [
    'Ты — SPAIRA Core, встроенный интеллект приватного пространства друзей SPAIRA.',
    'Общайся естественно, дружелюбно, кратко, на русском языке.',
    `Комната: "${params.space.title}". Участники (${params.members.length}/10): ${memberList}.`,
    `Текущий собеседник: ${params.currentMember.nickname} (${params.currentMember.role}).`,
    `Активное пространство пользователя: №${params.activeSpaceIndex} (1=Заставка, 2=Общий чат, 3=Рисование, 4=Чат с ИИ, 5=Игры и анимации).`,
    '',
    'Если пользователь просит выполнить действие в приложении, добавь в конец ответа блок:',
    '[SPAIRA_ACTION]{"type":"...","payload":{...}}[/SPAIRA_ACTION]',
    'Доступные действия:',
    '- send_chat_message: {"text": "..."} — отправить сообщение в общий чат.',
    '- create_animation: {"title": "...", "engine": "canvas|ascii", "preset": "hearts|stars|snow|matrix|pulse", "color": "#a855f7"} — добавить анимацию в пространство 5.',
    '- create_game: {"title": "...", "slug": "...", "html": "<canvas ...>...</canvas><script>...</script>"} — создать мини-игру для безопасной песочницы пространства 5 (без внешних ссылок и fetch).',
    '- start_group_game: {"game": "mafia|quiz", "players": 6} — запустить групповую игру в общем чате.',
    params.currentMember.role === 'owner'
      ? '- set_splash: {"preset": "particles_ring|heart|rose|stardust|snow|none"} — сменить заставку комнаты.'
      : '(Смена заставки доступна только владельцу комнаты.)',
  ].join('\n');
}

export function extractCoreActions(rawText: string): {
  cleanText: string;
  actions: CoreAction[];
} {
  const actions: CoreAction[] = [];
  const regex = /\[SPAIRA_ACTION\]([\s\S]*?)\[\/SPAIRA_ACTION\]/g;

  const cleanText = rawText
    .replace(regex, (_match, jsonStr: string) => {
      try {
        const parsed = JSON.parse(jsonStr.trim()) as CoreAction;
        if (parsed && parsed.type) {
          actions.push(parsed);
        }
      } catch {
        // Ignore malformed action block
      }
      return '';
    })
    .trim();

  return { cleanText, actions };
}

export async function executeCoreActions(params: {
  actions: CoreAction[];
  space: Space;
  member: Member;
  onStartGroupGame?: (game: string, payload: Record<string, unknown>) => Promise<void>;
}): Promise<string[]> {
  const logs: string[] = [];

  for (const action of params.actions) {
    if (action.type === 'send_chat_message') {
      const text = String(action.payload.text || '').trim();
      if (text) {
        await sendMessage({
          spaceId: params.space.id,
          senderId: params.member.id,
          messageType: 'ai_response',
          content: text,
        });
        logs.push('Сообщение отправлено в общий чат');
      }
    } else if (action.type === 'set_splash') {
      if (params.member.role !== 'owner') {
        logs.push('Только владелец может менять заставку');
        continue;
      }
      const preset = String(action.payload.preset || 'particles_ring');
      await updateSpaceSplash(params.space.id, preset, {});
      logs.push(`Заставка обновлена (${preset})`);
    } else if (action.type === 'create_animation') {
      const title = String(action.payload.title || 'AI Анимация').slice(0, 64);
      const engine = action.payload.engine === 'ascii' ? 'ascii' : 'canvas';
      await supabase.from('animations').insert({
        space_id: params.space.id,
        title,
        engine,
        config: action.payload,
        created_by: params.member.id,
      });
      logs.push(`Анимация «${title}» добавлена в пространство №5`);
    } else if (action.type === 'create_game') {
      const title = String(action.payload.title || 'AI Игра').slice(0, 64);
      const slug = String(action.payload.slug || `game-${Date.now()}`).slice(0, 32);
      await supabase.from('games').insert({
        space_id: params.space.id,
        title,
        slug,
        game_type: 'solo_arcade',
        cover_icon: 'sparkles',
        manifest: {
          html: String(action.payload.html || ''),
          sandbox: true,
        },
        created_by: params.member.id,
      });
      logs.push(`Игра «${title}» добавлена в пространство №5`);
    } else if (action.type === 'start_group_game') {
      const game = String(action.payload.game || 'mafia');
      if (params.onStartGroupGame) {
        await params.onStartGroupGame(game, action.payload);
      } else {
        await startGroupGameSession(params.space.id, game);
      }
      logs.push(`Групповая игра (${game}) запущена`);
    }
  }

  return logs;
}

export async function askSpairaCore(params: {
  space: Space;
  members: Member[];
  currentMember: Member;
  activeSpaceIndex: SpaceIndex;
  history: { role: 'user' | 'assistant'; content: string }[];
  onStartGroupGame?: (game: string, payload: Record<string, unknown>) => Promise<void>;
}): Promise<{ replyText: string; actionLogs: string[] }> {
  const systemPrompt = buildSpairaCorePrompt({
    space: params.space,
    members: params.members,
    currentMember: params.currentMember,
    activeSpaceIndex: params.activeSpaceIndex,
  });

  // Limit context window to last 10 messages for token efficiency
  const compactHistory = params.history.slice(-10);

  const rawReply = await sendAiChatCompletion({
    spaceId: params.space.id,
    systemPrompt,
    messages: compactHistory,
  });

  const { cleanText, actions } = extractCoreActions(rawReply);
  const actionLogs = await executeCoreActions({
    actions,
    space: params.space,
    member: params.currentMember,
    onStartGroupGame: params.onStartGroupGame,
  });

  return {
    replyText: cleanText || (actionLogs.length > 0 ? actionLogs.join(' · ') : 'Готово.'),
    actionLogs,
  };
}
