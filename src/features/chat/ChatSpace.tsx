import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  Camera,
  Copy,
  Image as ImageIcon,
  MoreHorizontal,
  Plus,
  Reply,
  Settings,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { Portal } from '@/components/Portal';
import { CameraCaptureModal } from '@/features/chat/CameraCaptureModal';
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
  deleteMessageForAll,
  deleteMessageForMe,
  fetchMessages,
  fetchOlderMessages,
  fetchReactionsForMessages,
  processGalleryImageWebP,
  sendMessage,
  toggleReaction,
  uploadChatMedia,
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
  const [deleteTargetMsg, setDeleteTargetMsg] = useState<Message | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  // Media states
  const [mediaSheetOpen, setMediaSheetOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'photo' | 'video' | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{
    msg: Message;
    url: string;
    kind: 'image' | 'video';
  } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [activeSession, setActiveSession] = useState<GameSession | null>(null);
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const plusHoldTimerRef = useRef<number | null>(null);
  const plusTriggeredVideoRef = useRef(false);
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

    const spaceId = currentSpace.id;

    const syncLatest = () => {
      fetchMessages(spaceId)
        .then(async (msgs) => {
          setMessages((prev) => {
            const pending = prev.filter((m) => m.id.startsWith('temp-'));
            const merged = [...msgs];
            for (const p of pending) {
              if (!merged.some((m) => m.id === p.id)) merged.push(p);
            }
            return merged;
          });
          const rx = await fetchReactionsForMessages(msgs.map((m) => m.id));
          setReactions(rx);
        })
        .catch(console.error);
    };

    syncLatest();
    scrollToBottom();

    const channel = supabase
      .channel(`space-chat:${spaceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `space_id=eq.${spaceId}`,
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
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          syncLatest();
        }
      });

    channelRef.current = channel;

    const handleVisibility = () => {
      if (!document.hidden) syncLatest();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveMsgId(null);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('focus', syncLatest);

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focus', syncLatest);
    };
  }, [currentSpace?.id, myMember?.id]);

  // Reset plus-button hold state whenever camera modal closes
  useEffect(() => {
    if (!cameraMode) {
      if (plusHoldTimerRef.current) {
        window.clearTimeout(plusHoldTimerRef.current);
        plusHoldTimerRef.current = null;
      }
      plusTriggeredVideoRef.current = false;
    }
  }, [cameraMode]);

  useEffect(() => {
    if (!activeMsgId) return;
    requestAnimationFrame(() => {
      const el = document.getElementById(`chat-actions-${activeMsgId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [activeMsgId]);

  useEffect(() => {
    setGestureLocked(
      Boolean(
        pendingPhoto ||
          lightboxMedia ||
          gameModalOpen ||
          settingsOpen ||
          mediaSheetOpen ||
          cameraMode ||
          deleteTargetMsg
      )
    );
    return () => setGestureLocked(false);
  }, [
    pendingPhoto,
    lightboxMedia,
    gameModalOpen,
    settingsOpen,
    mediaSheetOpen,
    cameraMode,
    deleteTargetMsg,
    setGestureLocked,
  ]);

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
    if (!currentSpace || !myMember || !text.trim()) return;
    const clean = text.trim();
    const replyId = replyTo?.id ?? null;
    setText('');
    setReplyTo(null);

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMsg: Message = {
      id: tempId,
      space_id: currentSpace.id,
      sender_id: myMember.id,
      message_type: 'text',
      content: isOnline ? clean : `${clean} (ожидает сети)`,
      media_url: null,
      payload: isOnline ? {} : { offlinePending: true },
      reply_to_id: replyId,
      created_at: new Date().toISOString(),
      is_deleted: false,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    scrollToBottom();

    if (!isOnline) {
      await enqueueOfflineMessage({
        clientId: tempId,
        spaceId: currentSpace.id,
        senderId: myMember.id,
        content: clean,
        replyToId: replyId,
        createdAt: optimisticMsg.created_at,
      });
      return;
    }

    try {
      const sent = await sendMessage({
        spaceId: currentSpace.id,
        senderId: myMember.id,
        messageType: 'text',
        content: clean,
        replyToId: replyId,
      });
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        return withoutTemp.some((m) => m.id === sent.id) ? withoutTemp : [...withoutTemp, sent];
      });
    } catch {
      await enqueueOfflineMessage({
        clientId: tempId,
        spaceId: currentSpace.id,
        senderId: myMember.id,
        content: clean,
        replyToId: replyId,
        createdAt: optimisticMsg.created_at,
      });
    }
  };

  const handleGalleryFile = async (file: File) => {
    if (!currentSpace || !myMember) return;
    const webpBlob = await processGalleryImageWebP(file);
    const mediaUrl = await uploadSquarePhotoWebP(currentSpace.id, webpBlob);
    const sent = await sendMessage({
      spaceId: currentSpace.id,
      senderId: myMember.id,
      messageType: 'photo_square',
      mediaUrl,
      replyToId: replyTo?.id ?? null,
      payload: { mediaKind: 'gallery' },
    });
    setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    setReplyTo(null);
    scrollToBottom();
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
      payload: { mediaKind: 'camera_square' },
    });
    setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    setPendingPhoto(null);
    setReplyTo(null);
    scrollToBottom();
  };

  const handleCaptureVideo = async (blob: Blob, ext: string, contentType: string) => {
    if (!currentSpace || !myMember) return;
    setCameraMode(null);
    const mediaUrl = await uploadChatMedia(currentSpace.id, blob, ext, contentType);
    const sent = await sendMessage({
      spaceId: currentSpace.id,
      senderId: myMember.id,
      messageType: 'photo_square',
      mediaUrl,
      replyToId: replyTo?.id ?? null,
      payload: { mediaKind: 'video' },
    });
    setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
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

  const handleDeleteForMe = async () => {
    if (!deleteTargetMsg || !myMember) return;
    const target = deleteTargetMsg;
    setDeleteTargetMsg(null);
    setActiveMsgId(null);
    setLightboxMedia(null);
    // Hide locally right away
    setMessages((prev) => prev.filter((m) => m.id !== target.id));
    if (!target.id.startsWith('temp-')) {
      await deleteMessageForMe(target.id).catch(console.error);
    }
  };

  const handleDeleteForAll = async () => {
    if (!deleteTargetMsg) return;
    const target = deleteTargetMsg;
    setDeleteTargetMsg(null);
    setActiveMsgId(null);
    setLightboxMedia(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === target.id ? { ...m, is_deleted: true, content: null, media_url: null } : m
      )
    );
    if (!target.id.startsWith('temp-')) {
      await deleteMessageForAll(target.id).catch(console.error);
    }
  };

  const clearPlusTimer = () => {
    if (plusHoldTimerRef.current) {
      window.clearTimeout(plusHoldTimerRef.current);
      plusHoldTimerRef.current = null;
    }
  };

  const handlePlusPointerDown = () => {
    clearPlusTimer();
    plusTriggeredVideoRef.current = false;
    plusHoldTimerRef.current = window.setTimeout(() => {
      plusHoldTimerRef.current = null;
      plusTriggeredVideoRef.current = true;
      setCameraMode('video');
    }, 300);
  };

  const handlePlusPointerUp = () => {
    const wasPendingShortTap = plusHoldTimerRef.current !== null && !plusTriggeredVideoRef.current;
    clearPlusTimer();
    plusTriggeredVideoRef.current = false;
    if (wasPendingShortTap) {
      setMediaSheetOpen(true);
    }
  };

  const handlePlusPointerCancel = () => {
    clearPlusTimer();
    plusTriggeredVideoRef.current = false;
  };

  const getMemberById = (id: string | null) => members.find((m) => m.id === id);

  const visibleMessages = useMemo(
    () =>
      myMember
        ? messages.filter((m) => !(m.hidden_for || []).includes(myMember.id))
        : messages,
    [messages, myMember]
  );

  const canDeleteForAll = (msg: Message) =>
    msg.sender_id === myMember?.id || currentSpace?.owner_id === user?.id;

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
        onClick={() => setActiveMsgId(null)}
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
        {visibleMessages.length === 0 ? (
          <div className="chat-empty">Сообщений пока нет</div>
        ) : (
          visibleMessages.map((msg) => {
            const author = getMemberById(msg.sender_id);
            const isOwn = msg.sender_id === myMember?.id;
            const repliedMsg = msg.reply_to_id
              ? visibleMessages.find((m) => m.id === msg.reply_to_id)
              : null;
            const msgReactions = reactions.filter((r) => r.message_id === msg.id);
            const mediaKind = (msg.payload as { mediaKind?: string } | undefined)?.mediaKind;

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
                  mediaKind === 'video' ? (
                    <div
                      className="chat-video-square-wrap"
                      onClick={() =>
                        setLightboxMedia({ msg, url: msg.media_url!, kind: 'video' })
                      }
                    >
                      <button
                        type="button"
                        className="chat-media-more-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMsgId((prev) => (prev === msg.id ? null : msg.id));
                        }}
                        aria-label="Действия с видео"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      <video
                        src={msg.media_url}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="chat-photo-img"
                      />
                    </div>
                  ) : mediaKind === 'gallery' ? (
                    <div
                      className="chat-gallery-wrap"
                      onClick={() =>
                        setLightboxMedia({ msg, url: msg.media_url!, kind: 'image' })
                      }
                    >
                      <button
                        type="button"
                        className="chat-media-more-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMsgId((prev) => (prev === msg.id ? null : msg.id));
                        }}
                        aria-label="Действия с фото"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      <img src={msg.media_url} alt="Фото" className="chat-gallery-img" loading="lazy" />
                    </div>
                  ) : (
                    <div
                      className="chat-photo-wrap"
                      onClick={() =>
                        setLightboxMedia({ msg, url: msg.media_url!, kind: 'image' })
                      }
                    >
                      <button
                        type="button"
                        className="chat-media-more-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMsgId((prev) => (prev === msg.id ? null : msg.id));
                        }}
                        aria-label="Действия с фото"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      <img src={msg.media_url} alt="Фото 1:1" className="chat-photo-img" loading="lazy" />
                    </div>
                  )
                ) : (
                  <div
                    className={`chat-msg-bubble ${
                      isOwn ? 'chat-msg-bubble--own' : 'chat-msg-bubble--other'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMsgId((prev) => (prev === msg.id ? null : msg.id));
                    }}
                  >
                    {repliedMsg && (
                      <div className="chat-reply-preview">{repliedMsg.content || 'Медиа'}</div>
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
                  <div
                    id={`chat-actions-${msg.id}`}
                    className="chat-actions-bar"
                    onClick={(e) => e.stopPropagation()}
                  >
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
                    <button
                      type="button"
                      className="chat-action-btn chat-action-btn--danger"
                      onClick={() => {
                        setDeleteTargetMsg(msg);
                        setActiveMsgId(null);
                      }}
                    >
                      <Trash2 size={15} />
                      Удалить
                    </button>
                  </div>
                )}
              </SwipeableMessage>
            );
          })
        )}
      </div>

      {replyTo && (
        <div className="chat-reply-banner">
          <span>Ответ: {replyTo.content || 'Медиа'}</span>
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
            if (file) {
              handleGalleryFile(file).catch(console.error);
            }
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="chat-plus-btn"
          onPointerDown={handlePlusPointerDown}
          onPointerUp={handlePlusPointerUp}
          onPointerLeave={handlePlusPointerCancel}
          onPointerCancel={handlePlusPointerCancel}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Медиа"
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

        <button type="submit" className="chat-send-btn" disabled={!text.trim()}>
          <ArrowUp size={20} />
        </button>
      </form>

      {mediaSheetOpen && (
        <Portal>
          <div className="chat-media-sheet-overlay" onClick={() => setMediaSheetOpen(false)}>
            <div className="chat-media-sheet" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="chat-media-option"
                onClick={() => {
                  setMediaSheetOpen(false);
                  setCameraMode('photo');
                }}
              >
                <Camera size={20} />
                <span>Сделать фото сейчас</span>
              </button>
              <button
                type="button"
                className="chat-media-option"
                onClick={() => {
                  setMediaSheetOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                <ImageIcon size={20} />
                <span>Выбрать из галереи</span>
              </button>
              <button
                type="button"
                className="chat-media-option"
                onClick={() => {
                  setMediaSheetOpen(false);
                  setCameraMode('video');
                }}
              >
                <Video size={20} />
                <span>Записать квадратный кружок</span>
              </button>
            </div>
          </div>
        </Portal>
      )}

      {deleteTargetMsg && (
        <Portal>
          <div className="chat-delete-modal" onClick={() => setDeleteTargetMsg(null)}>
            <div className="chat-delete-sheet" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="chat-media-option"
                style={{ color: '#f87171', justifyContent: 'center' }}
                onClick={handleDeleteForMe}
              >
                Удалить у меня
              </button>
              {canDeleteForAll(deleteTargetMsg) && (
                <button
                  type="button"
                  className="chat-media-option"
                  style={{ color: '#f87171', justifyContent: 'center' }}
                  onClick={handleDeleteForAll}
                >
                  Удалить у всех
                </button>
              )}
              <button
                type="button"
                className="chat-media-option"
                style={{ justifyContent: 'center' }}
                onClick={() => setDeleteTargetMsg(null)}
              >
                Отмена
              </button>
            </div>
          </div>
        </Portal>
      )}

      {cameraMode && (
        <CameraCaptureModal
          mode={cameraMode}
          onClose={() => setCameraMode(null)}
          onCapturePhoto={(blob) => {
            setCameraMode(null);
            const file = new File([blob], 'camera.webp', { type: 'image/webp' });
            setPendingPhoto(file);
          }}
          onCaptureVideo={handleCaptureVideo}
        />
      )}

      {pendingPhoto && (
        <SquarePhotoEditor
          file={pendingPhoto}
          onCancel={() => setPendingPhoto(null)}
          onConfirm={handleConfirmPhoto}
        />
      )}

      {lightboxMedia && (
        <Portal>
          <div
            className="chat-lightbox"
            onClick={() => {
              setLightboxMedia(null);
              setLightboxZoom(1);
            }}
          >
            <button
              type="button"
              className="chat-lightbox-close"
              style={{ right: 64 }}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTargetMsg(lightboxMedia.msg);
              }}
              aria-label="Удалить медиа"
            >
              <Trash2 size={18} color="#f87171" />
            </button>
            <button
              type="button"
              className="chat-lightbox-close"
              onClick={() => {
                setLightboxMedia(null);
                setLightboxZoom(1);
              }}
              aria-label="Закрыть"
            >
              <X size={20} />
            </button>
            {lightboxMedia.kind === 'video' ? (
              <video
                src={lightboxMedia.url}
                autoPlay
                loop
                playsInline
                controls
                style={{
                  width: 'min(90vw, 400px)',
                  aspectRatio: '1 / 1',
                  objectFit: 'cover',
                  borderRadius: 28,
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <img
                src={lightboxMedia.url}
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
            )}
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
