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

export async function softDeleteMessage(messageId: string): Promise<void> {
  const { error } = await supabase
    .from('messages')
    .update({ is_deleted: true, content: null, media_url: null })
    .eq('id', messageId);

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
  const fileName = `${spaceId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;

  const { error } = await supabase.storage
    .from('spaira-media')
    .upload(fileName, blob, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });

  if (!error) {
    const { data } = supabase.storage.from('spaira-media').getPublicUrl(fileName);
    return data.publicUrl;
  }

  // Fallback to compact WebP Data URL if storage bucket isn't provisioned yet
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось обработать изображение'));
    reader.readAsDataURL(blob);
  });
}
