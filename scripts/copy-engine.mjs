import { copyFile, mkdir, writeFile } from "node:fs/promises";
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
    throw new Error(`Stockfish asset not found: ${from}. Verify the pinned stockfish package contents.`);
  }
  await copyFile(from, resolve(target, file));
}

const licenseSource = resolve("node_modules/stockfish/Copying.txt");
if (!existsSync(licenseSource)) {
  throw new Error("Stockfish GPL license text (Copying.txt) is missing from the installed package.");
}
await copyFile(licenseSource, resolve(target, "Stockfish-COPYING.txt"));
await writeFile(resolve(target, "THIRD_PARTY_NOTICE.txt"), [
  "Humanized Chess bundles Stockfish.js 19.0.2 Lite Single-threaded WebAssembly.",
  "Copyright belongs to the Stockfish and Stockfish.js contributors.",
  "The engine is licensed under GNU GPL version 3. See Stockfish-COPYING.txt.",
  "Upstream project: https://github.com/nmrugg/stockfish.js",
  "Corresponding source release: https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2",
  "Pinned npm package: https://www.npmjs.com/package/stockfish/v/19.0.2",
  "The Humanized Chess application code is separately licensed; bundling the GPL engine carries its own distribution obligations."
].join("\n") + "\n");

console.log("Copied Stockfish WASM assets and GPL notices.");
