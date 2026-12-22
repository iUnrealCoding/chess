# Validation and release checklist

## Required automated checks

- TypeScript strict type-check.
- Unit tests for legal move selection, mate preservation, evaluation-loss gates, clock budgets, memory migration and PGN import/export.
- Production extension build.
- Manifest validation and asset existence checks.
- Verify Stockfish worker and WASM load from extension-local URLs.
- Verify no remote requests are needed for a normal game.

## Chess behavior tests

Create a fixed suite of tactical and strategic FENs:

- Forced mate for the side to move.
- Only-move defense against mate or material loss.
- Hanging queen and overloaded defender.
- Recapture and intermediate move.
- Quiet defensive move.
- Passed-pawn race.
- Basic rook and minor-piece endings.
- Repetition and fifty-move-rule cases.

For each test, assert legal moves and preservation of the forced result. Human preference scoring must not select a move outside the configured loss budget.

## Match calibration

For every time control and strength setting:

1. Run color-balanced match batches against a range of reference opponents.
2. Record engine version, device class, time control, opponent rating, color, result and opening.
3. Use at least 100 games for a preliminary estimate and more for a narrower interval.
4. Publish estimated performance and a confidence interval. Never convert the UCI_Elo setting directly into a claimed rating.
5. Re-run the held-out suite after changes to search limits or candidate ranking.

## Browser verification

- Chrome and Edge unpacked installation.
- Side panel opens from the extension action.
- Fresh install and storage migration.
- Board input, promotion, undo, new game and flag fall.
- PGN import/export and local archive.
- Engine startup failure has a visible recovery message.
- Keyboard focus and accessible square labels.
- No host permissions for third-party chess sites.

## Release blockers

- Confirm Stockfish.js GPL-3.0 source and corresponding notices for the exact distributed build.
- Choose and add an explicit license for original application code.
- Complete CI successfully.
- Test on at least two Chromium versions.
- Do not publish a Web Store release until packaging, privacy disclosures and licensing are reviewed.
