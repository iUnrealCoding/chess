# Humanized Chess

A local-first Manifest V3 browser extension for private chess games, training, and analysis.

## Product target

- AI opponent, explicitly identified as AI.
- Configurable strength from 1400 to a hard product ceiling of 2200 Elo.
- Human-style candidate selection: prefer natural, coherent moves only when they remain close in objective engine evaluation.
- Adaptive personality and persistent opponent/game profiles.
- Clock-aware thinking, game history, and post-game analysis.
- No live-game overlay, move injection, or assistance on third-party chess sites.

## Development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run build
```

The build copies the single-threaded Stockfish 19 Lite WebAssembly assets into `public/engine`, type-checks TypeScript, and creates the extension in `dist/`.

Load the unpacked `dist` directory from `chrome://extensions` with Developer mode enabled. Click the extension icon to open its side panel.

## Architecture

- Chrome Manifest V3 side panel: local chess interface.
- `chess.js`: legal move generation, FEN, SAN, and game state.
- Stockfish.js WebAssembly worker: local candidate analysis and strength limiting.
- Human decision policy: bounded candidate selection with style preferences.
- `chrome.storage.local`: on-device profile persistence.

## Calibration

An engine's UCI Elo limit is an approximation, not a guarantee of a particular human rating. Actual strength must be measured through repeated matches in a defined rating pool and time control. The human-style decision layer must never select a move outside its configured evaluation-loss budget when a tactical win or necessary defense is available.

## Engine licensing

Stockfish is distributed under GPL-3.0. This project must ship the corresponding license and source notices for the exact engine build used in releases. See the Stockfish.js project and package metadata before publishing binaries.
