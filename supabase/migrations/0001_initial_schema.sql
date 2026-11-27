-- SPAIRA Initial Schema (PostgreSQL + Supabase)
-- Supports up to 10 participants per space, strict auth (no guests),
-- Noteit-style personal & shared canvases, AI providers, and deterministic game FSMs.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. User Profiles (linked to auth.users, login + password)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username VARCHAR(32) UNIQUE NOT NULL,
  display_name VARCHAR(32) NOT NULL,
  color_hex VARCHAR(7) NOT NULL DEFAULT '#A855F7',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Spaces (Lobbies)
CREATE TABLE IF NOT EXISTS public.spaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_code VARCHAR(16) UNIQUE NOT NULL,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title VARCHAR(64) NOT NULL DEFAULT 'SPAIRA',
  splash_animation_type VARCHAR(32) NOT NULL DEFAULT 'particles_ring',
  splash_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Members (Max 10 per space)
CREATE TABLE IF NOT EXISTS public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname VARCHAR(32) NOT NULL,
  color_hex VARCHAR(7) NOT NULL DEFAULT '#A855F7',
  role VARCHAR(16) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  current_space_index SMALLINT NOT NULL DEFAULT 1 CHECK (current_space_index BETWEEN 1 AND 5),
  viewing_drawing_id UUID NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (space_id, user_id)
);

-- Enforce max 10 members per space
CREATE OR REPLACE FUNCTION public.check_space_member_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM public.members WHERE space_id = NEW.space_id) >= 10 THEN
    RAISE EXCEPTION 'Space member limit reached (max 10 participants)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_space_member_limit ON public.members;
CREATE TRIGGER trg_check_space_member_limit
BEFORE INSERT ON public.members
FOR EACH ROW EXECUTE FUNCTION public.check_space_member_limit();

-- 4. Messages (Space #2 Chat)
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  message_type VARCHAR(24) NOT NULL CHECK (
    message_type IN ('text', 'photo_square', 'drawing', 'system', 'game_card', 'ai_response')
  ),
  content TEXT,
  media_url TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_messages_space_created ON public.messages(space_id, created_at DESC);

-- 5. Message Reactions
CREATE TABLE IF NOT EXISTS public.reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  emoji VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, member_id, emoji)
);

