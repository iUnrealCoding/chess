import { cp, mkdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
const source=resolve("node_modules/@scoriiu/fenshot/model/chess-tiles-v2.onnx");
const target=resolve("public/models/chess-tiles-v2.onnx");
await mkdir(resolve("public/models"),{recursive:true});
await cp(source,target);
const info=await stat(target);
if(info.size<100_000||info.size>5_000_000)throw new Error("Unexpected fenshot model size: "+info.size);
console.log("Copied local visual chessboard classifier ("+info.size+" bytes).");
