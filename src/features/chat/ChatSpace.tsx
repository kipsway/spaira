import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Copy, Plus, Reply, Settings, Trash2, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import { ChatGameCapsule, GameSessionModal } from '@/features/chat/GameSessionModal';
import { SquarePhotoEditor } from '@/features/chat/SquarePhotoEditor';
import { SettingsSheet } from '@/features/settings/SettingsSheet';
import {
  enqueueOfflineMessage,
  getQueuedMessages,
  removeQueuedMessage,
} from '@/lib/offlineQueue';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  fetchMessages,
  fetchOlderMessages,
  fetchReactionsForMessages,
  sendMessage,
  softDeleteMessage,
  toggleReaction,
  uploadSquarePhotoWebP,
  type ReactionRow,
} from '@/services/chatService';
import { fetchActiveGameSession } from '@/services/gameSessionService';
import { useAppStore } from '@/store/useAppStore';
import type { GameSession, Message } from '@/types/database';
import './ChatSpace.css';

const QUICK_EMOJIS = ['❤️', '🔥', '😂', '👍'];

interface SwipeableMessageProps {
  msg: Message;
  isOwn: boolean;
  onSwipeReply: (msg: Message) => void;
  children: React.ReactNode;
}

function SwipeableMessage({ msg, isOwn, onSwipeReply, children }: SwipeableMessageProps) {
  const [offsetX, setOffsetX] = useState(0);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const swipingRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (msg.is_deleted || e.touches.length !== 1) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    swipingRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null || startYRef.current === null || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (!swipingRef.current) {
      if (Math.abs(dy) > Math.abs(dx)) {
        startXRef.current = null;
        return;
      }
      if (dx < -8) {
        swipingRef.current = true;
      }
    }

    if (swipingRef.current) {
      const clamped = Math.max(-64, Math.min(0, dx));
      setOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (swipingRef.current && offsetX <= -44) {
      onSwipeReply(msg);
    }
    startXRef.current = null;
    startYRef.current = null;
    swipingRef.current = false;
    setOffsetX(0);
  };

  const progress = Math.min(1, Math.abs(offsetX) / 44);

  return (
    <div
      className="chat-msg-swipe-wrap"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {offsetX < -6 && (
        <div
          className="chat-msg-swipe-reply-hint"
          style={{
            opacity: progress,
            transform: `scale(${0.75 + progress * 0.25})`,
          }}
        >
          <Reply size={15} />
        </div>
      )}
      <div
        className={`chat-msg-row ${isOwn ? 'chat-msg-row--own' : 'chat-msg-row--other'}`}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: swipingRef.current ? 'none' : 'transform 280ms var(--ease-bounce)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ChatSpace() {
  const { user, currentSpace, members, isOnline, setGestureLocked } = useAppStore();

  const myMember = useMemo(
    () => members.find((m) => m.user_id === user?.id) ?? null,
    [members, user?.id]
  );

  const [messages, setMessages] = useState<Message[]>([]);
  const [reactions, setReactions] = useState<ReactionRow[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [activeMsgId, setActiveMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [activeSession, setActiveSession] = useState<GameSession | null>(null);
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    });
  };

  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;

    fetchMessages(currentSpace.id)
      .then(async (msgs) => {
        setMessages(msgs);
        const rx = await fetchReactionsForMessages(msgs.map((m) => m.id));
        setReactions(rx);
        scrollToBottom();
      })
      .catch(console.error);

    const channel = supabase
      .channel(`space-chat:${currentSpace.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `space_id=eq.${currentSpace.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as Message;
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            );
            scrollToBottom();
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Message;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reactions' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const rx = payload.new as ReactionRow;
            setReactions((prev) => (prev.some((r) => r.id === rx.id) ? prev : [...prev, rx]));
          } else if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string }).id;
            if (oldId) setReactions((prev) => prev.filter((r) => r.id !== oldId));
          }
        }
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const { nickname, memberId } = payload as { nickname: string; memberId: string };
        if (memberId === myMember?.id) return;
        setTypingUsers((prev) => (prev.includes(nickname) ? prev : [...prev, nickname]));
        window.setTimeout(() => {
          setTypingUsers((prev) => prev.filter((n) => n !== nickname));
        }, 2200);
      })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [currentSpace?.id, myMember?.id]);

  useEffect(() => {
    setGestureLocked(Boolean(pendingPhoto || lightboxUrl || gameModalOpen || settingsOpen));
    return () => setGestureLocked(false);
  }, [pendingPhoto, lightboxUrl, gameModalOpen, settingsOpen, setGestureLocked]);

  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;
    fetchActiveGameSession(currentSpace.id).then(setActiveSession).catch(console.error);

    const gameChannel = supabase
      .channel(`space-game-session:${currentSpace.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'game_sessions',
          filter: `space_id=eq.${currentSpace.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const s = payload.new as GameSession;
            setActiveSession(s.status === 'active' ? s : null);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(gameChannel);
    };
  }, [currentSpace?.id]);

  const emitTyping = () => {
    if (!myMember || !channelRef.current) return;
    if (typingTimerRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { memberId: myMember.id, nickname: myMember.nickname },
    });
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
    }, 1500);
  };

  useEffect(() => {
    if (!isOnline || !currentSpace || !isSupabaseConfigured) return;

    getQueuedMessages(currentSpace.id)
      .then(async (queued) => {
        for (const item of queued) {
          try {
            const sent = await sendMessage({
              spaceId: item.spaceId,
              senderId: item.senderId,
              messageType: 'text',
              content: item.content,
              replyToId: item.replyToId,
            });
            await removeQueuedMessage(item.clientId);
            setMessages((prev) => [
              ...prev.filter((m) => m.id !== item.clientId && m.id !== sent.id),
              sent,
            ]);
          } catch {
            // Keep in queue
          }
        }
      })
      .catch(console.error);
  }, [isOnline, currentSpace?.id]);

  const handleSendText = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentSpace || !myMember || !text.trim() || sending) return;
    const clean = text.trim();
    setText('');

    if (!isOnline) {
      const clientId = `offline-${Date.now()}`;
      await enqueueOfflineMessage({
        clientId,
        spaceId: currentSpace.id,
        senderId: myMember.id,
        content: clean,
        replyToId: replyTo?.id ?? null,
        createdAt: new Date().toISOString(),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: clientId,
          space_id: currentSpace.id,
          sender_id: myMember.id,
          message_type: 'text',
          content: `${clean} (ожидает сети)`,
          media_url: null,
          payload: { offlinePending: true },
          reply_to_id: replyTo?.id ?? null,
          created_at: new Date().toISOString(),
          is_deleted: false,
        },
      ]);
      setReplyTo(null);
      scrollToBottom();
      return;
    }

    setSending(true);
    try {
      const sent = await sendMessage({
        spaceId: currentSpace.id,
        senderId: myMember.id,
        messageType: 'text',
        content: clean,
        replyToId: replyTo?.id ?? null,
      });
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setReplyTo(null);
      scrollToBottom();
    } finally {
      setSending(false);
    }
  };

  const handleConfirmPhoto = async (webpBlob: Blob) => {
    if (!currentSpace || !myMember) return;
    const mediaUrl = await uploadSquarePhotoWebP(currentSpace.id, webpBlob);
    const sent = await sendMessage({
      spaceId: currentSpace.id,
      senderId: myMember.id,
      messageType: 'photo_square',
      mediaUrl,
      replyToId: replyTo?.id ?? null,
    });
    setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    setPendingPhoto(null);
    setReplyTo(null);
    scrollToBottom();
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!myMember) return;
    const existing = reactions.find(
      (r) => r.message_id === messageId && r.member_id === myMember.id && r.emoji === emoji
    );
    await toggleReaction({
      messageId,
      memberId: myMember.id,
      emoji,
      existingReactionId: existing?.id,
    });
    setActiveMsgId(null);
  };

  const getMemberById = (id: string | null) => members.find((m) => m.id === id);

  return (
    <div className="chat-space">
      <div className="chat-topbar">
        <div className="chat-typing">
          {typingUsers.length > 0 ? `${typingUsers.join(', ')} печатает...` : ''}
        </div>
        <div className="chat-top-actions">
          <button
            type="button"
            className="chat-top-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки комнаты"
          >
            <Settings size={17} />
          </button>
        </div>
      </div>

      {activeSession && (
        <ChatGameCapsule session={activeSession} onOpen={() => setGameModalOpen(true)} />
      )}

      <div
        ref={listRef}
        className="chat-messages"
        onScroll={async (e) => {
          const el = e.currentTarget;
          if (
            el.scrollTop < 24 &&
            !loadingOlder &&
            hasMoreOlder &&
            messages.length > 0 &&
            currentSpace &&
            isSupabaseConfigured
          ) {
            setLoadingOlder(true);
            try {
              const older = await fetchOlderMessages(currentSpace.id, messages[0].created_at);
              if (older.length === 0) {
                setHasMoreOlder(false);
              } else {
                setMessages((prev) => [...older, ...prev]);
              }
            } finally {
              setLoadingOlder(false);
            }
          }
        }}
      >
        {messages.length === 0 ? (
          <div className="chat-empty">Сообщений пока нет</div>
        ) : (
          messages.map((msg) => {
            const author = getMemberById(msg.sender_id);
            const isOwn = msg.sender_id === myMember?.id;
            const repliedMsg = msg.reply_to_id
              ? messages.find((m) => m.id === msg.reply_to_id)
              : null;
            const msgReactions = reactions.filter((r) => r.message_id === msg.id);

            const groupedReactions = msgReactions.reduce<
              Record<string, { count: number; mine: boolean }>
            >((acc, rx) => {
              if (!acc[rx.emoji]) acc[rx.emoji] = { count: 0, mine: false };
              acc[rx.emoji].count += 1;
              if (rx.member_id === myMember?.id) acc[rx.emoji].mine = true;
              return acc;
            }, {});

            return (
              <SwipeableMessage key={msg.id} msg={msg} isOwn={isOwn} onSwipeReply={setReplyTo}>
                {!isOwn && author && <span className="chat-msg-author">{author.nickname}</span>}

                {msg.is_deleted ? (
                  <div className="chat-msg-bubble chat-msg-bubble--other chat-msg-bubble--deleted">
                    Сообщение удалено
                  </div>
                ) : msg.message_type === 'photo_square' && msg.media_url ? (
                  <div className="chat-photo-wrap" onClick={() => setLightboxUrl(msg.media_url)}>
                    <img src={msg.media_url} alt="Фото" className="chat-photo-img" loading="lazy" />
                  </div>
                ) : (
                  <div
                    className={`chat-msg-bubble ${
                      isOwn ? 'chat-msg-bubble--own' : 'chat-msg-bubble--other'
                    }`}
                    onClick={() => setActiveMsgId((prev) => (prev === msg.id ? null : msg.id))}
                  >
                    {repliedMsg && (
                      <div className="chat-reply-preview">{repliedMsg.content || 'Фото'}</div>
                    )}
                    {msg.content}
                  </div>
                )}

                {Object.keys(groupedReactions).length > 0 && (
                  <div className="chat-reactions">
                    {Object.entries(groupedReactions).map(([emoji, info]) => (
                      <button
                        key={emoji}
                        type="button"
                        className={`chat-reaction-chip ${
                          info.mine ? 'chat-reaction-chip--mine' : ''
                        }`}
                        onClick={() => handleToggleReaction(msg.id, emoji)}
                      >
                        {emoji} {info.count > 1 ? info.count : ''}
                      </button>
                    ))}
                  </div>
                )}

                {activeMsgId === msg.id && !msg.is_deleted && (
                  <div className="chat-actions-bar">
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        className="chat-emoji-btn"
                        onClick={() => handleToggleReaction(msg.id, em)}
                      >
                        {em}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="chat-action-btn"
                      onClick={() => {
                        setReplyTo(msg);
                        setActiveMsgId(null);
                      }}
                    >
                      <Reply size={15} />
                      Ответить
                    </button>
                    {msg.content && (
                      <button
                        type="button"
                        className="chat-action-btn"
                        onClick={() => {
                          navigator.clipboard?.writeText(msg.content || '');
                          setCopiedMsgId(msg.id);
                          setTimeout(() => setCopiedMsgId(null), 1200);
                          setActiveMsgId(null);
                        }}
                      >
                        <Copy size={15} />
                        {copiedMsgId === msg.id ? 'Готово' : 'Копировать'}
                      </button>
                    )}
                    {isOwn && (
                      <button
                        type="button"
                        className="chat-action-btn chat-action-btn--danger"
                        onClick={() => {
                          softDeleteMessage(msg.id);
                          setActiveMsgId(null);
                        }}
                      >
                        <Trash2 size={15} />
                        Удалить
                      </button>
                    )}
                  </div>
                )}
              </SwipeableMessage>
            );
          })
        )}
      </div>

      {replyTo && (
        <div className="chat-reply-banner">
          <span>Ответ: {replyTo.content || 'Фото'}</span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="Отменить ответ">
            <X size={16} />
          </button>
        </div>
      )}

      <form className="chat-input-bar" onSubmit={handleSendText}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPendingPhoto(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="chat-plus-btn"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Прикрепить фото"
        >
          <Plus size={20} />
        </button>

        <input
          type="text"
          className="chat-input"
          placeholder="Сообщение..."
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            emitTyping();
          }}
        />

        <button type="submit" className="chat-send-btn" disabled={!text.trim() || sending}>
          <ArrowUp size={20} />
        </button>
      </form>

      {pendingPhoto && (
        <SquarePhotoEditor
          file={pendingPhoto}
          onCancel={() => setPendingPhoto(null)}
          onConfirm={handleConfirmPhoto}
        />
      )}

      {lightboxUrl && (
        <Portal>
          <div
            className="chat-lightbox"
            onClick={() => {
              setLightboxUrl(null);
              setLightboxZoom(1);
            }}
          >
            <button
              type="button"
              className="chat-lightbox-close"
              onClick={() => {
                setLightboxUrl(null);
                setLightboxZoom(1);
              }}
              aria-label="Закрыть фото"
            >
              <X size={20} />
            </button>
            <img
              src={lightboxUrl}
              alt="Просмотр фото"
              style={{
                maxWidth: '100%',
                maxHeight: '88dvh',
                borderRadius: 16,
                transform: `scale(${lightboxZoom})`,
                transition: 'transform 200ms var(--ease-spring)',
                cursor: lightboxZoom > 1 ? 'zoom-out' : 'zoom-in',
              }}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxZoom((z) => (z === 1 ? 2 : 1));
              }}
            />
          </div>
        </Portal>
      )}

      {gameModalOpen && activeSession && currentSpace && myMember && (
        <GameSessionModal
          session={activeSession}
          spaceId={currentSpace.id}
          myMember={myMember}
          members={members}
          isOwner={currentSpace.owner_id === user?.id}
          onClose={() => setGameModalOpen(false)}
          onSessionUpdated={setActiveSession}
        />
      )}

      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
