import { createClient } from "npm:@supabase/supabase-js@2";
import { Chess } from "npm:chess.js@1.4.0";

const cors = {
  "Access-Control-Allow-Origin": "https://humanized-chess-online.vercel.app",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sign in is required" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return reply({ error: "Server configuration is incomplete" }, 500);

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) {
      return reply({ error: "Your session is invalid. Reload and sign in again." }, 401);
    }
    const userId = authData.user.id;

    const body = await req.json();
    const roomId = String(body.roomId ?? "");
    const uci = String(body.uci ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(roomId) || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
      return reply({ error: "Invalid room or move format" }, 400);
    }

    const { data: room, error: roomError } = await admin
      .from("chess_rooms")
      .select("id,host_user_id,guest_user_id,status,current_fen,current_turn")
      .eq("id", roomId)
      .single();
    if (roomError || !room) return reply({ error: "Room not found" }, 404);
    if (room.status !== "active") return reply({ error: "This game is not active" }, 409);

    const expectedColor = room.current_turn === "white" ? "w" : "b";
    const isPlayer = room.current_turn === "white"
      ? room.host_user_id === userId
      : room.guest_user_id === userId;
    if (!isPlayer) return reply({ error: "It is not your turn" }, 403);

    const chess = new Chess(room.current_fen);
    if (chess.turn() !== expectedColor) {
      return reply({ error: "Game state is inconsistent. Refresh the room." }, 409);
    }

    let move;
    try {
      move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci.length === 5 ? { promotion: uci[4] } : {}),
      });
    } catch {
      return reply({ error: "Illegal chess move" }, 422);
    }
    if (!move) return reply({ error: "Illegal chess move" }, 422);

    const nextTurn = chess.turn() === "w" ? "white" : "black";
    let result: string | null = null;
    if (chess.isCheckmate()) result = chess.turn() === "w" ? "0-1" : "1-0";
    else if (chess.isDraw()) result = "1/2-1/2";

    const { data: updatedRoom, error: moveError } = await admin.rpc("submit_chess_move", {
      p_room_id: roomId,
      p_user_id: userId,
      p_san: move.san,
      p_uci: move.from + move.to + (move.promotion ?? ""),
      p_fen_after: chess.fen(),
      p_next_turn: nextTurn,
      p_result: result,
    });
    if (moveError) return reply({ error: moveError.message }, 409);
    return reply({ room: updatedRoom, move: { san: move.san, uci, fen: chess.fen() }, result });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Unexpected server error" }, 400);
  }
});
