import { useEffect, useState } from 'react';
import { ChevronRight, Shield, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import {
  advanceGamePhase,
  endGameSession,
  fetchMyPrivateRole,
  submitGameAction,
  type PrivateGameState,
} from '@/services/gameSessionService';
import type { GameSession, Member } from '@/types/database';
import './GameSessionModal.css';

const ROLE_LABELS: Record<string, string> = {
  mafia: 'Мафия',
  detective: 'Детектив',
  doctor: 'Доктор',
  citizen: 'Мирный житель',
};

const PHASE_LABELS: Record<string, string> = {
  night: 'Ночная фаза',
  voting: 'Голосование',
  finished: 'Завершена',
};

interface GameCapsuleProps {
  session: GameSession;
  onOpen: () => void;
}

export function ChatGameCapsule({ session, onOpen }: GameCapsuleProps) {
  const pub = session.public_state as { gameName?: string; round?: number };
  const phaseLabel = PHASE_LABELS[session.current_phase] || session.current_phase;

  return (
    <button type="button" className="game-capsule" onClick={onOpen}>
      <div className="game-capsule-left">
        <span className="game-capsule-title">
          {pub.gameName || 'МАФИЯ'} · {phaseLabel}
        </span>
      </div>
      <ChevronRight size={16} color="#a1a1aa" />
    </button>
  );
}

interface GameSessionModalProps {
  session: GameSession;
  spaceId: string;
  myMember: Member;
  members: Member[];
  isOwner: boolean;
  onClose: () => void;
  onSessionUpdated: (next: GameSession | null) => void;
}

export function GameSessionModal({
  session,
  spaceId,
  myMember,
  members,
  isOwner,
  onClose,
  onSessionUpdated,
}: GameSessionModalProps) {
  const [priv, setPriv] = useState<PrivateGameState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchMyPrivateRole(session.id, myMember.id).then(setPriv).catch(console.error);
  }, [session.id, session.current_phase, myMember.id]);

  const pub = session.public_state as {
    gameName?: string;
    round?: number;
    aliveIds?: string[];
    summary?: string;
  };
  const aliveIds = pub.aliveIds || [];
  const amAlive = aliveIds.includes(myMember.id);

  const canActNow =
    amAlive &&
    session.status === 'active' &&
    (session.current_phase === 'voting' ||
      (session.current_phase === 'night' && priv?.secret_role !== 'citizen'));

  const handleAction = async (targetId: string) => {
    if (!canActNow || busy) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await submitGameAction({
        spaceId,
        sessionId: session.id,
        targetMemberId: targetId,
      });
      setSelectedId(targetId);
      setStatusMsg('Выбор зафиксирован.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Недопустимое действие');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async () => {
    setBusy(true);
    try {
      const updated = await advanceGamePhase(spaceId, session.id);
      onSessionUpdated(updated.status === 'finished' ? null : updated);
      if (updated.status === 'finished') onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Ошибка перехода фазы');
    } finally {
      setBusy(false);
    }
  };

  const handleEnd = async () => {
    setBusy(true);
    try {
      await endGameSession(spaceId, session.id);
      onSessionUpdated(null);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const lastCheck = (priv?.private_data as { lastCheckResult?: string } | undefined)
    ?.lastCheckResult;

  return (
    <Portal>
      <div className="game-modal-overlay" onClick={onClose}>
        <div className="game-modal-card" onClick={(e) => e.stopPropagation()}>
          <div className="game-modal-head">
            <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>
              {pub.gameName || 'МАФИЯ'} · Раунд {pub.round || 1}
            </span>
            <button type="button" onClick={onClose} aria-label="Закрыть окно игры">
              <X size={20} color="#a1a1aa" />
            </button>
          </div>

          <div style={{ fontSize: '0.8125rem', color: '#a1a1aa' }}>
            {PHASE_LABELS[session.current_phase] || session.current_phase} — {pub.summary}
          </div>

          {priv && (
            <div className="game-role-box">
              <div style={{ fontSize: '0.75rem', color: '#a1a1aa' }}>
                <Shield size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Ваша роль
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#ffffff' }}>
                {ROLE_LABELS[priv.secret_role] || priv.secret_role}
              </div>
              {lastCheck && (
                <div style={{ fontSize: '0.75rem', color: '#ffffff' }}>
                  Результат проверки: {lastCheck}
                </div>
              )}
            </div>
          )}

          <div className="game-players-list">
            {members.map((m) => {
              const isAlive = aliveIds.includes(m.id);
              const isSelected = selectedId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!canActNow || !isAlive || busy}
                  className={`game-player-btn ${isSelected ? 'game-player-btn--selected' : ''} ${
                    !isAlive ? 'game-player-btn--dead' : ''
                  }`}
                  onClick={() => handleAction(m.id)}
                >
                  <span>{m.nickname}</span>
                  <span style={{ fontSize: '0.75rem', color: '#71717a' }}>
                    {!isAlive ? 'Выбыл' : isSelected ? 'Выбрано' : canActNow ? 'Выбрать' : 'В игре'}
                  </span>
                </button>
              );
            })}
          </div>

          {statusMsg && <div style={{ fontSize: '0.75rem', color: '#ffffff' }}>{statusMsg}</div>}

          {isOwner && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="auth-submit"
                style={{ flex: 1, height: 42, marginTop: 0 }}
                onClick={handleAdvance}
                disabled={busy}
              >
                Следующая фаза
              </button>
              <button
                type="button"
                className="ai-settings-verify"
                style={{ color: '#f87171' }}
                onClick={handleEnd}
                disabled={busy}
              >
                Завершить
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
