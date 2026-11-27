import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Gamepad2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { Portal } from '@/components/Portal';
import { askSpairaCore } from '@/core/spairaCore';
import { AnimationRunner } from '@/features/arcade/AnimationRunner';
import { SandboxRunner } from '@/features/arcade/SandboxRunner';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  deleteAnimation,
  deleteGame,
  fetchGameScores,
  fetchSpaceAnimations,
  fetchSpaceGames,
  submitGameScore,
  type ScoreEntry,
} from '@/services/arcadeService';
import { sendMessage } from '@/services/chatService';
import { useAppStore } from '@/store/useAppStore';
import type { AnimationItem, GameRecord } from '@/types/database';
import './ArcadeSpace.css';

export function ArcadeSpace() {
  const { user, currentSpace, members, setGestureLocked } = useAppStore();

  const myMember = useMemo(
    () => members.find((m) => m.user_id === user?.id) ?? null,
    [members, user?.id]
  );

  const [games, setGames] = useState<GameRecord[]>([]);
  const [animations, setAnimations] = useState<AnimationItem[]>([]);
  const [activeGame, setActiveGame] = useState<GameRecord | null>(null);
  const [activeAnimation, setActiveAnimation] = useState<AnimationItem | null>(null);
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [runKey, setRunKey] = useState(0);
  const [paused, setPaused] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;

    fetchSpaceGames(currentSpace.id).then(setGames).catch(console.error);
    fetchSpaceAnimations(currentSpace.id).then(setAnimations).catch(console.error);

    const channel = supabase
      .channel(`space-arcade:${currentSpace.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'games', filter: `space_id=eq.${currentSpace.id}` },
        () => {
          fetchSpaceGames(currentSpace.id).then(setGames).catch(console.error);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'animations',
          filter: `space_id=eq.${currentSpace.id}`,
        },
        () => {
          fetchSpaceAnimations(currentSpace.id).then(setAnimations).catch(console.error);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentSpace?.id]);

  useEffect(() => {
    setGestureLocked(Boolean(activeGame || activeAnimation || createOpen));
    return () => setGestureLocked(false);
  }, [activeGame, activeAnimation, createOpen, setGestureLocked]);

  useEffect(() => {
    if (!activeGame || !isSupabaseConfigured) {
      setScores([]);
      return;
    }
    fetchGameScores(activeGame.id).then(setScores).catch(console.error);
  }, [activeGame]);

  const handleScore = async (score: number) => {
    if (!activeGame || !currentSpace || !myMember) return;
    try {
      const entry = await submitGameScore({
        gameId: activeGame.id,
        spaceId: currentSpace.id,
        memberId: myMember.id,
        score,
      });
      setScores((prev) => [...prev, entry].sort((a, b) => b.score - a.score).slice(0, 20));
    } catch {
      // Ignore score save failure if offline
    }
  };

  const handleCreateViaAi = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentSpace || !myMember || !promptInput.trim() || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      await askSpairaCore({
        space: currentSpace,
        members,
        currentMember: myMember,
        activeSpaceIndex: 5,
        history: [{ role: 'user', content: promptInput.trim() }],
      });
      setPromptInput('');
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Не удалось создать');
    } finally {
      setCreating(false);
    }
  };

  const getMemberName = (memberId: string) =>
    members.find((m) => m.id === memberId)?.nickname || 'Участник';

  return (
    <div className="arcade-space" data-scroll-container="true">
      <div className="arcade-grid">
        {games.map((g) => (
          <button
            key={g.id}
            type="button"
            className="arcade-tile"
            onClick={() => {
              setRunKey((k) => k + 1);
              setActiveGame(g);
            }}
          >
            <Gamepad2 size={26} color="#a855f7" />
            <span className="arcade-tile-title">{g.title}</span>
          </button>
        ))}

        {animations.map((a) => (
          <button
            key={a.id}
            type="button"
            className="arcade-tile"
            onClick={() => {
              setPaused(false);
              setRunKey((k) => k + 1);
              setActiveAnimation(a);
            }}
          >
            <Sparkles size={24} color="#d946ef" />
            <span className="arcade-tile-title">{a.title}</span>
          </button>
        ))}

        <button
          type="button"
          className="arcade-tile arcade-tile--add"
          onClick={() => setCreateOpen(true)}
          aria-label="Создать игру или анимацию с ИИ"
        >
          <Plus size={26} />
          <span className="arcade-tile-title">Создать с ИИ</span>
        </button>
      </div>

      {activeGame && (
        <Portal>
          <div className="arcade-fullscreen">
          <div className="arcade-fs-top">
            <button
              type="button"
              className="arcade-fs-btn"
              onClick={() => setActiveGame(null)}
              aria-label="Закрыть игру"
            >
              <X size={18} />
            </button>
            <span className="arcade-fs-title">{activeGame.title}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {(activeGame.created_by === myMember?.id || currentSpace?.owner_id === user?.id) && (
                <button
                  type="button"
                  className="arcade-fs-btn"
                  onClick={async () => {
                    await deleteGame(activeGame.id);
                    setGames((prev) => prev.filter((g) => g.id !== activeGame.id));
                    setActiveGame(null);
                  }}
                  aria-label="Удалить игру"
                >
                  <Trash2 size={16} color="#fca5a5" />
                </button>
              )}
              <button
                type="button"
                className="arcade-fs-btn"
                onClick={() => setRunKey((k) => k + 1)}
                aria-label="Перезапустить"
              >
                <RotateCcw size={17} />
              </button>
            </div>
          </div>

          <div className="arcade-fs-stage">
            <SandboxRunner
              htmlContent={String(
                (activeGame.manifest as { html?: string })?.html ||
                  '<p style="color:#71717a">Игра ещё не сгенерирована</p>'
              )}
              runKey={runKey}
              onScore={handleScore}
            />
          </div>

          <div className="arcade-leaderboard">
            <div className="arcade-lb-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>
                <Trophy size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Рекорды комнаты{scores[0] ? ` · Лучший: ${scores[0].score}` : ''}
              </span>
              {myMember && (
                <span style={{ color: '#a855f7' }}>
                  Мой:{' '}
                  {scores
                    .filter((s) => s.member_id === myMember.id)
                    .reduce((max, s) => Math.max(max, s.score), 0)}
                </span>
              )}
            </div>
            {scores.length === 0 ? (
              <div style={{ fontSize: '0.75rem', color: '#52525b' }}>Рекордов пока нет</div>
            ) : (
              scores.map((s, idx) => (
                <div key={s.id} className="arcade-lb-row">
                  <span>
                    {idx + 1}. {getMemberName(s.member_id)}
                  </span>
                  <span style={{ color: '#a855f7', fontWeight: 600 }}>{s.score}</span>
                </div>
              ))
            )}
          </div>
        </div>
        </Portal>
      )}

      {activeAnimation && (
        <Portal>
          <div className="arcade-fullscreen">
          <div className="arcade-fs-top">
            <button
              type="button"
              className="arcade-fs-btn"
              onClick={() => setActiveAnimation(null)}
              aria-label="Закрыть анимацию"
            >
              <X size={18} />
            </button>
            <span className="arcade-fs-title">{activeAnimation.title}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="arcade-fs-btn"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Продолжить' : 'Пауза'}
              >
                {paused ? <Play size={17} /> : <Pause size={17} />}
              </button>
              <button
                type="button"
                className="arcade-fs-btn"
                onClick={() => {
                  setPaused(false);
                  setRunKey((k) => k + 1);
                }}
                aria-label="Перезапустить"
              >
                <RotateCcw size={17} />
              </button>
              {currentSpace && myMember && (
                <button
                  type="button"
                  className="arcade-fs-btn"
                  onClick={async () => {
                    await sendMessage({
                      spaceId: currentSpace.id,
                      senderId: myMember.id,
                      messageType: 'system',
                      content: `✨ ${myMember.nickname} поделился анимацией «${activeAnimation.title}» из Пространства №5`,
                    });
                    setActiveAnimation(null);
                  }}
                  aria-label="Поделиться в чат"
                >
                  <Share2 size={16} />
                </button>
              )}
              {(activeAnimation.created_by === myMember?.id ||
                currentSpace?.owner_id === user?.id) && (
                <button
                  type="button"
                  className="arcade-fs-btn"
                  onClick={async () => {
                    await deleteAnimation(activeAnimation.id);
                    setAnimations((prev) => prev.filter((a) => a.id !== activeAnimation.id));
                    setActiveAnimation(null);
                  }}
                  aria-label="Удалить анимацию"
                >
                  <Trash2 size={16} color="#fca5a5" />
                </button>
              )}
            </div>
          </div>

          <div className="arcade-fs-stage">
            <AnimationRunner animation={activeAnimation} paused={paused} runKey={runKey} />
          </div>
        </div>
        </Portal>
      )}

      {createOpen && (
        <Portal>
          <div className="arcade-create-modal" onClick={() => setCreateOpen(false)}>
          <form
            className="arcade-create-card"
            onSubmit={handleCreateViaAi}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, fontSize: '0.9375rem' }}>Создать через ИИ</span>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X size={18} color="#71717a" />
              </button>
            </div>
            <input
              type="text"
              className="ai-input"
              placeholder="Например: Создай анимацию звёзд..."
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              disabled={creating}
              required
            />
            {createError && (
              <div style={{ fontSize: '0.75rem', color: '#fca5a5' }}>{createError}</div>
            )}
            <button
              type="submit"
              className="auth-submit"
              style={{ height: 42 }}
              disabled={creating || !promptInput.trim()}
            >
              {creating ? 'Создаю...' : 'Сгенерировать'}
            </button>
          </form>
        </div>
        </Portal>
      )}
    </div>
  );
}
