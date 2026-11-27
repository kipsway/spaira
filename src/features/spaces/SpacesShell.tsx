import { useCallback, useEffect, useState } from 'react';
import { SpaceIndicator } from '@/components/navigation/SpaceIndicator';
import { SpacePager } from '@/components/navigation/SpacePager';
import { AiChatSpace } from '@/features/ai/AiChatSpace';
import { ArcadeSpace } from '@/features/arcade/ArcadeSpace';
import { ChatSpace } from '@/features/chat/ChatSpace';
import { DrawingSpace } from '@/features/drawings/DrawingSpace';
import { SplashSpace } from '@/features/splash/SplashSpace';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { fetchSpaceMembers } from '@/services/spaceService';
import { useAppStore } from '@/store/useAppStore';
import type { Message, Space, SpaceIndex } from '@/types/database';

export function SpacesShell() {
  const {
    activeSpaceIndex,
    isGestureLocked,
    currentSpace,
    isOnline,
    members,
    user,
    setActiveSpaceIndex,
    setCurrentSpace,
    setMembers,
  } = useAppStore();

  const [toast, setToast] = useState<string | null>(null);

  // Sync space metadata, members list (joins/kicks/updates), and in-app notifications in real time
  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;

    const spaceId = currentSpace.id;

    const syncMembers = () => {
      fetchSpaceMembers(spaceId)
        .then((fresh) => {
          // If current user was kicked/removed from the space, exit cleanly
          if (user && !fresh.some((m) => m.user_id === user.id)) {
            setCurrentSpace(null);
            setMembers([]);
            return;
          }
          setMembers(fresh);
        })
        .catch(console.error);
    };

    // Initial sync on mount
    syncMembers();

    const channel = supabase
      .channel(`space-meta:${spaceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'spaces',
          filter: `id=eq.${spaceId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setCurrentSpace(null);
            setMembers([]);
          } else if (payload.eventType === 'UPDATE') {
            setCurrentSpace(payload.new as Space);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'members',
          filter: `space_id=eq.${spaceId}`,
        },
        () => {
          syncMembers();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `space_id=eq.${spaceId}`,
        },
        (payload) => {
          const msg = payload.new as Message;
          const myMember = useAppStore
            .getState()
            .members.find((m) => m.user_id === user?.id);
          if (msg.sender_id === myMember?.id) return;
          if (activeSpaceIndex !== 2 && activeSpaceIndex !== 1) {
            const author =
              useAppStore.getState().members.find((m) => m.id === msg.sender_id)?.nickname ||
              'Чат';
            const preview = msg.content ? msg.content.slice(0, 42) : 'Новое медиа';
            setToast(`${author}: ${preview}`);
            window.setTimeout(() => setToast(null), 3200);
          }
        }
      )
      .subscribe();

    // Re-sync members when returning to the app/tab on mobile
    const handleVisibility = () => {
      if (!document.hidden) syncMembers();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', syncMembers);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', syncMembers);
    };
  }, [currentSpace?.id, activeSpaceIndex, user?.id, setCurrentSpace, setMembers]);

  // Keep unused members reference clean if needed
  void members;

  const renderSpace = useCallback(
    (index: SpaceIndex) => {
      if (!currentSpace) return null;

      if (index === 1) {
        return <SplashSpace space={currentSpace} isActive={activeSpaceIndex === 1} />;
      }
      if (index === 2) {
        return <ChatSpace />;
      }
      if (index === 3) {
        return <DrawingSpace />;
      }
      if (index === 4) {
        return <AiChatSpace />;
      }
      return <ArcadeSpace />;
    },
    [activeSpaceIndex, currentSpace]
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100dvh', background: '#000000' }}>
      {!isOnline && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(8px + var(--sat))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 300,
            padding: '4px 12px',
            borderRadius: 9999,
            background: 'rgba(248, 113, 113, 0.16)',
            border: '1px solid rgba(248, 113, 113, 0.45)',
            color: '#f87171',
            fontSize: '0.75rem',
            pointerEvents: 'none',
          }}
        >
          Нет сети · офлайн-очередь
        </div>
      )}

      {toast && (
        <button
          type="button"
          onClick={() => {
            setToast(null);
            setActiveSpaceIndex(2);
          }}
          style={{
            position: 'fixed',
            top: 'calc(10px + var(--sat))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 290,
            padding: '8px 14px',
            borderRadius: 14,
            background: 'rgba(17, 17, 20, 0.94)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            color: '#ffffff',
            fontSize: '0.75rem',
            maxWidth: '82vw',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {toast}
        </button>
      )}

      <SpacePager
        activeIndex={activeSpaceIndex}
        isLocked={isGestureLocked}
        onChangeIndex={setActiveSpaceIndex}
        renderSpace={renderSpace}
        leftRailOverlay={
          <SpaceIndicator activeIndex={activeSpaceIndex} onSelect={setActiveSpaceIndex} />
        }
      />
    </div>
  );
}
