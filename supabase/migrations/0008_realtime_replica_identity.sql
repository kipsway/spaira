-- Ensure REPLICA IDENTITY FULL on all realtime tables so UPDATE and DELETE
-- payloads carry full row context for Realtime filters and client reconciliation.

ALTER TABLE public.spaces REPLICA IDENTITY FULL;
ALTER TABLE public.members REPLICA IDENTITY FULL;
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.reactions REPLICA IDENTITY FULL;
ALTER TABLE public.drawings REPLICA IDENTITY FULL;
ALTER TABLE public.games REPLICA IDENTITY FULL;
ALTER TABLE public.game_sessions REPLICA IDENTITY FULL;
ALTER TABLE public.scores REPLICA IDENTITY FULL;
ALTER TABLE public.animations REPLICA IDENTITY FULL;
