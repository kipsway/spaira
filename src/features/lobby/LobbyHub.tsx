import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, LogOut, Plus, Sparkles } from 'lucide-react';
import { isSupabaseConfigured } from '@/lib/supabase';
import { signOutUser } from '@/services/authService';
import {
  createSpaceLobby,
  fetchSpaceMembers,
  fetchUserSpaces,
  joinSpaceByCode,
} from '@/services/spaceService';
import { useAppStore } from '@/store/useAppStore';
import type { Space } from '@/types/database';
import './LobbyHub.css';

interface LobbyHubProps {
  initialInviteCode?: string | null;
}

export function LobbyHub({ initialInviteCode }: LobbyHubProps) {
  const { user, profile, setCurrentSpace, setMembers, resetSession } = useAppStore();

  const [spaces, setSpaces] = useState<Space[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !isSupabaseConfigured) return;
    fetchUserSpaces(user.id)
      .then(setSpaces)
      .catch((err) => setError(err instanceof Error ? err.message : 'Не удалось загрузить комнаты'));
  }, [user]);

  useEffect(() => {
    if (initialInviteCode && user && isSupabaseConfigured) {
      setInviteCode(initialInviteCode);
    }
  }, [initialInviteCode, user]);

  const handleOpenSpace = async (space: Space) => {
    setError(null);
    setLoading(true);
    try {
      const members = await fetchSpaceMembers(space.id);
      setCurrentSpace(space);
      setMembers(members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа в комнату');
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setLoading(true);
    try {
      const { space, members } = await createSpaceLobby({
        title: newTitle || 'SPAIRA',
        userId: user.id,
        profile,
      });
      setCurrentSpace(space);
      setMembers(members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !inviteCode.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const { space, members } = await joinSpaceByCode({
        code: inviteCode,
        userId: user.id,
        profile,
      });
      // Clean ?invite= from URL after joining
      if (window.location.search.includes('invite=')) {
        const url = new URL(window.location.href);
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', url.toString());
      }
      setCurrentSpace(space);
      setMembers(members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти по приглашению');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    resetSession();
  };

  const userColor = profile?.color_hex || '#A855F7';
  const userName = profile?.display_name || profile?.username || 'Участник';

  return (
    <main className="lobby-hub">
      <div className="lobby-inner">
        <div className="lobby-header">
          <div className="lobby-user-pill">
            <span
              className="lobby-user-dot"
              style={{ backgroundColor: userColor, boxShadow: `0 0 8px ${userColor}` }}
            />
            <span>{userName}</span>
          </div>
          <button type="button" className="lobby-signout" onClick={handleSignOut}>
            <LogOut size={16} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Выйти
          </button>
        </div>

        {spaces.length > 0 && (
          <section className="lobby-card">
            <h2 className="lobby-card-title">Мои пространства</h2>
            <div className="lobby-list">
              {spaces.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  className="lobby-space-btn"
                  disabled={loading}
                  onClick={() => handleOpenSpace(sp)}
                >
                  <span>{sp.title}</span>
                  <ArrowRight size={16} color="#A855F7" />
                </button>
              ))}
            </div>
          </section>
        )}

        <form className="lobby-card" onSubmit={handleCreate}>
          <h2 className="lobby-card-title">
            <Sparkles size={15} color="#A855F7" style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Создать комнату (до 10 человек)
          </h2>
          <div className="lobby-row">
            <input
              type="text"
              className="lobby-input"
              placeholder="Название комнаты"
              maxLength={64}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              disabled={loading}
            />
            <button type="submit" className="lobby-btn-primary" disabled={loading}>
              <Plus size={16} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Создать
            </button>
          </div>
        </form>

        <form className="lobby-card" onSubmit={handleJoin}>
          <h2 className="lobby-card-title">Войти по приглашению</h2>
          <div className="lobby-row">
            <input
              type="text"
              className="lobby-input"
              placeholder="Код приглашения"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              disabled={loading}
            />
            <button
              type="submit"
              className="lobby-btn-primary"
              disabled={loading || !inviteCode.trim()}
            >
              Войти
            </button>
          </div>
        </form>

        {error && <div className="lobby-error">{error}</div>}
      </div>
    </main>
  );
}
