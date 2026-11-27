import { supabase } from '@/lib/supabase';
import type { GameSession } from '@/types/database';

export interface PrivateGameState {
  id: string;
  session_id: string;
  member_id: string;
  secret_role: string;
  private_data: Record<string, unknown>;
}

async function invokeGameEngine<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('game-engine', {
    body: payload,
  });

  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { error?: string };
        if (errBody?.error) throw new Error(errBody.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message !== 'Unexpected end of JSON input') {
          throw inner;
        }
      }
    }
    throw new Error(error.message || 'Ошибка игрового движка');
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }
  return data as T;
}

export async function fetchActiveGameSession(spaceId: string): Promise<GameSession | null> {
  const { data, error } = await supabase
    .from('game_sessions')
    .select('*')
    .eq('space_id', spaceId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return null;
  return data as GameSession | null;
}

export async function fetchMyPrivateRole(
  sessionId: string,
  memberId: string
): Promise<PrivateGameState | null> {
  const { data, error } = await supabase
    .from('game_private_states')
    .select('*')
    .eq('session_id', sessionId)
    .eq('member_id', memberId)
    .maybeSingle();

  if (error) return null;
  return data as PrivateGameState | null;
}

export async function startGroupGameSession(spaceId: string, gameType = 'mafia'): Promise<GameSession> {
  const res = await invokeGameEngine<{ session: GameSession }>({
    action: 'start_session',
    spaceId,
    gameType,
  });
  return res.session;
}

export async function submitGameAction(params: {
  spaceId: string;
  sessionId: string;
  targetMemberId: string;
}): Promise<void> {
  await invokeGameEngine<{ ok: boolean }>({
    action: 'submit_action',
    ...params,
  });
}

export async function advanceGamePhase(spaceId: string, sessionId: string): Promise<GameSession> {
  const res = await invokeGameEngine<{ session: GameSession }>({
    action: 'advance_phase',
    spaceId,
    sessionId,
  });
  return res.session;
}

export async function endGameSession(spaceId: string, sessionId: string): Promise<void> {
  await invokeGameEngine<{ ok: boolean }>({
    action: 'end_session',
    spaceId,
    sessionId,
  });
}
