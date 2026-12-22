import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const source = resolve("node_modules/stockfish/bin");
const target = resolve("public/engine");
const files = [
  "stockfish-19-lite-single.js",
  "stockfish-19-lite-single.wasm"
];

await mkdir(target, { recursive: true });
for (const file of files) {
  const from = resolve(source, file);
  if (!existsSync(from)) {
    throw new Error(`Stockfish asset not found: ${from}. Check the installed stockfish package layout.`);
  }
  await copyFile(from, resolve(target, file));
}
console.log("Copied local Stockfish WASM assets.");
