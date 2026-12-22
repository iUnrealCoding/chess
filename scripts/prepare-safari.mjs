import { cp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const source=resolve("dist"),target=resolve("build/safari-extension");
await rm(target,{recursive:true,force:true});await mkdir(target,{recursive:true});await cp(source,target,{recursive:true});
const manifestPath=resolve(target,"manifest.json"),manifest=JSON.parse(await readFile(manifestPath,"utf8"));
if(manifest.manifest_version!==3||!manifest.side_panel?.default_path)throw new Error("Safari package requires the extension popup entry.");
const popup=manifest.side_panel.default_path;if(!(await readFile(resolve(target,popup),"utf8")).includes('<div id="app"></div>'))throw new Error("Safari popup entry point is invalid.");
delete manifest.minimum_chrome_version;delete manifest.side_panel;delete manifest.background;delete manifest.optional_host_permissions;manifest.content_scripts=[{matches:["https://humanized-chess-online.vercel.app/*","https://humanized-chess-online-aura-team15.vercel.app/*"],js:["site-bridge.js"],run_at:"document_idle"}];
manifest.permissions=[...new Set([...(manifest.permissions??[]).filter(p=>p!=="sidePanel"&&p!=="scripting"),"storage","unlimitedStorage"])];
manifest.action={...(manifest.action??{}),default_title:"Open Humanized Chess",default_popup:popup};
manifest.browser_specific_settings={...(manifest.browser_specific_settings??{}),safari:{...(manifest.browser_specific_settings?.safari??{}),strict_min_version:"17.0"}};
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+"\n");
const required=["manifest.json",popup,"background.js","site-settings.html","site-settings.js","site-bridge.js","engine/stockfish-19-lite-single.js","engine/stockfish-19-lite-single.wasm"];
for(const item of required){try{await readFile(resolve(target,item));}catch(error){throw new Error("Safari package missing "+item+": "+String(error));}}
const assets=await readdir(resolve(target,"assets"));if(!assets.some(n=>n.endsWith(".js"))||!assets.some(n=>n.endsWith(".css")))throw new Error("Built popup assets are missing.");
const ort=await readdir(resolve(target,"ort"));if(!ort.some(n=>n.startsWith("ort-wasm")&&n.endsWith(".wasm")))throw new Error("Local ONNX Runtime WASM assets are missing.");
const final=JSON.parse(await readFile(manifestPath,"utf8"));if(final.action?.default_popup!==popup||final.side_panel||final.background)throw new Error("Safari manifest retained Chrome-only configuration.");
console.log("Prepared Safari iOS extension with local popup and user-managed site settings. Dynamic Chrome site injection is disabled on Safari.");
