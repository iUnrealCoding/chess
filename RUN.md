# Humanized Chess — run guide (v0.2)

## Chrome (recommended)
```bash
git clone -b rehab/first-run-ux https://github.com/iUnrealCoding/chess.git
cd chess
npm install
npm test
npm run build
```
1. `chrome://extensions` → Developer mode → **Load unpacked** → select `dist/`
2. Open the side panel
3. Press **Download & play** (or **Play now** if the model is already cached)
4. One-time 156 MB Maia3 download stays local. Then the private game starts automatically.

## Safari (iOS 17+ / macOS)
```bash
npm run build:safari
# then package with scripts/build-safari-ios.sh on a Mac with Xcode
```
- Popup-only (no Chrome side panel / offscreen / service worker)
- **No content scripts on every website** — board reader injects only when you press Scan
- Host pages are never modified unless you opt in by scanning

## Design
- Maia3 plays moves (human-style, local ONNX)
- Stockfish = analysis only
- Free-only model download from Hugging Face
- External auto-play is optional and opt-in
