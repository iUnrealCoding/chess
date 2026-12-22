# Humanized Chess

A local-first Chromium Manifest V3 side-panel extension for private chess games, training, and post-game analysis. The opponent is always identified as AI.

## Product goals

- Adjustable target strength from 1400 to 2200 UCI Elo.
- Human-style candidate selection bounded by engine evaluation loss.
- Strategic plan recognition for development, central control, king safety, open files, passed pawns and king attacks.
- Adaptive personality with gradual learning across completed games.
- Opponent tendency summaries stored locally.
- Position-complexity and clock-aware engine search budgets.
- Bullet, blitz, rapid and classical time controls.
- Play as White or Black with a rotated board, local clocks, and undo/new-game controls.
- White-perspective evaluation bar, MultiPV position analysis and move explanations.
- PGN import/export, recent-game archive and local memory export.
- Persistent settings and a resettable learning profile.
- A match-calibration panel that records known-rated results by time control, colour and outcome; preliminary estimates require at least 100 color-balanced games.
- Match-based performance estimation with sample-size and uncertainty reporting.
- No third-party live-game inspection, overlays, move injection or online-game assistance.

## Development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm test
npm run build
```

The build copies the pinned Stockfish 19.0.2 Lite single-threaded WebAssembly engine and its GPL license notices into `public/engine`, type-checks TypeScript, verifies the final manifest and local assets, and creates the unpacked extension in `dist/`.

### Load in Chrome or Edge

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable Developer mode.
4. Choose **Load unpacked** and select the generated `dist` directory.
5. Click the extension icon to open the Humanized Chess side panel.
6. Choose strength, colour, playing identity and time control, then click **New game**.

The extension runs locally. Game archives, calibration records, settings and opponent profiles use `chrome.storage.local` and are not sent to a server. Every successful CI build also publishes a `humanized-chess-extension` ZIP artifact for 14 days under the [GitHub Actions workflow](https://github.com/iUnrealCoding/chess/actions/workflows/build.yml).

## Architecture

- Chrome Manifest V3 side panel and service worker.
- `chess.js` for legal move generation, FEN, SAN, PGN and game state.
- Stockfish.js 19 Lite single-threaded WASM for local candidate analysis.
- Human decision policy with an evaluation-loss safety gate.
- Strategic plan recognition and personality model.
- Adaptive clock budget and local game memory.
- Match calibration helpers that estimate performance from rated game results.

See [Human Play Model](docs/HUMAN_PLAY_MODEL.md), [Behavior Design](docs/BEHAVIOR_DESIGN.md), and [Validation](docs/VALIDATION.md).

## Rating calibration

The UCI Elo limiter is a starting control, not a certified human rating. Actual playing strength depends on time control, hardware, engine build, and the rating pool. The 2200 ceiling is a product configuration cap; it must be calibrated through repeatable, color-balanced match batches. Calibration output includes sample size and a rough uncertainty interval. Do not equate the UCI_Elo option with a measured human rating.

## Licensing

Stockfish.js is GPL-3.0. The build includes the engine license text and a third-party notice in the packaged extension. Review GPL-3.0 obligations and provide the corresponding source for the exact engine build when distributing the extension. Upstream: [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js).

The Humanized Chess application code is separate from the bundled engine and should receive its own explicit license before public distribution.
