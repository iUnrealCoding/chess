# Maia3-79M integration

## Active move selector

Maia3-79M is the primary move policy. The extension runs the 78.9M-parameter FP16 checkpoint locally in ONNX Runtime Web. The export is a conversion of the official Maia3-79M checkpoint and preserves its predictions within the conversion's documented FP16 numerical tolerance.

- Model source: bqrio/maia3-onnx, pinned repository revision 923df9a2e9396b54a09b168bb858ebbd5e5b76bc.
- File: maia3-79m.fp16.history.onnx, 156,141,348 bytes.
- File identity: Xet object 611e23f07c6ae4a2b9fc994da633c034f70dc52c.
- Inputs: tokens [1,64,12] float32, history [1,64,96] float32, elo_self [1] float32 and elo_oppo [1] float32.
- Outputs: logits_move [1,4352] and logits_value [1,3].
- History: eight board snapshots, oldest first and current position last. Each position is tokenized from its own side-to-move perspective. Games shorter than eight positions are padded by repeating the earliest position.
- Legal move mask: only legal moves are sampled from the 4,352 source/destination/promotion logits.
- Rating inputs: AI target and opponent rating use the Lichess rating scale.
- Sampling: temperature-scaled policy probabilities and nucleus sampling. Style, tilt, fatigue and time pressure adjust sampling temperature; these are behavioral controls, not random move noise. The distribution is not yet empirically calibrated against 2100-rated ACPL or WDL targets.
- Value output: Maia's [loss, draw, win] probabilities for the side to move. It is not treated as an engine evaluation.
- Think time: a local policy uses policy entropy, legal-move count, check status, time control, base time, both live clocks, increment, previous think-time history, opening familiarity, fatigue and scramble reserve. The published ONNX conversion drops the ponder/timing head, so think time is not claimed to be a native Maia3 head. The sampled time is a maximum compute budget for adaptive Maia lookahead, not a fixed wait; the AI moves as soon as its available model work is complete.
- Optional safety check: only after a substantial think, Maia's own value head may check a small number of candidate successor positions. Stockfish is not involved in move selection.

## Download and runtime

The 156 MB model is not bundled in the extension. The user explicitly starts the one-time download. Before downloading, the extension checks the pinned repository revision is public, ungated and AGPL-3.0, verifies the exact file size and Xet identity, checks free local storage, and allows only the pinned public model host and its file CDN. The file is cached in IndexedDB. ONNX Runtime WASM assets are packaged locally with the extension. WebGPU is attempted first, with local WASM fallback. Graph optimization is set to basic, as recommended by this export's model card for FP16 stability.

No hosted inference, paid API or cloud compute is used. See FREE_ONLY_POLICY.md.

## Model scope and limitations

The official Maia3 model card describes a human move predictor trained on Lichess human games from January 2023 to July 2025, with 57.1% move-matching accuracy. It is not intended for maximum playing strength. A 2200 setting is a Lichess rating-conditioning target, not a measured 2200 rating or a FIDE conversion.

The model card identifies the weights as AGPLv3. Review obligations before redistribution or network service use.
