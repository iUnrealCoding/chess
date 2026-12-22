# Maia3-79M integration

## Active move selector

Maia3-79M is the primary move policy. The extension runs the 79M checkpoint locally in ONNX Runtime Web. It does not call an inference API or use Stockfish to select a move.

- Model source: cstr/maia3-onnx-int32, pinned repository revision 032064923ede496a0c2b7ef229c993768e891cc7.
- Checkpoint: maia3_79m_int32.onnx, 313,204,242 bytes.
- Inputs: tokens [1,64,96], self_elo [1] and oppo_elo [1].
- Outputs: logits_move [1,4352] and logits_value [1,3].
- Board input: eight position snapshots, 12 one-hot piece channels per square and side-to-move normalization, matching the Maia3 inference source.
- Legal move mask: only legal moves are sampled from the 4,352 source/destination/promotion logits.
- Rating inputs: AI target and opponent rating use the Lichess rating scale.
- Sampling: temperature-scaled policy probabilities and nucleus sampling. This is not yet empirically calibrated against 2100-rated ACPL or WDL targets.
- Value output: Maia's [loss, draw, win] probabilities for the side to move. It is not treated as an engine evaluation.
- Think time: a local policy uses move-policy entropy, legal-move count, check status, time control, remaining clock, increment, previous think-time history, opening familiarity, fatigue and scramble reserve. The published ONNX conversion exposes policy and value outputs, not the ponder output, so think time is not claimed to be a native Maia head.
- Optional safety check: only after a substantial think, Maia's own value head may check a small number of candidate successor positions. Stockfish is not involved in move selection.

## Download and runtime

The 313 MB model is not bundled in the extension. The user explicitly starts the one-time download. The extension checks local storage, verifies the pinned file size and redirects only to the allowlisted public model hosts, then caches the file in IndexedDB. ONNX Runtime WASM assets are packaged locally with the extension. WebGPU is attempted first where supported, with local WASM fallback.

No hosted inference or paid compute is used. See FREE_ONLY_POLICY.md.

## Limitations

Maia3 is trained on Lichess human games (January 2023 to July 2025) and predicts human moves conditioned on player ratings. Its model card reports 57.1% move-matching accuracy. It is not a guaranteed 2100 Elo engine, and its ratings are not FIDE ratings. The model card identifies the weights as AGPLv3. Check license obligations before redistribution.
