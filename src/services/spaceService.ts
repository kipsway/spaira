import { supabase } from '@/lib/supabase';
import type { Member, Profile, Space } from '@/types/database';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 8): string {
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
}

export function buildInviteUrl(inviteCode: string): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('invite', inviteCode);
  return url.toString();
}

export async function fetchUserSpaces(userId: string): Promise<Space[]> {
  const { data: memberships, error: memErr } = await supabase
    .from('members')
    .select('space_id')
    .eq('user_id', userId);

  if (memErr) throw new Error(memErr.message);
  const spaceIds = (memberships ?? []).map((m) => m.space_id);
  if (spaceIds.length === 0) return [];

  const { data: spaces, error: spErr } = await supabase
    .from('spaces')
    .select('*')
    .in('id', spaceIds)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (spErr) throw new Error(spErr.message);
  return (spaces ?? []) as Space[];
}

export async function fetchSpaceMembers(spaceId: string): Promise<Member[]> {
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .eq('space_id', spaceId)
    .order('joined_at', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as Member[];
}

export async function createSpaceLobby(params: {
  title: string;
  userId: string;
  profile: Profile | null;
}): Promise<{ space: Space; members: Member[] }> {
  const cleanTitle = params.title.trim().slice(0, 64) || 'SPAIRA';
  const inviteCode = generateInviteCode(8);

  const { data: space, error: spErr } = await supabase
    .from('spaces')
    .insert({
      title: cleanTitle,
      owner_id: params.userId,
      invite_code: inviteCode,
    })
    .select()
    .single();

  if (spErr) throw new Error(spErr.message);

  const nickname = params.profile?.display_name || params.profile?.username || 'Участник';
  const colorHex = params.profile?.color_hex || '#A855F7';

  const { data: ownerMember, error: memErr } = await supabase
    .from('members')
    .insert({
      space_id: space.id,
      user_id: params.userId,
      nickname,
      color_hex: colorHex,
      role: 'owner',
      is_online: true,
    })
    .select()
    .single();

  if (memErr) throw new Error(memErr.message);

  // Initialize shared canvas + owner's personal Noteit square
  await supabase.from('drawings').insert([
    { space_id: space.id, author_id: null, is_shared_canvas: true },
    { space_id: space.id, author_id: ownerMember.id, is_shared_canvas: false },
  ]);

  return { space: space as Space, members: [ownerMember as Member] };
}

export interface InvitePreview {
  id: string;
  title: string;
  invites_enabled: boolean;
  member_count: number;
  is_banned: boolean;
  already_member: boolean;
}

export async function lookupInviteCode(code: string): Promise<InvitePreview | null> {
  const { data, error } = await supabase.rpc('lookup_space_by_invite', {
    p_code: code.trim().toUpperCase(),
  });

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return null;
  return data[0] as InvitePreview;
}

export async function joinSpaceByCode(params: {
  code: string;
  userId: string;
  profile: Profile | null;
}): Promise<{ space: Space; members: Member[] }> {
  const preview = await lookupInviteCode(params.code);
  if (!preview) {
    throw new Error('Комната с таким кодом приглашения не найдена');
  }
  if (preview.is_banned) {
    throw new Error('Доступ в эту комнату ограничен владельцем');
  }

  if (!preview.already_member) {
    if (!preview.invites_enabled) {
      throw new Error('Владелец отключил приглашения в эту комнату');
    }
    if (preview.member_count >= 10) {
      throw new Error('Комната заполнена (максимум 10 участников)');
    }

    const nickname = params.profile?.display_name || params.profile?.username || 'Участник';
    const colorHex = params.profile?.color_hex || '#A855F7';

    const { data: newMember, error: joinErr } = await supabase
      .from('members')
      .insert({
        space_id: preview.id,
        user_id: params.userId,
        nickname,
        color_hex: colorHex,
        role: 'member',
        is_online: true,
      })
      .select()
      .single();

    if (joinErr) throw new Error(joinErr.message);

    // Create personal Noteit square for the new member
    await supabase.from('drawings').insert({
      space_id: preview.id,
      author_id: newMember.id,
      is_shared_canvas: false,
    });
  }

  const { data: space, error: spErr } = await supabase
    .from('spaces')
    .select('*')
    .eq('id', preview.id)
    .single();

  if (spErr) throw new Error(spErr.message);
  const members = await fetchSpaceMembers(preview.id);

  return { space: space as Space, members };
}

export async function regenerateInviteCode(spaceId: string): Promise<string> {
  const nextCode = generateInviteCode(8);
  const { error } = await supabase
    .from('spaces')
    .update({ invite_code: nextCode, invites_enabled: true, updated_at: new Date().toISOString() })
    .eq('id', spaceId);

  if (error) throw new Error(error.message);
  return nextCode;
}

export async function toggleInvitesEnabled(spaceId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase
    .from('spaces')
    .update({ invites_enabled: enabled, updated_at: new Date().toISOString() })
    .eq('id', spaceId);

  if (error) throw new Error(error.message);
}

export async function kickMemberFromSpace(space: Space, targetMember: Member): Promise<void> {
  const nextBanned = Array.from(new Set([...(space.banned_user_ids ?? []), targetMember.user_id]));

  const { error: banErr } = await supabase
    .from('spaces')
    .update({ banned_user_ids: nextBanned })
    .eq('id', space.id);

  if (banErr) throw new Error(banErr.message);

  const { error: delErr } = await supabase.from('members').delete().eq('id', targetMember.id);
  if (delErr) throw new Error(delErr.message);
}

export async function leaveSpace(space: Space, userId: string): Promise<void> {
  const members = await fetchSpaceMembers(space.id);
  const me = members.find((m) => m.user_id === userId);
  if (!me) return;

  const others = members.filter((m) => m.user_id !== userId);

  if (others.length === 0) {
    // Last member leaving -> delete space
    await supabase.from('spaces').delete().eq('id', space.id);
    return;
  }

  if (me.role === 'owner') {
    // Transfer ownership to earliest joined remaining member
    const successor = others[0];
    await supabase.from('spaces').update({ owner_id: successor.user_id }).eq('id', space.id);
    await supabase.from('members').update({ role: 'owner' }).eq('id', successor.id);
  }

  await supabase.from('members').delete().eq('id', me.id);
}

export async function deleteSpaceCompletely(spaceId: string): Promise<void> {
  const { error } = await supabase.from('spaces').delete().eq('id', spaceId);
  if (error) throw new Error(error.message);
}

export async function updateSpaceSplash(
  spaceId: string,
  splashType: string,
  splashConfig: Record<string, unknown> = {}
): Promise<void> {
  const { error } = await supabase
    .from('spaces')
    .update({
      splash_animation_type: splashType,
      splash_config: splashConfig,
      updated_at: new Date().toISOString(),
    })
    .eq('id', spaceId);

  if (error) throw new Error(error.message);
}

export async function updateMemberAppearance(params: {
  memberId: string;
  userId: string;
  nickname: string;
  colorHex: string;
}): Promise<void> {
  const cleanName = params.nickname.trim().slice(0, 32) || 'Участник';
  const { error: memErr } = await supabase
    .from('members')
    .update({ nickname: cleanName, color_hex: params.colorHex })
    .eq('id', params.memberId);

  if (memErr) throw new Error(memErr.message);

  await supabase
    .from('profiles')
    .update({ display_name: cleanName, color_hex: params.colorHex })
    .eq('id', params.userId);
}
