import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ui = resolve(import.meta.dir, "../../../ui/src");
const check = process.argv.includes("--check");

const SEAMS = new Map([
  [resolve(ui, "lib/runtime-switch.ts"), "@/lib/runtime-switch"],
  [resolve(ui, "stores/utils/safeStorage.ts"), "@/stores/utils/safeStorage"],
  [resolve(ui, "lib/buildEnv.ts"), "@/lib/buildEnv"],
]);

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']+)\2/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const rewritten: string[] = [];
for (const file of files(ui)) {
  const text = readFileSync(file, "utf8");
  const next = text.replace(SPECIFIER, (whole, lead: string, quote: string, spec: string) => {
    const target = resolve(dirname(file), spec);
    const seam = SEAMS.get(target) ?? SEAMS.get(`${target}.ts`);
    return seam ? `${lead}${quote}${seam}${quote}` : whole;
  });
  if (next === text) continue;
  rewritten.push(file.slice(ui.length + 1));
  if (!check) writeFileSync(file, next);
}

console.log(`${check ? "relative host-seam imports" : "rewrote"}: ${rewritten.length}${rewritten.length ? `\n  ${rewritten.join("\n  ")}` : ""}`);
if (check && rewritten.length > 0) process.exit(1);
