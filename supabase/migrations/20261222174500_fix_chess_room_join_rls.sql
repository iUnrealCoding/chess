-- Allow the authenticated anonymous player to claim a waiting room without
-- exposing waiting rooms through a broad SELECT policy. The function is narrowly
-- scoped, checks auth.uid(), uses a fixed empty search_path, and can only be
-- executed by the authenticated role.
CREATE OR REPLACE FUNCTION public.join_chess_room(p_room_code text)
RETURNS public.chess_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  joined public.chess_rooms;
  caller_id uuid := (SELECT auth.uid());
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Sign in is required';
  END IF;

  IF p_room_code IS NULL OR p_room_code !~ '^[A-HJ-NP-Z2-9]{8}$' THEN
    RAISE EXCEPTION 'Invalid room code';
  END IF;

  UPDATE public.chess_rooms
     SET guest_user_id = caller_id,
         status = 'active',
         updated_at = pg_catalog.now()
   WHERE room_code = pg_catalog.upper(p_room_code)
     AND status = 'waiting'
     AND guest_user_id IS NULL
     AND host_user_id <> caller_id
  RETURNING * INTO joined;

  IF joined.id IS NULL THEN
    SELECT *
      INTO joined
      FROM public.chess_rooms
     WHERE room_code = pg_catalog.upper(p_room_code)
       AND (host_user_id = caller_id OR guest_user_id = caller_id);
  END IF;

  IF joined.id IS NULL THEN
    RAISE EXCEPTION 'Room not found or already full';
  END IF;

  RETURN joined;
END;
$function$;

ALTER FUNCTION public.join_chess_room(text) SET search_path TO '';
REVOKE ALL ON FUNCTION public.join_chess_room(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.join_chess_room(text) TO authenticated;
REVOKE UPDATE (guest_user_id, status, updated_at) ON TABLE public.chess_rooms FROM authenticated;
