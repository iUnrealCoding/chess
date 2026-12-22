# Online multiplayer validation and release gates

## Current architecture

- Static frontend is deployed from `online-chess/public`.
- Supabase Auth issues anonymous user sessions. Successful anonymous JWTs have been observed in the production Supabase request logs; earlier failed attempts returned `anonymous_provider_disabled` before the provider was enabled.
- `chess_rooms` is readable only by its host or guest. A guest claims a waiting room through the narrowly scoped `join_chess_room` RPC.
- `chess_moves` is readable only by room participants. Moves are validated by the authenticated `chess-move` Edge Function and committed through the service-role-only `submit_chess_move` RPC.
- Browser clients do not write move rows or update game positions directly.
- The extension bridge is optional. Chess remains playable by two human players without the extension or an AI model.

## Fix applied to production

The join RPC previously ran as the caller while the guest was not yet a room participant. The participant-only SELECT policy hid the waiting room from that caller, so the UPDATE matched no visible row and the function returned `Room not found or already full`. This was the confirmed room-join failure.

The production function now runs as a narrowly scoped SECURITY DEFINER RPC. It requires a valid `auth.uid()`, validates the eight-character room code, claims only an unoccupied waiting room, returns an existing room only to its own host/guest, has an empty search_path, and is executable only by `authenticated`. No broad waiting-room SELECT policy or direct client UPDATE grant was added. The same change is recorded in `supabase/migrations/20261222174500_fix_chess_room_join_rls.sql`.

The frontend now waits for a live-sync connection before enabling invite sharing. Since Realtime notifications can still be missed, it also polls the authoritative room row every three seconds and reloads the board and move history when the FEN, status, guest, or update timestamp changes. This prevents a host or guest from remaining stuck on stale room state.

## Automated / backend checks

- [x] Room and move tables have RLS enabled and participant-scoped read policies.
- [x] Room creation is restricted to the standard initial position and waiting state.
- [x] Guest join was tested in a rolled-back SQL transaction using two authenticated user identities; the room changed from waiting to active and assigned the guest.
- [x] Join RPC privilege check: `authenticated` can execute; `anon` and `service_role` cannot.
- [x] Join RPC does not grant authenticated clients direct UPDATE access to `chess_rooms`.
- [x] Two alternating legal moves (e4 and e5) were persisted through the service-role-only move RPC in a rolled-back SQL transaction; no test rows were retained.
- [x] Direct client execution of the move-write RPC is revoked.
- [x] Edge Function verifies the user's JWT, player identity, turn, UCI format, and move legality before persisting a move. Illegal chess.js moves are normalized to HTTP 422 rather than leaking an internal exception as HTTP 400.
- [x] A production API smoke test passed on 2026-12-22 using two independent anonymous sessions: room creation/join, host rejoin, CORS, out-of-turn rejection (403), illegal-move rejection (422), Fool's Mate checkmate, finished-game rejection (409), and participant move-history reads.
- [x] A real Chromium UI test passed against the canonical production URL using two isolated browser contexts: anonymous sign-in, room creation/join, opposite colors, room-state synchronization, four legal moves, checkmate, and matching move histories with no uncaught browser JavaScript errors.
- [x] Test-created rooms, moves, and anonymous test users were deleted after the run; no test rows remain.
- [x] Anonymous database-role grants are revoked from both chess tables.
- [x] Authenticated clients cannot insert, update, or delete move rows directly; room deletion is also revoked.
- [x] Exercise the deployed Edge Function with two independent authenticated anonymous sessions in production.
- [x] Complete a core two-browser Chromium end-to-end game against the production URL.

## Two-player browser test

Use two separate browser profiles or devices, not two tabs sharing the same anonymous session.

1. In browser A, create a room. Confirm an eight-character code appears and the board is in the standard position.
2. In browser B, join with that code. Confirm A and B see the same room and opposite colors.
3. Confirm B cannot join the same room again as a second player and a third user cannot claim or enumerate it.
4. Play legal moves alternately. Confirm both clients receive each move and move history remains identical after refresh.
5. Attempt an illegal move, a move out of turn, a malformed UCI move, and a move from a nonparticipant. Confirm the server rejects each and the board returns to the last authoritative FEN.
6. Test castling, en passant, all four promotion choices, check, checkmate, stalemate, threefold repetition, insufficient material, and the fifty-move draw rule.
7. Refresh either browser during a game. Confirm it restores the authoritative FEN, player color, room code, and complete move history.
8. Disconnect and reconnect network access. Confirm the UI communicates loss of realtime connection and recovers without duplicating a move.
9. Test invite-link opening in a fresh browser profile and confirm the join flow is clear when the room is full, finished, or invalid.
10. Confirm the extension's local Maia3 suggestion bridge is optional and never submits a move automatically.

## Remaining production-readiness gaps

- The core two-browser Chromium game now passes, but Firefox, Safari, and mobile Safari have not been tested.
- Manual network-loss/reconnect, player presence, and abandoned-room expiry/cleanup are not implemented as complete features.
- Draw offers, resignation, clocks/time controls, and rematch/replay lifecycle are not implemented as a complete feature set.
- A production-grade rate limit for room-code join attempts has not been added.
- Validate actual deployment behavior in Chrome, Firefox, Safari, and mobile Safari before calling the service production-ready.

The core two-player room/join/move/checkmate flow has now passed a production Chromium test. This is not a claim that every optional chess feature or every browser is production-validated; use the remaining checklist before expanding the release scope.


The iOS build workflow now verifies the generated unsigned IPA and commits it to `releases/Humanized-Chess-iOS-unsigned.ipa` on the build branch, in addition to retaining the Actions artifact. The IPA remains unsigned and must be re-signed for device installation.
