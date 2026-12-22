# Human Play Model

The goal is not to imitate a single stereotype or inject random blunders. The goal is a coherent, learnable chess identity whose decisions remain chess-sound.

## Decision pipeline

1. **Position snapshot:** legal mobility, check status, material phase, king safety proxies, pawn structure, development and move history.
2. **Candidate generation:** Stockfish MultiPV produces objectively strong candidate continuations.
3. **Safety gate:** reject candidates outside the configured centipawn-loss budget; preserve forced mates and unique defenses.
4. **Human preference model:** rank the remaining moves using development, central control, king safety, piece activity, recapture logic, simplicity, risk appetite and style.
5. **Consistency model:** blend current preferences with long-term identity so the style does not swing wildly between moves.
6. **Clock policy:** allocate real engine search time from legal mobility, check, material phase, remaining clock and increment.
7. **Learning:** store game-level observations and update opponent tendencies gradually, with decay and bounded updates.

## Human realism features to add in subsequent milestones

- Opening familiarity and repertoire comfort, without a brittle fixed book.
- Plan persistence: identify a strategic plan and reward moves that advance it.
- Opponent adaptation: estimate tactical appetite, exchange preferences, king safety habits and time-pressure tendencies from completed games.
- Risk calibration: alter practical choices according to score, clock and position complexity.
- Memory confidence: distinguish repeated evidence from one-off behavior and decay stale observations.
- Human explanation layer: explain a move in terms of plans, threats and trade-offs rather than pretending to expose private thoughts.
- Strength calibration: estimate actual playing strength from batches of games at fixed time controls and publish confidence intervals rather than claiming that a UCI Elo knob equals a human rating.

## Safety and integrity

The extension only plays its own private board and analyzes imported or locally entered games. It must not inspect, overlay, automate or inject moves into third-party live chess sites.