-- 6. Drawings (Space #3: Personal Noteit Squares + Shared Canvas)
CREATE TABLE IF NOT EXISTS public.drawings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.members(id) ON DELETE CASCADE,
  is_shared_canvas BOOLEAN NOT NULL DEFAULT FALSE,
  image_url TEXT NOT NULL DEFAULT '',
  vector_strokes JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drawings_space ON public.drawings(space_id);

-- 7. Games (Space #5: AI-generated & user-saved games)
CREATE TABLE IF NOT EXISTS public.games (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  title VARCHAR(64) NOT NULL,
  slug VARCHAR(32) NOT NULL,
  game_type VARCHAR(24) NOT NULL CHECK (game_type IN ('solo_arcade', 'chat_fsm', 'coop')),
  cover_icon VARCHAR(32) NOT NULL DEFAULT 'sparkles',
  manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES public.members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Game Sessions (Active & finished chat/coop games)
CREATE TABLE IF NOT EXISTS public.game_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  game_id UUID REFERENCES public.games(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'finished')),
  current_phase VARCHAR(32) NOT NULL DEFAULT 'lobby',
  public_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  winner_team VARCHAR(32) NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NULL
);

-- 9. Private Game States (Secret roles e.g. Mafia, Detective, Doctor)
CREATE TABLE IF NOT EXISTS public.game_private_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.game_sessions(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  secret_role VARCHAR(32) NOT NULL,
  private_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (session_id, member_id)
);

-- 10. Scores (Leaderboards)
CREATE TABLE IF NOT EXISTS public.scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  score INT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Animations (Space #5 & Space #1 Splash)
CREATE TABLE IF NOT EXISTS public.animations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  title VARCHAR(64) NOT NULL,
  engine VARCHAR(16) NOT NULL CHECK (engine IN ('ascii', 'canvas', 'webgl')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES public.members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. AI Providers (Encrypted keys, never readable by clients)
CREATE TABLE IF NOT EXISTS public.ai_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  provider_type VARCHAR(32) NOT NULL CHECK (provider_type IN ('openai', 'anthropic', 'gemini', 'custom')),
  base_url TEXT NULL,
  model_name VARCHAR(64) NOT NULL,
  api_key_encrypted TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  validation_status VARCHAR(24) NOT NULL DEFAULT 'unverified',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (space_id)
);

-- 13. AI Usage Tracking
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  provider_type VARCHAR(32) NOT NULL,
  model_name VARCHAR(64) NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- ROW LEVEL SECURITY (RLS)
-- ==========================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drawings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_private_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.animations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

-- Helper function: checks if current authenticated user belongs to space
CREATE OR REPLACE FUNCTION public.is_space_member(target_space_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.members
    WHERE space_id = target_space_id
      AND user_id = auth.uid()
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Profiles: authenticated users can read profiles and update their own
CREATE POLICY "Authenticated read profiles" ON public.profiles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid());

-- Spaces: members can view, authenticated users can create, owners can update/delete
CREATE POLICY "Members read space" ON public.spaces
  FOR SELECT TO authenticated USING (public.is_space_member(id) OR owner_id = auth.uid());
CREATE POLICY "Authenticated create space" ON public.spaces
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Owner update space" ON public.spaces
  FOR UPDATE TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "Owner delete space" ON public.spaces
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

-- Members: space members can view, users can join, owners can manage
CREATE POLICY "Members read space members" ON public.members
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Authenticated join space" ON public.members
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members update own presence" ON public.members
  FOR UPDATE TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Owner or self delete member" ON public.members
  FOR DELETE TO authenticated USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.spaces WHERE id = space_id AND owner_id = auth.uid())
  );

-- Messages & Reactions
CREATE POLICY "Members read messages" ON public.messages
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Members insert messages" ON public.messages
  FOR INSERT TO authenticated WITH CHECK (public.is_space_member(space_id));
CREATE POLICY "Members read reactions" ON public.reactions
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.is_space_member(m.space_id))
  );
CREATE POLICY "Members toggle reactions" ON public.reactions
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.members mb WHERE mb.id = member_id AND mb.user_id = auth.uid())
  );

-- Drawings: personal drawings only editable by author; shared canvas editable by any member
CREATE POLICY "Members read drawings" ON public.drawings
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Members insert drawings" ON public.drawings
  FOR INSERT TO authenticated WITH CHECK (public.is_space_member(space_id));
CREATE POLICY "Author or shared canvas update" ON public.drawings
  FOR UPDATE TO authenticated USING (
    public.is_space_member(space_id)
    AND (
      is_shared_canvas = TRUE
      OR EXISTS (SELECT 1 FROM public.members mb WHERE mb.id = author_id AND mb.user_id = auth.uid())
    )
  );

-- Games, Sessions, Scores, Animations
CREATE POLICY "Members read games" ON public.games
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Members read game sessions" ON public.game_sessions
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Members read scores" ON public.scores
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
CREATE POLICY "Members read animations" ON public.animations
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));

-- Private Game States: STRICTLY readable only by the owning member
CREATE POLICY "Read own secret role" ON public.game_private_states
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.members mb WHERE mb.id = member_id AND mb.user_id = auth.uid())
  );

-- AI Providers: NO direct client SELECT allowed (service_role only via Edge Functions)
CREATE POLICY "Deny client read ai_providers" ON public.ai_providers
  FOR SELECT TO authenticated USING (false);

-- AI Usage: space members can view usage stats
CREATE POLICY "Members read ai usage" ON public.ai_usage
  FOR SELECT TO authenticated USING (public.is_space_member(space_id));
