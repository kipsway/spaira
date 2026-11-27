import { supabase } from '@/lib/supabase';
import type { Drawing, Member } from '@/types/database';

export async function fetchSpaceDrawings(spaceId: string): Promise<Drawing[]> {
  const { data, error } = await supabase
    .from('drawings')
    .select('*')
    .eq('space_id', spaceId);

  if (error) throw new Error(error.message);
  return (data ?? []) as Drawing[];
}

/**
 * Enforces the strict Noteit grid order:
 * 1st: Current user's personal square
 * 2nd: Shared canvas for everyone
 * 3rd+: Other members' personal squares in stable joined_at order
 */
export function sortDrawingsStrict(
  drawings: Drawing[],
  members: Member[],
  myMemberId: string | null
): Drawing[] {
  const myPersonal = drawings.find((d) => !d.is_shared_canvas && d.author_id === myMemberId);
  const shared = drawings.find((d) => d.is_shared_canvas);

  const memberOrder = new Map<string, number>();
  members.forEach((m, idx) => memberOrder.set(m.id, idx));

  const others = drawings
    .filter((d) => !d.is_shared_canvas && d.author_id !== myMemberId)
    .sort((a, b) => {
      const idxA = a.author_id ? (memberOrder.get(a.author_id) ?? 999) : 999;
      const idxB = b.author_id ? (memberOrder.get(b.author_id) ?? 999) : 999;
      return idxA - idxB;
    });

  const result: Drawing[] = [];
  if (myPersonal) result.push(myPersonal);
  if (shared) result.push(shared);
  result.push(...others);
  return result;
}

export async function saveDrawingSnapshot(params: {
  drawingId: string;
  spaceId: string;
  blob: Blob;
  nextVersion: number;
}): Promise<string> {
  const fileName = `${params.spaceId}/drawings/${params.drawingId}-v${params.nextVersion}.webp`;

  let imageUrl = '';
  const { error: upErr } = await supabase.storage
    .from('spaira-media')
    .upload(fileName, params.blob, {
      contentType: 'image/webp',
      cacheControl: '3600',
      upsert: true,
    });

  if (!upErr) {
    const { data } = supabase.storage.from('spaira-media').getPublicUrl(fileName);
    imageUrl = `${data.publicUrl}?v=${params.nextVersion}`;
  } else {
    imageUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Не удалось сохранить рисунок'));
      reader.readAsDataURL(params.blob);
    });
  }

  const { error: dbErr } = await supabase
    .from('drawings')
    .update({
      image_url: imageUrl,
      version: params.nextVersion,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.drawingId);

  if (dbErr) throw new Error(dbErr.message);
  return imageUrl;
}
