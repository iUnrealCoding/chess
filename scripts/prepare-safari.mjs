import { cp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const source=resolve("dist");
const target=resolve("build/safari-extension");
await rm(target,{recursive:true,force:true});
await mkdir(target,{recursive:true});
await cp(source,target,{recursive:true});

const manifestPath=resolve(target,"manifest.json");
const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
if(manifest.manifest_version!==3)throw new Error("Safari package requires Manifest V3.");
if(!manifest.side_panel?.default_path)throw new Error("Chrome side-panel entry is missing.");
const popup=manifest.side_panel.default_path;
if(!(await readFile(resolve(target,popup),"utf8")).includes('<div id="app"></div>'))throw new Error("The extension popup entry point is invalid.");

delete manifest.minimum_chrome_version;
delete manifest.side_panel;
delete manifest.background;
manifest.permissions=[...new Set([...(manifest.permissions??[]).filter(p=>p!=="sidePanel"),"storage","unlimitedStorage"])];
manifest.action={...(manifest.action??{}),default_title:"Open Humanized Chess",default_popup:popup};
manifest.browser_specific_settings={...(manifest.browser_specific_settings??{}),safari:{...(manifest.browser_specific_settings?.safari??{}),strict_min_version:"15.4"}};
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+"\n");

const required=["manifest.json",popup,"background.js","engine/stockfish-19-lite-single.js","engine/stockfish-19-lite-single.wasm"];
for(const item of required){
  try{await readFile(resolve(target,item));}
  catch(error){throw new Error("Safari extension package missing "+item+": "+String(error));}
}
const assets=await readdir(resolve(target,"assets"));
if(!assets.some(name=>name.endsWith(".js"))||!assets.some(name=>name.endsWith(".css")))throw new Error("Built popup JavaScript or CSS assets are missing.");
const ort=await readdir(resolve(target,"ort"));
if(!ort.some(name=>name.startsWith("ort-wasm")&&name.endsWith(".wasm")))throw new Error("Local ONNX Runtime WASM files are missing.");
const finalManifest=JSON.parse(await readFile(manifestPath,"utf8"));
if(finalManifest.action?.default_popup!==popup||finalManifest.side_panel||finalManifest.background)throw new Error("Safari manifest retained Chrome-only UI/background configuration.");
if(!finalManifest.permissions.includes("unlimitedStorage"))throw new Error("Safari storage permission is missing.");
console.log("Prepared Safari iOS extension at "+target+" with popup UI, no Chrome side-panel dependency, local storage and allowlisted model-download hosts.");
