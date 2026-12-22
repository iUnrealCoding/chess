import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const SUPABASE_URL = process.env.SUPABASE_URL;
const API_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SITE_ORIGIN = "https://humanized-chess-online.vercel.app";

assert.ok(SUPABASE_URL, "SUPABASE_URL is required");
assert.ok(API_KEY, "SUPABASE_PUBLISHABLE_KEY is required");

async function request(path, { method = "GET", token, body, headers = {} } = {}) {
  const response = await fetch(new URL(path, SUPABASE_URL), {
    method,
    headers: {
      apikey: API_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  return { response, data };
}

function requireOk(result, label) {
  assert.ok(result.response.ok, `${label}: HTTP ${result.response.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

async function anonymousSession(label) {
  const data = requireOk(await request("/auth/v1/signup", {
    method: "POST",
    body: { data: {} },
  }), `${label} anonymous sign-in`);
  assert.ok(data.access_token, `${label} did not receive an access token`);
  assert.ok(data.user?.id, `${label} did not receive a user id`);
  return { token: data.access_token, userId: data.user.id };
}

async function submitMove(session, roomId, uci, expectedStatus = 200) {
  const result = await request("/functions/v1/chess-move", {
    method: "POST",
    token: session.token,
    headers: { Origin: SITE_ORIGIN },
    body: { roomId, uci },
  });
  assert.equal(
    result.response.status,
    expectedStatus,
    `move ${uci}: expected HTTP ${expectedStatus}, got ${result.response.status}: ${JSON.stringify(result.data)}`,
  );
  return result.data;
}

const roomCode = `TST${randomBytes(4).toString("hex").toUpperCase().replace(/[IO01]/g, "2").slice(0, 5)}`;
console.log(`LIVE_TEST_ROOM_CODE=${roomCode}`);

try {
  const host = await anonymousSession("host");
  const guest = await anonymousSession("guest");
  assert.notEqual(host.userId, guest.userId, "The two browser identities must be distinct");

  const created = requireOk(await request("/rest/v1/chess_rooms?select=*", {
    method: "POST",
    token: host.token,
    headers: { Prefer: "return=representation" },
    body: { room_code: roomCode, host_user_id: host.userId },
  }), "create room");
  const room = Array.isArray(created) ? created[0] : created;
  assert.ok(room?.id, "Room creation did not return a room id");
  assert.equal(room.status, "waiting");

  const joined = requireOk(await request("/rest/v1/rpc/join_chess_room", {
    method: "POST",
    token: guest.token,
    body: { p_room_code: roomCode },
  }), "guest joins room");
  assert.equal(joined.id, room.id);
  assert.equal(joined.status, "active");
  assert.equal(joined.host_user_id, host.userId);
  assert.equal(joined.guest_user_id, guest.userId);

  const hostRejoin = requireOk(await request("/rest/v1/rpc/join_chess_room", {
    method: "POST",
    token: host.token,
    body: { p_room_code: roomCode },
  }), "host reopens own room");
  assert.equal(hostRejoin.id, room.id);

  const preflight = await request("/functions/v1/chess-move", {
    method: "OPTIONS",
    headers: {
      Origin: SITE_ORIGIN,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, apikey, content-type",
    },
  });
  assert.equal(preflight.response.status, 200, "Edge Function CORS preflight failed");
  assert.equal(preflight.response.headers.get("access-control-allow-origin"), SITE_ORIGIN);

  const first = await submitMove(host, room.id, "f2f3");
  assert.equal(first.room.current_turn, "black");

  await submitMove(host, room.id, "a2a3", 403); // Wrong player / out of turn.
  await submitMove(guest, room.id, "e7e4", 422); // Illegal chess move.

  const second = await submitMove(guest, room.id, "e7e5");
  assert.equal(second.room.current_turn, "white");

  const third = await submitMove(host, room.id, "g2g4");
  assert.equal(third.room.current_turn, "black");

  const mate = await submitMove(guest, room.id, "d8h4");
  assert.equal(mate.room.status, "finished");
  assert.equal(mate.room.result, "0-1");

  await submitMove(host, room.id, "a2a3", 409); // Finished games reject further moves.

  const query = new URLSearchParams({
    select: "ply,san,uci",
    room_id: `eq.${room.id}`,
    order: "ply.asc",
  });
  const hostMoves = requireOk(await request(`/rest/v1/chess_moves?${query}`, {
    token: host.token,
  }), "host reads move history");
  const guestMoves = requireOk(await request(`/rest/v1/chess_moves?${query}`, {
    token: guest.token,
  }), "guest reads move history");

  const expectedSan = ["f3", "e5", "g4", "Qh4#"];
  assert.deepEqual(hostMoves.map((m) => m.san), expectedSan);
  assert.deepEqual(guestMoves.map((m) => m.san), expectedSan);
  assert.equal(hostMoves.length, 4);

  console.log("PASS: anonymous auth, room creation, guest join, host rejoin, CORS, legal move validation, out-of-turn rejection, illegal-move rejection, checkmate, finished-game rejection, and participant move-history reads.");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
