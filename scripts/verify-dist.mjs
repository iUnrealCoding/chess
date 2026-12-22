import { readFile, access, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const dist=resolve("dist");
const required=[
  "manifest.json",
  "background.js",
  "sidepanel.html",
  "engine/stockfish-19-lite-single.js",
  "engine/stockfish-19-lite-single.wasm",
  "engine/Stockfish-COPYING.txt",
  "engine/THIRD_PARTY_NOTICE.txt"
];
for (const file of required) {
  try { await access(resolve(dist,file)); }
  catch { throw new Error(`Production extension is missing required asset: ${file}`); }
}

const manifest=JSON.parse(await readFile(resolve(dist,"manifest.json"),"utf8"));
if (manifest.manifest_version!==3) throw new Error("Extension must use Manifest V3.");
if (!manifest.side_panel?.default_path) throw new Error("Side panel entry is missing.");
const allowedHosts=["https://huggingface.co/*","https://*.xethub.hf.co/*","https://cdn-lfs.huggingface.co/*"];
if ((manifest.host_permissions ?? []).some(host=>!allowedHosts.includes(host))) throw new Error("Unexpected host permission detected.");
if (manifest.content_security_policy?.extension_pages !== "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'") throw new Error("Unexpected extension CSP.");
const ortFiles=await readdir(resolve(dist,"ort"));
if (!ortFiles.some(file=>file.startsWith("ort-wasm")&&file.endsWith(".wasm"))) throw new Error("ONNX Runtime WebAssembly assets are missing.");
if ((manifest.permissions ?? []).some(permission=>!["storage","sidePanel"].includes(permission))) {
  throw new Error("Unexpected extension permission detected.");
}
const html=await readFile(resolve(dist,"sidepanel.html"),"utf8");
if (!html.includes("./assets/")) throw new Error("Side panel assets must use extension-local relative URLs.");
console.log("Production extension package verified: manifest, local engine, ONNX Runtime WASM, Maia3 allowlist, license and UI assets are present.");
