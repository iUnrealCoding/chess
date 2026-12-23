# Human Play Model

## Active decision pipeline

1. **Position history:** encode the current position and the seven preceding positions using Maia3's official 8-position, 12-channel board token format.
2. **Rating conditioning:** pass the AI target rating and opponent rating into Maia3-79M on every inference call. Both values use the Lichess rating scale.
3. **Human policy:** Maia3-79M produces logits for 4,352 source/destination/promotion labels. Illegal moves are masked and only legal moves can be sampled.
4. **Calibrated sampling:** temperature and nucleus sampling preserve the model's human move distribution. The settings are provisional until measured against held-out 2100 Lichess games.
5. **Value safeguard:** Maia3's own WDL head may check a small number of successor positions after a substantial think. It is not replaced by Stockfish evaluation.
6. **Clock policy:** a local think-time distribution uses policy entropy, legal-move count, check status, time control, remaining clock, increment, previous think-time history, opening familiarity, fatigue and scramble reserve.
7. **Learning:** game archive, opponent tendencies and stable style preferences remain local. The current Maia3 checkpoint is not fine-tuned by these memories.

## Engine separation

Maia3 is the primary move selector. Stockfish remains available only when the user explicitly requests analysis. It is not called to choose the AI's move, and its UCI Elo limiter is not used to shape gameplay.

## Model limitations

The published Maia3-79M ONNX conversion exposes policy and WDL outputs, not the ponder output. Therefore think time is derived by the extension's local clock controller, not claimed as a native Maia3 think-time head. Maia3's input contract accepts eight board snapshots and both ratings; time-control metadata, live clocks and previous think-time history are consumed by the local controller, not by the model itself.

Maia3 was trained on Lichess human games and is a human move predictor, not a maximum-strength chess engine. A 2200 setting is a Lichess rating-conditioning target, not a measured 2200 rating or a FIDE conversion. ACPL, blunder rate and performance must be measured with match batches.

## Safety and integrity

The extension only plays its own private board and analyzes imported or locally entered games. It must not inspect, overlay, automate or inject moves into third-party live chess sites.
