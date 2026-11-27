import { supabase } from '@/lib/supabase';
import type { AnimationItem, GameRecord } from '@/types/database';

export interface ScoreEntry {
  id: string;
  game_id: string;
  space_id: string;
  member_id: string;
  score: number;
  achieved_at: string;
}

export async function fetchSpaceGames(spaceId: string): Promise<GameRecord[]> {
  const { data, error } = await supabase
    .from('games')
    .select('*')
    .eq('space_id', spaceId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as GameRecord[];
}

export async function fetchSpaceAnimations(spaceId: string): Promise<AnimationItem[]> {
  const { data, error } = await supabase
    .from('animations')
    .select('*')
    .eq('space_id', spaceId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as AnimationItem[];
}

export async function fetchGameScores(gameId: string): Promise<ScoreEntry[]> {
  const { data, error } = await supabase
    .from('scores')
    .select('*')
    .eq('game_id', gameId)
    .order('score', { ascending: false })
    .limit(20);

  if (error) throw new Error(error.message);
  return (data ?? []) as ScoreEntry[];
}

export async function submitGameScore(params: {
  gameId: string;
  spaceId: string;
  memberId: string;
  score: number;
}): Promise<ScoreEntry> {
  const cleanScore = Math.max(0, Math.min(1_000_000, Math.floor(params.score)));
  const { data, error } = await supabase
    .from('scores')
    .insert({
      game_id: params.gameId,
      space_id: params.spaceId,
      member_id: params.memberId,
      score: cleanScore,
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as ScoreEntry;
}

export async function deleteGame(gameId: string): Promise<void> {
  const { error } = await supabase.from('games').delete().eq('id', gameId);
  if (error) throw new Error(error.message);
}

export async function deleteAnimation(animationId: string): Promise<void> {
  const { error } = await supabase.from('animations').delete().eq('id', animationId);
  if (error) throw new Error(error.message);
}
