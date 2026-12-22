# Humanized Chess

A local-first Chromium Manifest V3 side-panel extension for private chess games, training, and post-game analysis. The opponent is always identified as AI.

## Product goals

- Adjustable Maia3 target rating from 1400 to 2200 on the Lichess rating scale.
- Maia3-79M human move prediction is the primary move selector, conditioned on AI and opponent Lichess ratings.
- Maia policy sampling with local clock-aware think-time scheduling; Maia value head is used only for optional one-ply safety checks.
- Strategic plan recognition for development, central control, king safety, open files, passed pawns and king attacks.
- Adaptive personality with gradual learning across completed games.
- Opponent tendency summaries stored locally.
- Position-complexity and clock-aware think-time distributions; Stockfish is not used to select moves.
- Bullet, blitz, rapid and classical time controls.
- Play as White or Black with a rotated board, local clocks, and undo/new-game controls.
- White-perspective evaluation bar, MultiPV position analysis and move explanations.
- PGN import/export, recent-game archive and local memory export.
- Persistent settings and a resettable learning profile.
- A match-calibration panel that records known-rated results by time control, colour and outcome; preliminary estimates require at least 100 color-balanced games.
- Match-based performance estimation with sample-size and uncertainty reporting.
- Active-tab visual and DOM board reading, per-tab external game tracking, Maia3 suggestions with move arrows, and opt-in autonomous play with legal move checks and post-move verification.

## Online chess test site

