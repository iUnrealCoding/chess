# Human behavior design

## Product promise

Humanized Chess is openly identified as AI. Its goal is not to claim that it is human; it is to make private games feel like playing a coherent, thoughtful human opponent. Its configurable strength target is capped at 2200. The number selected in the UI is not a certified rating until match testing supports it.

## Principles

1. **Chess truth before style.** A personality preference may choose between close candidates. It may not override a forced win, a unique defense, a clear tactical refutation, or a decisive evaluation gap.
2. **Consistency over randomness.** Human character comes from recurring preferences and plans, not random move noise or fabricated delays.
3. **Context changes decisions.** The same player can be ambitious when better, pragmatic when worse, cautious in time trouble, and technically precise in a favorable endgame.
4. **Memory needs evidence.** One unusual move is an anecdote. Repeated behavior across games is a tendency. Profiles should track sample size and confidence.
5. **Thinking time is real computation.** Search budgets control actual engine work. Do not add fake pauses to disguise automation.
6. **Explanations are post-hoc summaries.** Explain observable strategic factors and candidate trade-offs; do not claim access to private human-like thoughts.

## Position understanding

A position snapshot should eventually include:

- Material balance and phase (opening, middlegame, rook ending, minor-piece ending, queen ending).
- King exposure, pawn cover, open files and attacking-piece count.
- Pawn structure: isolated, doubled, backward, passed, connected and majority pawns.
- Piece activity: mobility, outposts, trapped pieces, coordination and worst-placed piece.
- Space, central control, weak squares and color-complex weaknesses.
- Forcing factors: checks, captures, threats, loose pieces and king danger.
- Repetition and move-history context.

## Human preference features

Candidate scoring should be explainable and bounded:

- Development and castling when appropriate.
- Improving the least active piece.
- Maintaining or challenging central control.
- Supporting passed pawns and creating useful pawn breaks.
- Avoiding needless queen excursions and repeated moves.
- Favoring simple conversions when clearly ahead, and practical complications when worse.
- Repertoire familiarity and structure comfort.
- Coherent plan continuation across several turns.

The weights should depend on position phase and personality, not be universal constants. Naturalness is not a list of stereotypes: a quiet retreat can be the most natural move in one position, while a forcing sacrifice is natural in another.

## Personality model

Maintain separate latent traits with bounded, gradual updates:

- Initiative appetite.
- Risk tolerance.
- Simplification preference.
- Positional patience.
- Opening repertoire familiarity.
- Preferred pawn structures.
- Tactical versus strategic decision balance.

Use a recency-weighted history with a slow baseline. Avoid allowing one result or one opponent to rewrite the identity. Provide a reset and export control for local profile data.

## Opponent model

Track tendencies from games played inside this extension or games the user explicitly imports:

- Opening choices and response patterns.
- Capture and exchange preferences.
- King safety and castling habits.
- Pawn breaks and piece activity.
- Tactical motifs missed or found.
- Time usage by game phase, when measured locally.

Store observations as counts plus sample size and confidence. Do not label a player as weak at a motif based on one example.

## Clock model

The clock policy should reserve time for later critical positions and account for increment, remaining time, phase, branching factor, check, tactical volatility and uncertainty between candidates. Search time is not a fixed personality animation. If the engine cannot finish before flag fall, it must return the best legal move already found.

## Calibration

- Run separate batches for bullet, blitz, rapid and classical.
- Balance colors and opening positions.
- Use opponents with known ratings and varied styles.
- Keep a held-out test set; do not tune and report on the same games.
- Report sample size, score rate, performance estimate and uncertainty interval.
- Treat UCI Elo as an engine-side strength control, not a promise of human Elo.
