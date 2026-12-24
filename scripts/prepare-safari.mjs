import { cp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const source = resolve("dist");
const target = resolve("build/safari-extension");
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });

const manifestPath = resolve(target, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (manifest.manifest_version !== 3 || !manifest.side_panel?.default_path) {
  throw new Error("Safari package requires the extension popup entry.");
}

const popup = manifest.side_panel.default_path;
const popupHtml = await readFile(resolve(target, popup), "utf8");
if (!popupHtml.includes('<div id="app"></div>')) {
  throw new Error("Safari popup entry point is invalid.");
}

// Strip Chrome-only surface. Do NOT register content_scripts on all sites —
// host pages must never be modified unless the user explicitly scans a board.
delete manifest.minimum_chrome_version;
delete manifest.side_panel;
delete manifest.background;
delete manifest.optional_host_permissions;
delete manifest.content_scripts;

manifest.permissions = [
  ...new Set(
    (manifest.permissions ?? [])
      .filter((p) => !["offscreen", "sidePanel"].includes(p))
      .concat(["storage", "scripting", "activeTab", "unlimitedStorage"])
  )
];

manifest.action = {
  ...(manifest.action ?? {}),
  default_title: "Open Humanized Chess",
  default_popup: popup
};

manifest.browser_specific_settings = {
  ...(manifest.browser_specific_settings ?? {}),
  safari: {
    ...(manifest.browser_specific_settings?.safari ?? {}),
    strict_min_version: "17.0"
  }
};

// Keep host permissions only for the free Maia model CDN.
manifest.host_permissions = (manifest.host_permissions ?? []).filter((h) =>
  /huggingface|xethub\.hf\.co/i.test(h)
);

await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

// offscreen is Chrome-only
await rm(resolve(target, "offscreen.html"), { force: true });
// background service worker is Chrome-only for this app; Safari uses popup lifecycle
await rm(resolve(target, "background.js"), { force: true });

const required = [
  "manifest.json",
  popup,
  "board-reader.js",
  "models/chess-tiles-v2.onnx",
  "models/FENSHOT-LICENSE.txt",
  "engine/stockfish-19-lite-single.js",
  "engine/stockfish-19-lite-single.wasm"
];
for (const item of required) {
  try {
    await readFile(resolve(target, item));
  } catch (error) {
    throw new Error("Safari package missing " + item + ": " + String(error));
  }
}

const assets = await readdir(resolve(target, "assets"));
if (!assets.some((n) => n.endsWith(".js")) || !assets.some((n) => n.endsWith(".css"))) {
  throw new Error("Built popup assets are missing.");
}
const ort = await readdir(resolve(target, "ort"));
if (!ort.some((n) => n.startsWith("ort-wasm") && n.endsWith(".wasm"))) {
  throw new Error("Local ONNX Runtime WASM assets are missing.");
}

const final = JSON.parse(await readFile(manifestPath, "utf8"));
if (final.action?.default_popup !== popup || final.side_panel || final.background || final.content_scripts) {
  throw new Error("Safari manifest retained Chrome-only or blanket content-script configuration.");
}

console.log(
  "Prepared Safari extension (popup-only, no background, no blanket content scripts). Board reader injects on demand when the user scans."
);
