# Validation and release checklist

## Required automated checks

- TypeScript strict type-check.
- Unit tests for legal move selection, mate preservation, evaluation-loss gates, clock budgets, memory migration and PGN import/export.
- Production extension build.
- Manifest validation and asset existence checks.
- Verify Stockfish worker and WASM load from extension-local URLs.
- Verify no remote requests are needed for a normal game.
- Verify model-download cancellation aborts the request and never stores a partial file.
- Verify flag fall never awards increment and immediately stops candidate verification.
- Verify abandoned games do not update completed-game learning statistics.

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

- Google Chrome 114+ unpacked installation on desktop.
- Side panel opens from the extension action.
- Fresh install and storage migration.
- Board input, all four promotion choices, undo with exact clock restoration, new game and flag fall.
- Confirm side and time-control settings lock as soon as a private game starts, including before the AI's first move.
- Force an inference failure, verify elapsed time is charged, the clock pauses, and the explicit retry or cached-model reload path works.
- PGN import/export and local archive.
- Engine startup failure has a visible recovery message.
- Keyboard focus and accessible square labels.
- No host permissions for third-party chess sites.

## Release blockers

- Pin and verify an independently trusted cryptographic digest of the downloaded ONNX bytes. Current checks pin source revision, public/ungated status, license, byte size and Xet file identity, but do not yet compare the downloaded bytes against an independently pinned SHA-256 digest.
- Measure peak memory during model download and session creation on supported Chrome hardware. The stream-to-Blob-to-session path has not yet been profiled under constrained memory.
- Add automated browser-level extension tests for board interaction, promotion, clocks, persistence, download cancellation and runtime recovery. Current CI is unit/build/package validation, not a full MV3 browser test.

- Commit a dependency lockfile and switch CI from `npm install` to `npm ci` so production builds are reproducible.
- Confirm Stockfish.js GPL-3.0 source and corresponding notices for the exact distributed build.
- Choose and add an explicit license for original application code.
- Complete CI successfully.
- Test on at least two Chromium versions.
- Do not publish a Web Store release until packaging, privacy disclosures and licensing are reviewed.


## Chrome manual smoke-test record

The automated CI build cannot prove that the ONNX checkpoint executes correctly on a user's hardware. Before calling the extension ready for everyday use, record the following on the target Chrome installation:

1. Install the generated `dist` folder from `chrome://extensions` with Developer mode enabled.
2. Open the side panel and confirm the model status is visible without downloading anything.
3. Confirm that no model transfer starts until the user presses the download button and accepts the confirmation dialog.
4. Load the pinned model and record Chrome version, OS, device class, the WebGPU/WASM provider shown in the model status, load time and any console errors.
5. Play a short game as both White and Black. Confirm every AI move is legal, both clocks decrement on the correct turn, increments are applied once, and flag fall ends the game.
6. Confirm PGN import/export, archive restore, local memory reset/export and explicit Stockfish analysis.
7. Inspect DevTools Network during a game after model loading. Normal gameplay must make no remote requests.
8. Close and reopen Chrome; verify settings and the model cache persist.

Do not treat CI green status as a substitute for this browser/model smoke test. No browser runtime test is claimed until this record exists.
NaN

## iPhone Safari / unsigned IPA gates

- Confirm the Safari-only manifest requires iOS 17.0 or later and has a toolbar popup pointing at `sidepanel.html`, removes Chrome's `side_panel` and background service worker, retains only required storage and model-host permissions, and requests `unlimitedStorage` for the local profile.
- Confirm the generated Xcode project contains an iOS app target and a Safari Web Extension target.
- Build for generic `iphoneos` with code signing disabled. Inspect the IPA to confirm `Payload/*.app/PlugIns/*.appex` exists and neither the app nor extension contains a code signature or provisioning profile.
- Re-sign the IPA using the intended sideloading tool and install it on a physical iPhone. A truly unsigned IPA is not directly installable by iOS.
- Open the containing app, enable the Safari extension in iOS Settings, and launch its popup from Safari.
- Test touch selection, legal-move indicators, underpromotion, board orientation, scrolling, Dynamic Type, narrow screens and keyboard/file-picker interactions.
- Start a game, dismiss Safari's extension popup, wait, then reopen it. Confirm the same game and clock are restored, undo restores the correct pre-turn clock snapshots, and elapsed time is charged to the side that was thinking. Confirm an interrupted AI inference resumes safely after the local model is available.
- Download Maia3 on device, close/reopen the popup, and verify IndexedDB cache persistence. Confirm the UI reports WebGPU or WASM accurately and that inference remains entirely local.
- Test model download cancellation, offline startup, low-storage failure, malformed local session recovery, PGN import/export, archive restore, calibration and Stockfish analysis.
- Measure peak RAM and thermal/battery behavior on the actual iPhone. A successful simulator or CI build is not a substitute.


