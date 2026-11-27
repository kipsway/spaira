import { useCallback, useEffect, useState } from 'react';
import { SpaceIndicator } from '@/components/navigation/SpaceIndicator';
import { SpacePager } from '@/components/navigation/SpacePager';
import { AiChatSpace } from '@/features/ai/AiChatSpace';
import { ArcadeSpace } from '@/features/arcade/ArcadeSpace';
import { ChatSpace } from '@/features/chat/ChatSpace';
import { DrawingSpace } from '@/features/drawings/DrawingSpace';
import { SplashSpace } from '@/features/splash/SplashSpace';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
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

  // Sync space updates & subtle in-app notifications when away from chat
  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;

    const myMember = members.find((m) => m.user_id === user?.id);

    const channel = supabase
      .channel(`space-meta:${currentSpace.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'spaces',
          filter: `id=eq.${currentSpace.id}`,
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
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `space_id=eq.${currentSpace.id}`,
        },
        (payload) => {
          const msg = payload.new as Message;
          if (msg.sender_id === myMember?.id) return;
          if (activeSpaceIndex !== 2 && activeSpaceIndex !== 1) {
            const author = members.find((m) => m.id === msg.sender_id)?.nickname || 'Чат';
            const preview = msg.content ? msg.content.slice(0, 42) : 'Новое фото';
            setToast(`${author}: ${preview}`);
            window.setTimeout(() => setToast(null), 3200);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentSpace?.id, activeSpaceIndex, members, user?.id, setCurrentSpace, setMembers]);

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
            background: 'rgba(239, 68, 68, 0.18)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            color: '#fca5a5',
            fontSize: '0.75rem',
            pointerEvents: 'none',
          }}
        >
          Нет сети · офлайн-очередь активна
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
            padding: '6px 14px',
            borderRadius: 9999,
            background: 'rgba(16, 16, 18, 0.94)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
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
