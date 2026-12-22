import { cp, mkdir, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const source=resolve("node_modules/onnxruntime-web/dist"),target=resolve("public/ort");
await mkdir(target,{recursive:true});
const entries=await readdir(source);
const assets=entries.filter(name=>name.startsWith("ort-wasm")&&(name.endsWith(".wasm")||name.endsWith(".mjs")));
if(!assets.some(name=>name.endsWith(".wasm")))throw new Error("onnxruntime-web package is missing its WASM runtime.");
for(const name of assets)await cp(resolve(source,name),resolve(target,name));
console.log("Copied "+assets.length+" local ONNX Runtime WASM assets.");
