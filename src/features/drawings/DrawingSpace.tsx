import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brush, Users, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import {
  DrawingEditor,
  type LiveStrokeSegment,
  type RemoteCursor,
} from '@/features/drawings/DrawingEditor';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  fetchSpaceDrawings,
  saveDrawingSnapshot,
  sortDrawingsStrict,
} from '@/services/drawingService';
import { useAppStore } from '@/store/useAppStore';
import type { Drawing } from '@/types/database';
import './DrawingSpace.css';

interface DrawingPresence {
  memberId: string;
  nickname: string;
  colorHex: string;
  viewingDrawingId: string | null;
  editingDrawingId: string | null;
}

export function DrawingSpace() {
  const { user, currentSpace, members, setGestureLocked } = useAppStore();

  const myMember = useMemo(
    () => members.find((m) => m.user_id === user?.id) ?? null,
    [members, user?.id]
  );

  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [editingDrawing, setEditingDrawing] = useState<Drawing | null>(null);
  const [viewingDrawing, setViewingDrawing] = useState<Drawing | null>(null);
  const [presences, setPresences] = useState<DrawingPresence[]>([]);
  const [remoteCursors, setRemoteCursors] = useState<RemoteCursor[]>([]);

  const broadcastChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const remoteStrokeHandlerRef = useRef<((segments: LiveStrokeSegment[]) => void) | null>(null);

  useEffect(() => {
    if (!currentSpace || !isSupabaseConfigured) return;

    fetchSpaceDrawings(currentSpace.id).then(setDrawings).catch(console.error);

    const dbChannel = supabase
      .channel(`space-drawings:${currentSpace.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'drawings',
          filter: `space_id=eq.${currentSpace.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as Drawing;
            setDrawings((prev) =>
              prev.some((d) => d.id === incoming.id) ? prev : [...prev, incoming]
            );
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Drawing;
            setDrawings((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
          }
        }
      )
      .subscribe();

    const strokeChannel = supabase
      .channel(`space-canvas:${currentSpace.id}`)
      .on('broadcast', { event: 'stroke_batch' }, ({ payload }) => {
        const data = payload as {
          memberId: string;
          nickname: string;
          colorHex: string;
          segments: LiveStrokeSegment[];
          cursor: { x: number; y: number };
        };
        if (data.memberId === myMember?.id) return;

        remoteStrokeHandlerRef.current?.(data.segments);

        setRemoteCursors((prev) => {
          const next = prev.filter((c) => c.memberId !== data.memberId);
          return [
            ...next,
            {
              memberId: data.memberId,
              nickname: data.nickname,
              colorHex: data.colorHex,
              x: data.cursor.x,
              y: data.cursor.y,
              updatedAt: Date.now(),
            },
          ];
        });
      })
      .subscribe();

    broadcastChannelRef.current = strokeChannel;

    return () => {
      supabase.removeChannel(dbChannel);
      supabase.removeChannel(strokeChannel);
      broadcastChannelRef.current = null;
    };
  }, [currentSpace?.id, myMember?.id, members.length]);

  // Prune stale remote cursors every 600ms
  useEffect(() => {
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 1600;
      setRemoteCursors((prev) => prev.filter((c) => c.updatedAt > cutoff));
    }, 600);
    return () => window.clearInterval(timer);
  }, []);

  // Presence channel for viewing/editing indicators
  useEffect(() => {
    if (!currentSpace || !myMember || !isSupabaseConfigured) return;

    const channel = supabase.channel(`space-drawing-presence:${currentSpace.id}`, {
      config: { presence: { key: myMember.id } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<DrawingPresence>();
        const list = Object.values(state).flat();
        setPresences(list);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            memberId: myMember.id,
            nickname: myMember.nickname,
            colorHex: myMember.color_hex,
            viewingDrawingId: viewingDrawing?.id ?? null,
            editingDrawingId: editingDrawing?.id ?? null,
          });
        }
      });

    presenceChannelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      presenceChannelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSpace?.id, myMember?.id]);

  // Update presence when user opens or closes a drawing
  useEffect(() => {
    if (!presenceChannelRef.current || !myMember) return;
    presenceChannelRef.current.track({
      memberId: myMember.id,
      nickname: myMember.nickname,
      colorHex: myMember.color_hex,
      viewingDrawingId: viewingDrawing?.id ?? null,
      editingDrawingId: editingDrawing?.id ?? null,
    });
  }, [editingDrawing?.id, viewingDrawing?.id, myMember]);

  // Lock vertical space swipe when editor or fullscreen viewer is open
  useEffect(() => {
    setGestureLocked(Boolean(editingDrawing || viewingDrawing));
    return () => setGestureLocked(false);
  }, [editingDrawing, viewingDrawing, setGestureLocked]);

  const orderedDrawings = useMemo(
    () => sortDrawingsStrict(drawings, members, myMember?.id ?? null),
    [drawings, members, myMember?.id]
  );

  const handleEmitStrokeBatch = useCallback(
    (segments: LiveStrokeSegment[], cursor: { x: number; y: number }) => {
      if (!myMember || !broadcastChannelRef.current) return;
      broadcastChannelRef.current.send({
        type: 'broadcast',
        event: 'stroke_batch',
        payload: {
          memberId: myMember.id,
          nickname: myMember.nickname,
          colorHex: myMember.color_hex,
          segments,
          cursor,
        },
      });
    },
    [myMember]
  );

  const registerRemoteStrokeHandler = useCallback(
    (handler: (segments: LiveStrokeSegment[]) => void) => {
      remoteStrokeHandlerRef.current = handler;
    },
    []
  );

  const handleTileClick = (drawing: Drawing) => {
    const canEdit = drawing.is_shared_canvas || drawing.author_id === myMember?.id;
    if (canEdit) {
      setEditingDrawing(drawing);
    } else {
      setViewingDrawing(drawing);
    }
  };

  const handleSaveDrawing = async (blob: Blob) => {
    if (!editingDrawing || !currentSpace) return;
    const nextVersion = (editingDrawing.version || 1) + 1;
    const imageUrl = await saveDrawingSnapshot({
      drawingId: editingDrawing.id,
      spaceId: currentSpace.id,
      blob,
      nextVersion,
    });
    setDrawings((prev) =>
      prev.map((d) =>
        d.id === editingDrawing.id ? { ...d, image_url: imageUrl, version: nextVersion } : d
      )
    );
  };

  const getAuthorName = (authorId: string | null) =>
    members.find((m) => m.id === authorId)?.nickname || 'Участник';

  return (
    <div className="draw-space" data-scroll-container="true">
      <div className="draw-grid">
        {orderedDrawings.map((d) => {
          const isMine = !d.is_shared_canvas && d.author_id === myMember?.id;
          const isShared = d.is_shared_canvas;
          const activeUsers = presences.filter(
            (p) =>
              p.memberId !== myMember?.id &&
              (p.editingDrawingId === d.id || p.viewingDrawingId === d.id)
          );

          return (
            <button
              key={d.id}
              type="button"
              className={`draw-tile ${isMine ? 'draw-tile--mine' : ''} ${
                isShared ? 'draw-tile--shared' : ''
              }`}
              onClick={() => handleTileClick(d)}
              aria-label={
                isMine
                  ? 'Мой рисунок'
                  : isShared
                    ? 'Общий холст'
                    : `Рисунок ${getAuthorName(d.author_id)}`
              }
            >
              {d.image_url ? (
                <img src={d.image_url} alt="" className="draw-tile-img" loading="lazy" />
              ) : (
                <div className="draw-tile-empty">
                  {isShared ? <Users size={22} color="#ffffff" /> : <Brush size={20} />}
                </div>
              )}

              {activeUsers.length > 0 && (
                <div className="draw-tile-presence">
                  {activeUsers.map((u) => (
                    <span
                      key={u.memberId}
                      className={`draw-presence-dot ${
                        u.editingDrawingId === d.id ? 'draw-presence-dot--editing' : ''
                      }`}
                      style={{
                        backgroundColor: u.colorHex,
                        boxShadow: `0 0 8px ${u.colorHex}`,
                      }}
                      title={
                        u.editingDrawingId === d.id
                          ? `${u.nickname} рисует`
                          : `${u.nickname} смотрит`
                      }
                    />
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {editingDrawing && (
        <DrawingEditor
          initialImageUrl={editingDrawing.image_url || undefined}
          defaultColor={myMember?.color_hex || '#a855f7'}
          isSharedCanvas={editingDrawing.is_shared_canvas}
          remoteCursors={remoteCursors}
          onEmitStrokeBatch={handleEmitStrokeBatch}
          registerRemoteStrokeHandler={registerRemoteStrokeHandler}
          onClose={() => setEditingDrawing(null)}
          onSave={handleSaveDrawing}
        />
      )}

      {viewingDrawing && (
        <Portal>
          <div className="draw-viewer-overlay" onClick={() => setViewingDrawing(null)}>
            <button
              type="button"
              className="draw-viewer-close"
              onClick={() => setViewingDrawing(null)}
              aria-label="Закрыть просмотр"
            >
              <X size={20} />
            </button>
            {viewingDrawing.image_url ? (
              <img
                src={viewingDrawing.image_url}
                alt=""
                style={{
                  width: 'min(90vw, 420px)',
                  aspectRatio: '1 / 1',
                  borderRadius: 18,
                  objectFit: 'cover',
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <div style={{ color: '#71717a', fontSize: '0.875rem' }}>Пока пусто</div>
            )}
            <div className="draw-viewer-author">{getAuthorName(viewingDrawing.author_id)}</div>
          </div>
        </Portal>
      )}
    </div>
  );
}
