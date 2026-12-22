# Behavioral model and practical chess specification

## Three-head model

The training implementation in `training/behavioral_model.py` is a shared history transformer with synchronized policy, WDL and think-time heads. Inputs include the board, all retained move history, both ratings, base time, increment, both live clocks, previous think-time observations and side to move. The trainer keeps opening positions and low-clock plies. Human PGN moves are the sole policy labels. Stockfish is not imported by the training code.

The 4096-label policy is a from/to action space; runtime must mask illegal moves and promotion variants. WDL is conditioned on player ratings and clocks. The time head predicts integer seconds; inference masks bins beyond the remaining clock. Because PGN clock comments are incomplete and do not always identify elapsed time, the think head is trained only on trusted elapsed-time labels. Missing labels are masked, not fabricated.

## Runtime policy and safety

`src/behavioral.ts` defines the runtime contract, calibrated stochastic sampler, per-second think distribution, scramble budget and bounded tilt/fatigue modifiers. The sampler uses calibrated temperature and an explicit centipawn loss ceiling. Tactical necessity and unique defenses remain hard constraints. It does not inject arbitrary blunders, weaken engine search, or add fixed delays.

A trained checkpoint is not included until a licensed human dataset is supplied and held-out calibration is complete. The current extension can use the typed `HumanModel` adapter when a browser inference backend is added. Until then the existing heuristic/Stockfish hybrid remains the active player and must not be described as neural behavioral cloning.

## Evaluation plan

Report ACPL and inaccuracy/mistake/blunder rates on contested positions (absolute reference evaluation <= 200 cp), stratified by rating band and time control. Compare to human cohorts using identical evaluation methodology and engine version. Tune sampling temperature on a validation split to match expected win-probability loss, then report held-out calibration. Audit high-rating blunder excess separately above 1800. Use actual rated match batches to estimate playing strength; never map a Stockfish UCI_Elo option directly to human Elo.

## Practical personality

Identity remains stable across games. Opponent novelty and sacrifices increase think-time through surprise/complexity features. Scramble budget is proportional to remaining time and increment. Tilt/fatigue are small bounded modifiers, not random move corruption. Resignation is allowed only when WDL indicates near-certain loss and counterplay/clock resources are absent. Draw offers require repetition/dead-position detection and must not be generated from evaluation alone.
