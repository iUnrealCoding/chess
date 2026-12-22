import { readFile, access, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const dist=resolve("dist");
const required=["manifest.json","background.js","sidepanel.html","site-settings.html","site-settings.js","site-bridge.js","board-reader.js","engine/stockfish-19-lite-single.js","engine/stockfish-19-lite-single.wasm","engine/Stockfish-COPYING.txt","engine/THIRD_PARTY_NOTICE.txt"];
for(const file of required){try{await access(resolve(dist,file));}catch{throw new Error("Production extension is missing required asset: "+file);}}
const manifest=JSON.parse(await readFile(resolve(dist,"manifest.json"),"utf8"));
if(manifest.manifest_version!==3||!manifest.side_panel?.default_path)throw new Error("Manifest V3 side panel entry is missing.");
if(manifest.options_page!=="site-settings.html")throw new Error("Allowed-sites settings page is missing.");
const allowed=["https://huggingface.co/*","https://*.xethub.hf.co/*","https://cdn-lfs.huggingface.net/*","https://cdn-lfs.huggingface.co/*"];
if((manifest.host_permissions??[]).some(host=>!allowed.includes(host)))throw new Error("Unexpected required host permission detected.");
if(JSON.stringify(manifest.optional_host_permissions??[])!==JSON.stringify(["https://*/*","http://localhost/*","http://127.0.0.1/*"]))throw new Error("Unexpected optional host permissions.");
if(manifest.content_security_policy?.extension_pages!=="script-src 'self' 'wasm-unsafe-eval'; object-src 'self'")throw new Error("Unexpected extension CSP.");
const ortFiles=await readdir(resolve(dist,"ort"));if(!ortFiles.some(file=>file.startsWith("ort-wasm")&&file.endsWith(".wasm")))throw new Error("ONNX Runtime WebAssembly assets are missing.");
if((manifest.permissions??[]).some(p=>!["storage","sidePanel","scripting","activeTab"].includes(p)))throw new Error("Unexpected extension permission detected.");
const html=await readFile(resolve(dist,"sidepanel.html"),"utf8");if(!html.includes("./assets/"))throw new Error("Side panel assets must use extension-local relative URLs.");
console.log("Production extension package verified: local engine, ONNX Runtime, Maia3 allowlist, and active-tab live board reader is present.");
