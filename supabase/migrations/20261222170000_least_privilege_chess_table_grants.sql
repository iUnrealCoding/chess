-- Keep browser clients on the narrow, RLS-governed access paths required by the chess UI.
-- Anonymous (anon role) clients must not access either table directly.
REVOKE ALL ON TABLE public.chess_rooms, public.chess_moves FROM anon;

-- Authenticated players read moves; only the trusted Edge Function writes them.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.chess_moves FROM authenticated;

-- Players may create rooms and claim a waiting room through the guarded join flow,
-- but cannot delete rooms directly.
REVOKE DELETE ON TABLE public.chess_rooms FROM authenticated;
