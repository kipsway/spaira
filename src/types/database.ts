export type SpaceIndex = 1 | 2 | 3 | 4 | 5;

export type MemberRole = 'owner' | 'member';

export type MessageType =
  | 'text'
  | 'photo_square'
  | 'drawing'
  | 'system'
  | 'game_card'
  | 'ai_response';

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  color_hex: string;
  created_at: string;
}

export interface Space {
  id: string;
  invite_code: string;
  owner_id: string;
  title: string;
  splash_animation_type: string;
  splash_config: Record<string, unknown>;
  is_active: boolean;
  invites_enabled?: boolean;
  banned_user_ids?: string[];
  created_at: string;
  updated_at: string;
}

export interface Member {
  id: string;
  space_id: string;
  user_id: string;
  nickname: string;
  color_hex: string;
  role: MemberRole;
  is_online: boolean;
  current_space_index: SpaceIndex;
  viewing_drawing_id: string | null;
  last_seen_at: string;
  joined_at: string;
}

export interface Message {
  id: string;
  space_id: string;
  sender_id: string | null;
  message_type: MessageType;
  content: string | null;
  media_url: string | null;
  payload: Record<string, unknown>;
  reply_to_id: string | null;
  created_at: string;
  is_deleted: boolean;
  hidden_for?: string[];
}

export interface Drawing {
  id: string;
  space_id: string;
  author_id: string | null;
  is_shared_canvas: boolean;
  image_url: string;
  vector_strokes: unknown[];
  version: number;
  updated_at: string;
}

export interface GameRecord {
  id: string;
  space_id: string;
  title: string;
  slug: string;
  game_type: 'solo_arcade' | 'chat_fsm' | 'coop';
  cover_icon: string;
  manifest: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}

export interface GameSession {
  id: string;
  space_id: string;
  game_id: string;
  status: 'waiting' | 'active' | 'finished';
  current_phase: string;
  public_state: Record<string, unknown>;
  winner_team: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface AnimationItem {
  id: string;
  space_id: string;
  title: string;
  engine: 'ascii' | 'canvas' | 'webgl';
  config: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}
