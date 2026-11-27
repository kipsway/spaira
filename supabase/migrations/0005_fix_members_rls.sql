-- Fix PostgreSQL RLS for INSERT ... RETURNING * on public.members
-- Allows an authenticated user to read their own membership row immediately on INSERT.

DROP POLICY IF EXISTS "Members read space members" ON public.members;

CREATE POLICY "Members read space members" ON public.members
  FOR SELECT TO authenticated USING (
    user_id = auth.uid() OR public.is_space_member(space_id)
  );