## External live-board controller regression checks

The external-game tracker is deliberately isolated by browser tab ID and origin. Run `npm test` after changing its transition logic. Tests cover a single-ply move reconstruction, en-passant target preservation, castling-right preservation, per-tab isolation, ambiguous/missed-move resynchronization, and recovery after explicit side-to-move confirmation.

Manual browser checks still required before describing autonomous play as production-ready:

1. Open a normal 2D chess game in one tab, open the extension panel, scan, and confirm the detected side to move.
2. Confirm player-color metadata is detected when the site exposes it. On a site without explicit player-color metadata, leave Color to play as on Auto-detect and verify auto-play refuses to start; choose White or Black manually and verify the selection is honored.
3. Start as White, then repeat as Black. Confirm the extension never moves when the opponent is to move. Start a new game with the opposite player color and verify auto-play stops if the site's explicit player-color metadata changes.
2. Request a suggestion and verify that the cyan source/destination arrow overlays the actual board squares.
3. Enable auto-play for the side controlled by Maia3. Confirm that the move appears on the site and that the observed board matches the expected post-move position.
4. Switch to another tab during a game. Auto-play must stop immediately and must not act in the second tab.
5. Navigate or reload the active game tab. Auto-play must stop.
6. Make multiple moves between scans. The tracker must mark history uncertain, clear its reconstructed line, and require explicit turn confirmation before continuing.
7. Test a promotion, castling, en-passant, board flip, zoom, and a board near the edge of the viewport.
8. Close the extension panel in Chrome. The background/offscreen controller should continue tracking and playing; reopen the panel and verify its status is restored. On Safari, the fallback is panel-owned and stops when the panel closes.
9. Repeat on the separately deployed Humanized Chess test website. The extension must not depend on the website-specific bridge or whitelist.

No CI result substitutes for these real-browser checks. Websites may reject synthetic pointer events, and canvas/WebGL or 3D boards may not be readable by the current detector.


## Background/offscreen controller checks (Chrome)

- Confirm the Chrome manifest includes the `offscreen` permission and the built `offscreen.html` entry. The Safari packaging step must remove both because Safari does not use the Chrome MV3 background/offscreen architecture.
- Start auto-play only after a live board scan and explicit side-to-move confirmation. Verify the background controller loads the existing IndexedDB model cache and never starts a model download.
- Close the side panel while a game is active. The offscreen heartbeat should continue requesting active-tab screenshots through the service worker and use local ONNX inference only.
- Switch tabs, navigate, reload, close the game tab, obscure the board, or reject a move. The service worker must stop the session and clear its persisted configuration.
- Reopen the panel. It should restore the active/stopped status and leave the stop button available even if the panel's own model instance has not loaded yet.
- Verify that repeated heartbeat status updates do not cause the entire panel to rerender continuously.


## Universal active-tab reader limits

The visual recognizer operates on the visible tab screenshot and is not tied to the online test site's DOM. DOM extraction is an optional higher-confidence path when a site exposes piece and turn metadata. Before enabling auto-play on a new site, verify board orientation, turn detection, square geometry, promotion UI, and whether the site accepts synthetic pointer input. A site that blocks synthetic input remains suggestion-only; the controller must stop rather than retry against an uncertain position. Browser permission prompts and active-tab capture permission must be granted by the user. Never infer a move from a partial, occluded, animated, or low-confidence board.
