import { supabase } from '@/lib/supabase';
import type { Message, MessageType } from '@/types/database';

export interface ReactionRow {
  id: string;
  message_id: string;
  member_id: string;
  emoji: string;
}

export async function fetchMessages(spaceId: string, limit = 50): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('space_id', spaceId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return ((data ?? []) as Message[]).reverse();
}

export async function fetchOlderMessages(
  spaceId: string,
  beforeIso: string,
  limit = 40
): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('space_id', spaceId)
    .lt('created_at', beforeIso)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return ((data ?? []) as Message[]).reverse();
}

export async function fetchReactionsForMessages(messageIds: string[]): Promise<ReactionRow[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await supabase
    .from('reactions')
    .select('id, message_id, member_id, emoji')
    .in('message_id', messageIds);

  if (error) return [];
  return (data ?? []) as ReactionRow[];
}

export async function sendMessage(params: {
  spaceId: string;
  senderId: string;
  messageType: MessageType;
  content?: string | null;
  mediaUrl?: string | null;
  replyToId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<Message> {
  const { data, error } = await supabase
    .from('messages')
    .insert({
      space_id: params.spaceId,
      sender_id: params.senderId,
      message_type: params.messageType,
      content: params.content ?? null,
      media_url: params.mediaUrl ?? null,
      reply_to_id: params.replyToId ?? null,
      payload: params.payload ?? {},
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as Message;
}

export async function deleteMessageForMe(messageId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_message_for_me', {
    p_message_id: messageId,
  });
  if (error) throw new Error(error.message);
}

export async function deleteMessageForAll(messageId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_message_for_all', {
    p_message_id: messageId,
  });
  if (error) throw new Error(error.message);
}

export async function toggleReaction(params: {
  messageId: string;
  memberId: string;
  emoji: string;
  existingReactionId?: string;
}): Promise<void> {
  if (params.existingReactionId) {
    await supabase.from('reactions').delete().eq('id', params.existingReactionId);
  } else {
    await supabase.from('reactions').insert({
      message_id: params.messageId,
      member_id: params.memberId,
      emoji: params.emoji,
    });
  }
}

export async function uploadSquarePhotoWebP(
  spaceId: string,
  blob: Blob
): Promise<string> {
  return uploadChatMedia(spaceId, blob, 'webp', 'image/webp');
}

export async function uploadChatMedia(
  spaceId: string,
  blob: Blob,
  ext: string,
  contentType: string
): Promise<string> {
  const fileName = `${spaceId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await supabase.storage
    .from('spaira-media')
    .upload(fileName, blob, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });

  if (!error) {
    const { data } = supabase.storage.from('spaira-media').getPublicUrl(fileName);
    return data.publicUrl;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось обработать медиафайл'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Compresses a gallery image to high-quality WebP while preserving its ORIGINAL aspect ratio
 * and stripping EXIF metadata.
 */
export async function processGalleryImageWebP(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      i.src = url;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('WebP export failed'))),
        'image/webp',
        0.88
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
