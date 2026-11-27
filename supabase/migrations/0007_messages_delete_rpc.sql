-- Add per-user message hiding ("Удалить у меня") and secure RPCs for deleting for self vs everyone

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS hidden_for UUID[] NOT NULL DEFAULT '{}';

-- Delete for current user only
CREATE OR REPLACE FUNCTION public.delete_message_for_me(p_message_id UUID)
RETURNS VOID AS $$
DECLARE
  v_space_id UUID;
  v_member_id UUID;
BEGIN
  SELECT space_id INTO v_space_id FROM public.messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  SELECT id INTO v_member_id
  FROM public.members
  WHERE space_id = v_space_id AND user_id = auth.uid();

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Not a member of this space';
  END IF;

  UPDATE public.messages
  SET hidden_for = array_append(hidden_for, v_member_id)
  WHERE id = p_message_id
    AND NOT (v_member_id = ANY(hidden_for));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Delete for everyone (sender or space owner)
CREATE OR REPLACE FUNCTION public.delete_message_for_all(p_message_id UUID)
RETURNS VOID AS $$
DECLARE
  v_space_id UUID;
  v_sender_id UUID;
  v_member_id UUID;
  v_role VARCHAR;
BEGIN
  SELECT space_id, sender_id INTO v_space_id, v_sender_id
  FROM public.messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  SELECT id, role INTO v_member_id, v_role
  FROM public.members
  WHERE space_id = v_space_id AND user_id = auth.uid();

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Not a member of this space';
  END IF;

  IF v_sender_id <> v_member_id AND v_role <> 'owner' THEN
    RAISE EXCEPTION 'Only sender or owner can delete for everyone';
  END IF;

  UPDATE public.messages
  SET is_deleted = TRUE, content = NULL, media_url = NULL
  WHERE id = p_message_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.delete_message_for_me(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_message_for_all(UUID) TO authenticated;
