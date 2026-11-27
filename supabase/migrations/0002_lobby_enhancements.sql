-- SPAIRA Lobby Enhancements: invite toggle, banned users, and safe invite lookup RPC

ALTER TABLE public.spaces
  ADD COLUMN IF NOT EXISTS invites_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS banned_user_ids UUID[] NOT NULL DEFAULT '{}';

-- Prevent banned users or spaces with disabled invites from being joined
CREATE OR REPLACE FUNCTION public.check_space_join_allowed()
RETURNS TRIGGER AS $$
DECLARE
  v_space RECORD;
BEGIN
  SELECT owner_id, invites_enabled, banned_user_ids
  INTO v_space
  FROM public.spaces
  WHERE id = NEW.space_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Space not found';
  END IF;

  -- Owner creating the room is always allowed
  IF NEW.user_id = v_space.owner_id AND NEW.role = 'owner' THEN
    RETURN NEW;
  END IF;

  IF NOT v_space.invites_enabled THEN
    RAISE EXCEPTION 'Invites are disabled for this space';
  END IF;

  IF NEW.user_id = ANY(v_space.banned_user_ids) THEN
    RAISE EXCEPTION 'You are removed from this space';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_check_space_join_allowed ON public.members;
CREATE TRIGGER trg_check_space_join_allowed
BEFORE INSERT ON public.members
FOR EACH ROW EXECUTE FUNCTION public.check_space_join_allowed();

-- Safe invite lookup for authenticated users before joining
CREATE OR REPLACE FUNCTION public.lookup_space_by_invite(p_code VARCHAR)
RETURNS TABLE (
  id UUID,
  title VARCHAR,
  invites_enabled BOOLEAN,
  member_count BIGINT,
  is_banned BOOLEAN,
  already_member BOOLEAN
) AS $$
  SELECT
    s.id,
    s.title,
    s.invites_enabled,
    (SELECT COUNT(*) FROM public.members m WHERE m.space_id = s.id) AS member_count,
    (auth.uid() = ANY(s.banned_user_ids)) AS is_banned,
    EXISTS (SELECT 1 FROM public.members m WHERE m.space_id = s.id AND m.user_id = auth.uid()) AS already_member
  FROM public.spaces s
  WHERE UPPER(s.invite_code) = UPPER(TRIM(p_code))
    AND s.is_active = TRUE
  LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;