A free-tier two-player room prototype is deployed at [humanized-chess-online.vercel.app](https://humanized-chess-online.vercel.app). Rooms use short invite codes and Supabase Realtime to synchronize board state and moves. The website is separate from the local Maia3 extension.

The online room service uses the existing Supabase project selected for this test. Before the first player can create a room, enable **Anonymous Sign-Ins** under Supabase Dashboard → Authentication → Providers. No email address is required. The public browser key is a publishable key; database access is restricted by participant-scoped row-level security. The authenticated `chess-move` Edge Function validates player identity, turn order, UCI format and legal moves with `chess.js`, then persists the authoritative FEN and result through a service-role-only RPC. Browser clients cannot write moves directly. This remains an early two-player prototype, not a rated or tournament service: clocks, draw/resignation flows, room expiry, presence/reconnect hardening, abuse rate limits and two-browser end-to-end verification are still release gates. See [online chess validation](docs/ONLINE_CHESS_VALIDATION.md).

### Universal live board reader

The extension reads the active tab independently of the website. It captures the visible tab and runs the MIT-licensed Fenshot CNN board detector and tile classifier locally in the extension, with DOM-based board data as a supplement. The small visual classifier is packaged with the extension; it is not a hosted API and does not send screenshots anywhere. It recognizes 2D board screenshots across a range of piece sets and board themes, including chess.com/Lichess-style boards and diagram images. The user's reference board style is a primary visual target. Reads below the model's confidence threshold are rejected rather than silently trusted.

The reader refreshes the visible position while the extension panel is open. It derives the next side to move from the page when possible, otherwise tracks position changes and provides a manual side-to-move selector. For autonomous play, it separately detects the user's playing color only from explicit player-color metadata exposed by the page. Board orientation is not treated as proof of player identity. If the page does not expose a reliable color, the user must choose White or Black in the **Color to play as** control. Auto-play refuses to start without a resolved color, checks that the current turn matches it, and stops if the page later reports a different player color. Screenshots cannot recover full move history, en-passant rights, or certain castling history; these are inferred or set to neutral defaults. Visual recognition is intended for ordinary axis-aligned 2D boards; 3D perspective boards and partially obscured boards may fail.

External games are tracked separately per browser tab and origin. The extension reconstructs a move when exactly one legal move explains the observed board transition. If multiple moves may have occurred between scans, it discards uncertain history and requires the side to move to be confirmed again. Maia3 then receives the move sequence observed since tracking began, starting from the first observed FEN. This is a partial history if the game was already underway when scanning began; it is not represented as a complete PGN.

When Maia3 suggests a move, a cyan arrow and highlighted source/destination squares are drawn directly over the detected board. Auto-play is off by default and can be explicitly enabled for the current tab and side. It is bound to that tab, checks candidate moves locally, sends board-square pointer/mouse events, and waits for the expected resulting position before continuing. If the tab changes, the page reloads, board detection fails, the board is uncertain, the move is rejected, or the observed position differs, auto-play stops. On Chrome, autonomous inference runs in a Manifest V3 offscreen document coordinated by the background service worker, so it can continue after the panel closes. On Safari, the fallback remains panel-owned and requires the panel to stay open. Browser-generated events are not trusted user input; some sites reject them or use unusual input handling, so auto-play cannot be guaranteed on every platform. The online Humanized Chess site remains a separate test environment, not a required integration or whitelist.

## Development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm test
npm run build
```

The build copies the pinned Stockfish 19.0.2 Lite single-threaded WebAssembly engine and ONNX Runtime WebAssembly runtime into dist. Maia3 weights are not bundled. The user must explicitly download the public 156 MB Maia3-79M FP16 history-input ONNX checkpoint once to enable AI games; it is cached locally and inference runs in the browser. TypeScript, tests, manifest and local assets are verified during the build.

### Install in Google Chrome

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Choose **Load unpacked** and select the generated `dist` directory.
5. Click the extension icon to open the Humanized Chess side panel.
6. Confirm the free-only model access check and download Maia3-79M (156 MB) once. The extension will cache it locally.
7. Choose strength, colour, playing identity and time control, then click **New game**.

The target browser is desktop Google Chrome (Manifest V3, Chrome 114 or newer). The extension runs locally. Game archives, calibration records, settings and opponent profiles use chrome.storage.local and are not sent to a server. The Maia3 model file is stored in IndexedDB. WebGPU is attempted when available; the runtime falls back to single-threaded WebAssembly when WebGPU is unavailable. No hosted inference, paid API, API key, subscription, paid trial or cloud compute is used. A hard-coded free-only gate allows only the public, ungated static model download from the pinned Hugging Face repository and its file CDN. The download is approximately 156 MB; the user must confirm it, and mobile/ISP data charges may still apply. Every successful CI build also publishes a `humanized-chess-extension` ZIP artifact for 14 days under the [GitHub Actions workflow](https://github.com/iUnrealCoding/chess/actions/workflows/build.yml).

## Architecture

- Chrome Manifest V3 side panel, service worker and offscreen local-inference document for persistent autonomous sessions.
- `chess.js` for legal move generation, FEN, SAN, PGN and game state.
- Maia3-79M ONNX policy/value model running locally through ONNX Runtime Web.
- Stockfish.js 19 Lite single-threaded WASM is reserved for explicit user-requested analysis; it does not select moves.
- Strategic plan recognition and personality model.
- Adaptive clock budget and local game memory.
- Match calibration helpers that estimate performance from rated game results.

See [Human Play Model](docs/HUMAN_PLAY_MODEL.md), [Behavior Design](docs/BEHAVIOR_DESIGN.md), and [Validation](docs/VALIDATION.md).

## Rating calibration

Maia3 is trained on Lichess human games and its rating conditioning uses the Lichess rating scale. The 2200 setting is a target-conditioning ceiling, not a certified playing strength or FIDE conversion. Calibrate actual results through color-balanced match batches.

## Licensing

Stockfish.js is GPL-3.0. Maia3-79M and the browser-compatible ONNX conversion are identified as AGPL-3.0. The model is downloaded directly from the public bqrio/maia3-onnx repository at a pinned revision and is not bundled into the extension. Review AGPL-3.0 obligations and model provenance before redistributing the extension or serving it as a network service. Upstream: [CSSLab/maia3](https://github.com/CSSLab/maia3) and [Maia3-79M model card](https://huggingface.co/UofTCSSLab/Maia3-79M). Stockfish upstream: [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js).

The Humanized Chess application code is separate from the bundled engine and should receive its own explicit license before public distribution.


## Free-only rule

See docs/FREE_ONLY_POLICY.md. The extension never uses paid inference providers, paid APIs, API keys, subscriptions, trials or hosted compute. It performs no automatic model download. The user explicitly confirms the one-time public model download after a local storage check.


### Chrome troubleshooting

- If the side panel does not open, reload the unpacked extension from `chrome://extensions` and click its toolbar action.
- If the model loads slowly or Chrome reports a WebGPU issue, the extension should fall back to its local WebAssembly execution provider. No cloud inference is used.
- Keep enough free disk space for the 156 MB model and browser working storage. Chrome may impose a lower IndexedDB quota than the device's total free disk space.
- If board detection fails, verify that the extension has access to the active tab. Canvas/WebGL-only boards are not yet supported by the DOM reader.


## iPhone Safari build (unsigned sideload artifact)

The iOS build targets iOS 17 and later. This minimum is intentional because the model downloader requires WebKit's Storage API quota estimates to check space before a 156 MB model download. It is a separate Safari Web Extension wrapper around the same local chess application. The Chrome Manifest V3 side panel is converted to a Safari toolbar popup; the Chrome-only `sidePanel` API and background handler are omitted from the iOS manifest. The same Maia3 model, local ONNX Runtime, Stockfish analysis, PGN, clocks, settings and learning code are bundled.

Requirements for the build: a macOS GitHub Actions runner with Xcode and Apple's `safari-web-extension-packager`. Run:

```bash
npm install
npm test
npm run build:safari
bash scripts/build-safari-ios.sh
```

This creates `Humanized-Chess-iOS-unsigned.ipa` for the iOS device architecture. The GitHub Actions workflow publishes it as `humanized-chess-ios-unsigned-ipa`. It is deliberately built without an Apple signing identity or provisioning profile. **iOS will not install a truly unsigned IPA directly**: import it into your sideloading tool and let that tool sign it with your own Apple ID/developer identity. The resulting signed app may be subject to that tool's provisioning and refresh limits.

After sideloading, open the Humanized Chess app once, then enable Humanized Chess in iPhone Settings > Apps > Safari > Extensions (the exact menu wording can vary by iOS version). Open Safari, tap the Extensions menu, and launch Humanized Chess. Download Maia3 once from inside the extension; the 156 MB model is stored locally. No paid inference or hosted compute is introduced.

The IPA is a build artifact, not proof of device compatibility. Real iPhone testing is still required for Safari popup lifecycle, local model download/cache, WebGPU-to-WASM fallback, touch interaction, clocks while the popup is dismissed, and memory use on the target device.

The unsigned iOS Safari IPA is published by GitHub Actions to `releases/Humanized-Chess-iOS-unsigned.ipa` on this branch after archive validation.
