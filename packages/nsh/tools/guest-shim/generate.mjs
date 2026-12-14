import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pagePath = path.join(packageDir, "src/host/guest-frame-shim-page.js");
const outPath = path.join(packageDir, "src/host/guest-frame-shim.generated.ts");
const PREFIX = "export function installGuestShim(";

export function generate(page) {
  if (!page.startsWith(PREFIX)) throw new Error(`${pagePath} must start with "${PREFIX}" and hold nothing else`);
  const source = page.slice("export ".length).trimEnd();
  if (!source.endsWith("}") || source.includes("\nexport ") || source.includes("\nimport ")) {
    throw new Error(`${pagePath} must hold the one function installGuestShim and nothing else`);
  }
  const script = `(${source})(window, EventTarget, btoa, atob);`;
  try {
    new Script(script);
  } catch (error) {
    throw new Error(`${pagePath} must hold the one function installGuestShim and nothing else: ${error}`, { cause: error });
  }
  return `export const GUEST_FRAME_SHIM = ${JSON.stringify(script)};\n`;
}

const expected = generate(readFileSync(pagePath, "utf8"));
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(outPath, "utf8");
  } catch {
    current = "";
  }
  if (current !== expected) {
    console.error("src/host/guest-frame-shim.generated.ts is stale: run `node tools/guest-shim/generate.mjs` in packages/nsh and commit the result");
    process.exit(1);
  }
} else {
  writeFileSync(outPath, expected);
}
